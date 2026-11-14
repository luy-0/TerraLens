import { and, eq } from 'drizzle-orm';
import {
  type CreateQuestionRequest,
  type QuestionAdmin,
  type QuestionListResponse,
  type QuestionMissingField,
  type QuestionReadiness,
  type QuestionStatus,
  type UpdateQuestionRequest,
} from '@terralens/contracts';
import type { Clock } from '../lib/clock.js';
import type { Db } from '../db/client.js';
import {
  gameSessions,
  imageAssets,
  questions,
  rooms,
  type QuestionRow,
  type RoomRow,
} from '../db/schema.js';
import { badRequest, conflict, notFound, unprocessable } from '../lib/errors.js';
import { newEntityId } from '../lib/ids.js';
import { toIsoRequired } from '../lib/time.js';
import { imageUrl } from './image.service.js';

const RUNNING_PHASES = new Set(['answering', 'question_result']);

export class QuestionService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  list(room: RoomRow): QuestionListResponse {
    const rows = this.db
      .select()
      .from(questions)
      .where(eq(questions.ownerRoomId, room.id))
      .orderBy(questions.createdAt)
      .all();
    return {
      questions: rows.map((row) => this.toDto(row)),
      orderedQuestionIds: room.questionIdsJson,
    };
  }

  create(
    room: RoomRow,
    body: CreateQuestionRequest,
    createdByPlayerId: string | null,
  ): QuestionAdmin {
    if (body.imageId !== undefined) {
      this.assertImageOwnedByRoom(room, body.imageId);
    }
    const locationName =
      body.locationName === undefined ? null : normalizeOptionalText(body.locationName);
    const answer =
      body.answer === undefined
        ? null
        : { lat: body.answer.lat, lng: body.answer.lng };
    const description = normalizeDescription(body.description);
    const notes = body.notes ?? '';
    const tags = body.tags ? [...body.tags] : [];
    const hasContent =
      body.imageId !== undefined ||
      locationName !== null ||
      description.length > 0 ||
      answer !== null ||
      notes.trim().length > 0 ||
      tags.length > 0;
    const status: QuestionStatus = body.status ?? (hasContent ? 'draft' : 'empty');
    if (status === 'ready') {
      const readiness = readinessFor({
        imageId: body.imageId ?? null,
        locationName,
        answer,
      });
      assertReady(readiness);
    }
    const now = this.clock.now();
    const id = newEntityId();
    this.db
      .insert(questions)
      .values({
        id,
        ownerRoomId: room.id,
        imageId: body.imageId ?? null,
        status,
        locationName,
        description,
        answerLat: answer?.lat ?? null,
        answerLng: answer?.lng ?? null,
        notes,
        tagsJson: tags,
        createdByPlayerId,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.toDto(this.getOwnedQuestion(room.id, id));
  }

  update(room: RoomRow, questionId: string, body: UpdateQuestionRequest): QuestionAdmin {
    const current = this.getOwnedQuestion(room.id, questionId);
    if (this.isQuestionLocked(room.id, questionId)) {
      throw conflict(
        'question_locked',
        '该题目正在进行中的赛次使用，不能修改。请先结束本赛次。',
      );
    }
    if (body.imageId !== undefined && body.imageId !== current.imageId) {
      if (body.imageId !== null) {
        this.assertImageOwnedByRoom(room, body.imageId);
      }
    }
    const nextImageId = body.imageId === undefined ? current.imageId : body.imageId;
    const nextLocationName =
      body.locationName === undefined
        ? current.locationName
        : body.locationName === null
          ? null
          : normalizeOptionalText(body.locationName);
    const nextAnswer =
      body.answer === undefined
        ? current.answerLat === null || current.answerLng === null
          ? null
          : { lat: current.answerLat, lng: current.answerLng }
        : body.answer === null
          ? null
          : { lat: body.answer.lat, lng: body.answer.lng };
    const nextDescription =
      body.description === undefined
        ? current.description
        : normalizeDescription(body.description);
    const nextNotes = body.notes === undefined ? current.notes : body.notes;
    const nextTags = body.tags === undefined ? [...current.tagsJson] : [...body.tags];

    const contentChanged =
      nextImageId !== current.imageId ||
      nextLocationName !== current.locationName ||
      nextDescription !== current.description ||
      nextAnswer?.lat !== (current.answerLat ?? undefined) ||
      nextAnswer?.lng !== (current.answerLng ?? undefined) ||
      nextNotes !== current.notes ||
      nextTags.join('\u0000') !== current.tagsJson.join('\u0000');

    const readiness = readinessFor({
      imageId: nextImageId,
      locationName: nextLocationName,
      answer: nextAnswer,
    });
    let nextStatus: QuestionStatus;
    if (body.status !== undefined) {
      nextStatus = body.status;
    } else if (contentChanged && current.status === 'ready') {
      // 内容被修改后必须由房主重新确认就绪。
      nextStatus = 'draft';
    } else {
      nextStatus = current.status;
    }
    if (nextStatus === 'ready') {
      assertReady(readiness);
    }

    const now = this.clock.now();
    this.db
      .update(questions)
      .set({
        imageId: nextImageId,
        status: nextStatus,
        locationName: nextLocationName,
        description: nextDescription,
        answerLat: nextAnswer?.lat ?? null,
        answerLng: nextAnswer?.lng ?? null,
        notes: nextNotes,
        tagsJson: nextTags,
        updatedAt: now,
      })
      .where(eq(questions.id, current.id))
      .run();
    return this.toDto(this.getOwnedQuestion(room.id, questionId));
  }

  delete(room: RoomRow, questionId: string): void {
    const question = this.getOwnedQuestion(room.id, questionId);
    if (this.isQuestionUsedByAnySession(room.id, questionId)) {
      throw conflict(
        'question_in_use',
        '该题目已被某次赛次使用，不能删除。历史记录依赖题目当前内容，已结算成绩不重算。',
      );
    }
    this.db.transaction((tx) => {
      tx.delete(questions).where(eq(questions.id, question.id)).run();
      const nextOrder = room.questionIdsJson.filter((id) => id !== question.id);
      tx.update(rooms)
        .set({ questionIdsJson: nextOrder, updatedAt: this.clock.now() })
        .where(eq(rooms.id, room.id))
        .run();
    });
  }

  getOwnedQuestion(roomId: string, questionId: string): QuestionRow {
    const question = this.db
      .select()
      .from(questions)
      .where(
        and(eq(questions.id, questionId), eq(questions.ownerRoomId, roomId)),
      )
      .get();
    if (!question) throw notFound('question_not_found', '题目不存在。');
    return question;
  }

  isQuestionLocked(roomId: string, questionId: string): boolean {
    const sessions = this.db
      .select()
      .from(gameSessions)
      .where(eq(gameSessions.roomId, roomId))
      .all();
    return sessions.some(
      (session) =>
        RUNNING_PHASES.has(session.phase) &&
        session.questionIdsJson.includes(questionId),
    );
  }

  isQuestionUsedByAnySession(roomId: string, questionId: string): boolean {
    const sessions = this.db
      .select()
      .from(gameSessions)
      .where(eq(gameSessions.roomId, roomId))
      .all();
    return sessions.some((session) => session.questionIdsJson.includes(questionId));
  }

  toDto(question: QuestionRow): QuestionAdmin {
    const answer =
      question.answerLat === null || question.answerLng === null
        ? null
        : { lat: question.answerLat, lng: question.answerLng };
    return {
      id: question.id,
      status: question.status,
      imageId: question.imageId,
      imageUrl: question.imageId ? imageUrl(question.imageId) : null,
      locationName: question.locationName,
      description: question.description,
      answer,
      notes: question.notes,
      tags: [...question.tagsJson],
      readiness: readinessFor({
        imageId: question.imageId,
        locationName: question.locationName,
        answer,
      }),
      createdAt: toIsoRequired(question.createdAt),
      updatedAt: toIsoRequired(question.updatedAt),
    };
  }

  private assertImageOwnedByRoom(room: RoomRow, imageId: string): void {
    const asset = this.db
      .select()
      .from(imageAssets)
      .where(eq(imageAssets.id, imageId))
      .get();
    if (!asset) {
      throw notFound('image_not_found', '图片资源不存在。');
    }
    if (asset.ownerRoomId !== room.id) {
      throw badRequest('图片资源不属于该房间。');
    }
  }
}

function normalizeOptionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDescription(value: string | null | undefined): string {
  return value === null || value === undefined ? '' : value.trim();
}

function readinessFor(input: {
  imageId: string | null;
  locationName: string | null;
  answer: { lat: number; lng: number } | null;
}): QuestionReadiness {
  const missing: QuestionMissingField[] = [];
  if (!input.imageId) missing.push('image');
  if (!input.locationName || input.locationName.trim().length === 0) {
    missing.push('locationName');
  }
  if (!input.answer) missing.push('answer');
  return { isReady: missing.length === 0, missing };
}

function assertReady(readiness: QuestionReadiness): void {
  if (!readiness.isReady) {
    throw unprocessable('incomplete_question', '题目尚未满足就绪条件。', {
      missing: readiness.missing,
    });
  }
}
