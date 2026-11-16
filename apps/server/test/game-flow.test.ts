import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HISTORY_CONTENT_NOTICE,
  type HistoryDetailResponse,
  type QuestionResultResponse,
  type RankingsResponse,
  type RoomHistoryResponse,
  type SessionAdminView,
  type SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createRoom,
  createSession,
  endQuestion,
  errorOf,
  finishSession,
  getSession,
  joinGame,
  nextQuestion,
  setupRoom,
  startSession,
  startTestApp,
  submitAnswer,
  type GameFixture,
  type TestApp,
} from './helpers.js';

function admin(view: SessionAdminView | SessionPlayerView): SessionAdminView {
  return view as SessionAdminView;
}

function playerView(
  view: SessionAdminView | SessionPlayerView,
): SessionPlayerView {
  return view as SessionPlayerView;
}

describe('game session flow, deadlines, results and rankings', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('hides answers while answering, reveals after settlement and finishes with rankings', async () => {
    const fixture: GameFixture = await setupRoom(test.app, {
      questionCount: 2,
      answerDurationSeconds: 10,
    });
    const p1 = await createPlayerClient(test.app, '玩家一');
    const p2 = await createPlayerClient(test.app, '玩家二');
    const p3 = await createPlayerClient(test.app, '未作答玩家');

    const session = await createSession(fixture.host, fixture.joinCode);
    await joinGame(p1.client, fixture.joinCode);
    await joinGame(p3.client, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    expect(started.phase).toBe('answering');
    expect(started.currentIndex).toBe(0);
    expect(started.isLastQuestion).toBe(false);
    expect(started.deadlineAt).toBe(
      new Date(test.clock.now() + 10_000).toISOString(),
    );
    expect(started.currentQuestion?.revealed).toBe(false);
    expect(started.currentQuestion?.locationName).toBeNull();
    expect(started.currentQuestion?.answer).toBeNull();
    expect(started.currentQuestion?.id).toBe(fixture.questionIds[0]);

    const adminDuringAnswer = await getSession(fixture.host, fixture.joinCode);
    expect(adminDuringAnswer.currentQuestion?.answer).toBeNull();
    expect(adminDuringAnswer.currentQuestion?.locationName).toBeNull();

    const earlyResults = await p1.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/session/results`,
    );
    expect(earlyResults.status).toBe(409);
    expect(errorOf(earlyResults).code).toBe('results_not_available');

    const submit1 = await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      fixture.answers[0] ?? { lat: 0, lng: 0 },
    );
    expect(submit1.status).toBe(200);
    const submitData = submit1.data as {
      submission: Record<string, unknown>;
      session: SessionPlayerView;
    };
    expect(submitData.submission).not.toHaveProperty('score');
    expect(submitData.submission).not.toHaveProperty('distanceKm');
    expect(submitData.session.me.hasSubmitted).toBe(true);
    expect(submitData.session.currentQuestion?.answer).toBeNull();

    const revised = await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      fixture.answers[0] ?? { lat: 0, lng: 0 },
    );
    expect(revised.status).toBe(200);
    expect(
      (revised.data as { submission: { revision: number } }).submission.revision,
    ).toBe(2);

    const lateJoin = await joinGame(p2.client, fixture.joinCode);
    expect(lateJoin.phase).toBe('answering');
    expect(lateJoin.currentQuestion?.id).toBe(fixture.questionIds[0]);
    await submitAnswer(
      p2.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      {
        lat: (fixture.answers[0]?.lat ?? 0) + 1,
        lng: fixture.answers[0]?.lng ?? 0,
      },
    );

    const withSubmissions = admin(
      await getSession(fixture.host, fixture.joinCode),
    );
    expect(withSubmissions.submissionCount).toBe(2);
    expect(withSubmissions.playerCount).toBe(3);

    const ended = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
      'end-key-0001',
    );
    expect(ended.status).toBe(200);
    const endedView = ended.data as SessionAdminView;
    expect(endedView.phase).toBe('question_result');
    expect(endedView.phaseVersion).toBe(started.phaseVersion + 1);
    expect(endedView.deadlineAt).toBeNull();
    expect(endedView.currentQuestion?.revealed).toBe(true);
    expect(endedView.canNextQuestion).toBe(true);

    const replay = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
      'end-key-0001',
    );
    expect(replay.status).toBe(200);
    expect((replay.data as SessionAdminView).phaseVersion).toBe(
      endedView.phaseVersion,
    );

    const results1 = await p1.client.request<QuestionResultResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session/results`,
    );
    expect(results1.status).toBe(200);
    expect(results1.data.phase).toBe('question_result');
    expect(results1.data.question.answer).toEqual(fixture.answers[0]);
    expect(results1.data.question.locationName).toBe('测试地点 1');
    expect(results1.data.submissions).toHaveLength(2);
    expect(results1.data.unansweredPlayers.map((row) => row.id)).toEqual([
      p3.player.id,
    ]);
    const p1Result = results1.data.submissions.find(
      (row) => row.playerId === p1.player.id,
    );
    expect(p1Result?.score).toBe(100);
    expect(p1Result?.distanceKm).toBe(0);
    const p2Result = results1.data.submissions.find(
      (row) => row.playerId === p2.player.id,
    );
    expect(p2Result?.score).toBe(82);
    expect(p2Result?.distanceKm).toBeCloseTo(111.195, 3);

    const next = await nextQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      endedView.phaseVersion,
    );
    expect(next.status).toBe(200);
    const nextView = next.data as SessionAdminView;
    expect(nextView.phase).toBe('answering');
    expect(nextView.currentIndex).toBe(1);
    expect(nextView.currentQuestion?.id).toBe(fixture.questionIds[1]);
    expect(nextView.currentQuestion?.revealed).toBe(false);

    await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[1] ?? '',
      fixture.answers[1] ?? { lat: 0, lng: 0 },
    );
    await submitAnswer(
      p2.client,
      fixture.joinCode,
      fixture.questionIds[1] ?? '',
      {
        lat: (fixture.answers[1]?.lat ?? 0) + 1,
        lng: fixture.answers[1]?.lng ?? 0,
      },
    );

    const rankingsTooEarly = await fixture.host.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/rankings`,
    );
    expect(rankingsTooEarly.status).toBe(409);
    expect(errorOf(rankingsTooEarly).code).toBe('session_not_finished');

    test.clock.advance(10_000);
    const settled = playerView(await getSession(p1.client, fixture.joinCode));
    expect(settled.phase).toBe('question_result');
    expect(settled.currentIndex).toBe(1);
    expect(settled.currentQuestion?.revealed).toBe(true);
    expect(settled.deadlineAt).toBeNull();
    const settledVersion = settled.phaseVersion;

    const settledAgain = admin(
      await getSession(fixture.host, fixture.joinCode),
    );
    expect(settledAgain.phaseVersion).toBe(settledVersion);

    const afterDeadline = await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[1] ?? '',
      fixture.answers[1] ?? { lat: 0, lng: 0 },
    );
    expect(afterDeadline.status).toBe(409);
    expect(errorOf(afterDeadline).code).toBe('submission_closed');

    const staleEnd = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      nextView.phaseVersion,
      'stale-end-key-0001',
    );
    expect(staleEnd.status).toBe(409);
    expect(errorOf(staleEnd).code).toBe('stale_phase_version');

    const lateEnd = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      settledVersion,
      'late-end-key-0001',
    );
    expect(lateEnd.status).toBe(409);
    expect(errorOf(lateEnd).code).toBe('phase_conflict');

    const finished = await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      settledVersion,
      'finish-key-0001',
    );
    expect(finished.status).toBe(200);
    const finishedView = finished.data as SessionAdminView;
    expect(finishedView.phase).toBe('finished');
    expect(finishedView.endedAt).not.toBeNull();

    const rankings = await p1.client.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/rankings`,
    );
    expect(rankings.status).toBe(200);
    expect(rankings.data.questionCount).toBe(2);
    expect(rankings.data.totalPossibleScore).toBe(200);
    expect(rankings.data.rankings).toHaveLength(3);
    expect(rankings.data.rankings.map((row) => row.playerId)).not.toContain(
      undefined,
    );
    const p1Rank = rankings.data.rankings.find(
      (row) => row.playerId === p1.player.id,
    );
    const p2Rank = rankings.data.rankings.find(
      (row) => row.playerId === p2.player.id,
    );
    const p3Rank = rankings.data.rankings.find(
      (row) => row.playerId === p3.player.id,
    );
    expect(p1Rank?.totalScore).toBe(200);
    expect(p1Rank?.answeredQuestionCount).toBe(2);
    expect(p2Rank?.totalScore).toBeGreaterThan(0);
    expect(p2Rank?.totalScore).toBeLessThan(200);
    expect(p3Rank?.totalScore).toBe(0);
    expect(p3Rank?.answeredQuestionCount).toBe(0);
    expect(new Set(rankings.data.rankings.map((row) => row.playerId)).size).toBe(
      3,
    );
    expect(rankings.data.rankings.some((row) => row.nickname === '房主浏览器')).toBe(
      false,
    );

    const finalResults = await p1.client.request<QuestionResultResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session/results`,
    );
    expect(finalResults.status).toBe(200);
    expect(finalResults.data.questionIndex).toBe(1);
    expect(finalResults.data.phase).toBe('finished');

    const history = await fixture.host.request<RoomHistoryResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/history`,
    );
    expect(history.status).toBe(200);
    expect(history.data.contentNotice).toBe(HISTORY_CONTENT_NOTICE);
    expect(history.data.sessions).toHaveLength(1);
    expect(history.data.sessions[0]?.topScore).toBe(200);
    expect(history.data.sessions[0]?.winners.map((row) => row.id)).toEqual([
      p1.player.id,
    ]);
    expect(history.data.sessions[0]?.answeredPlayerCount).toBe(2);

    const historyDetail = await fixture.host.request<HistoryDetailResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/history/${session.id}`,
    );
    expect(historyDetail.status).toBe(200);
    expect(historyDetail.data.scoresFrozen).toBe(true);
    expect(historyDetail.data.questions).toHaveLength(2);
    expect(historyDetail.data.questions[0]?.currentQuestion.locationName).toBe(
      '测试地点 1',
    );
    const historicQ1Submission = historyDetail.data.questions[0]?.submissions.find(
      (row) => row.playerId === p1.player.id,
    );
    expect(historicQ1Submission?.score).toBe(100);

    const playerHistory = await p1.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/history`,
    );
    expect(playerHistory.status).toBe(401);
    expect(errorOf(playerHistory).code).toBe('admin_required');
  });

  it('uses competition ranking with ties and includes zero-score non-submitters', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const p1 = await createPlayerClient(test.app, '并列甲');
    const p2 = await createPlayerClient(test.app, '并列乙');
    const p3 = await createPlayerClient(test.app, '零分');
    const session = await createSession(fixture.host, fixture.joinCode);
    for (const player of [p1, p2, p3]) {
      await joinGame(player.client, fixture.joinCode);
    }
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    const answer = fixture.answers[0] ?? { lat: 0, lng: 0 };
    await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      answer,
    );
    await submitAnswer(
      p2.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      answer,
    );
    const ended = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
    );
    await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      (ended.data as SessionAdminView).phaseVersion,
    );
    const rankings = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/rankings`,
    );
    expect(rankings.status).toBe(200);
    const ranks = rankings.data.rankings.map((row) => row.rank);
    expect(ranks).toEqual([1, 1, 3]);
    expect(
      rankings.data.rankings.filter((row) => row.totalScore === 100),
    ).toHaveLength(2);
    expect(
      rankings.data.rankings.find((row) => row.playerId === p3.player.id)
        ?.totalScore,
    ).toBe(0);
    const history = await fixture.host.request<RoomHistoryResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/history`,
    );
    expect(history.data.sessions[0]?.winners).toHaveLength(2);
    expect(history.data.sessions[0]?.topScore).toBe(100);
  });

  it('is idempotent per action key and rejects stale phase versions', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const session = await createSession(fixture.host, fixture.joinCode);
    const startKey = 'start-key-0001';
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
      startKey,
    );
    expect(started.phaseVersion).toBe(1);

    const replayStart = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
      startKey,
    );
    expect(replayStart.phaseVersion).toBe(1);

    const differentKeyStart = await fixture.host.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/start`,
      {
        json: { expectedPhaseVersion: session.phaseVersion },
        headers: { 'idempotency-key': 'different-start-key-0001' },
      },
    );
    expect(differentKeyStart.status).toBe(409);
    expect(errorOf(differentKeyStart).code).toBe('stale_phase_version');

    const reusedKey = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
      startKey,
    );
    expect(reusedKey.status).toBe(409);
    expect(errorOf(reusedKey).code).toBe('idempotency_key_reused');

    const endKey = 'end-key-0002';
    const ended = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
      endKey,
    );
    expect(ended.status).toBe(200);
    const endedView = ended.data as SessionAdminView;
    expect(endedView.phaseVersion).toBe(2);
    const replayEnd = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
      endKey,
    );
    expect(replayEnd.status).toBe(200);
    expect((replayEnd.data as SessionAdminView).phaseVersion).toBe(2);

    const differentEndKey = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      endedView.phaseVersion,
      'end-key-0003',
    );
    expect(differentEndKey.status).toBe(409);
    expect(errorOf(differentEndKey).code).toBe('phase_conflict');

    const malformedKey = await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      endedView.phaseVersion,
      'short',
    );
    expect(malformedKey.status).toBe(400);
    expect(errorOf(malformedKey).code).toBe('validation_error');

    test.clock.advance(10_000);
    const afterClock = admin(await getSession(fixture.host, fixture.joinCode));
    expect(afterClock.phase).toBe('question_result');
    expect(afterClock.phaseVersion).toBe(2);

    const finished = await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      afterClock.phaseVersion,
      'finish-key-0002',
    );
    expect(finished.status).toBe(200);
    expect((finished.data as SessionAdminView).phase).toBe('finished');
    const replayFinish = await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      afterClock.phaseVersion,
      'finish-key-0002',
    );
    expect(replayFinish.status).toBe(200);
    expect((replayFinish.data as SessionAdminView).phaseVersion).toBe(
      (finished.data as SessionAdminView).phaseVersion,
    );
  });

  it('isolates sessions, freezes scores and shows current edited question content in history', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const p1 = await createPlayerClient(test.app, '多赛次玩家');
    const session1 = await createSession(fixture.host, fixture.joinCode);
    await joinGame(p1.client, fixture.joinCode);
    const started1 = await startSession(
      fixture.host,
      fixture.joinCode,
      session1.id,
      session1.phaseVersion,
    );
    await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      {
        lat: (fixture.answers[0]?.lat ?? 0) + 1,
        lng: fixture.answers[0]?.lng ?? 0,
      },
    );
    const ended1 = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session1.id,
      started1.phaseVersion,
    );
    await finishSession(
      fixture.host,
      fixture.joinCode,
      session1.id,
      (ended1.data as SessionAdminView).phaseVersion,
    );
    const rankings1 = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session1.id}/rankings`,
    );
    expect(rankings1.data.rankings[0]?.totalScore).toBe(82);

    const session2 = await createSession(fixture.host, fixture.joinCode);
    expect(session2.sequence).toBe(2);
    await joinGame(p1.client, fixture.joinCode);
    const started2 = await startSession(
      fixture.host,
      fixture.joinCode,
      session2.id,
      session2.phaseVersion,
    );
    await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      { lat: 10, lng: 10 },
    );
    const ended2 = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session2.id,
      started2.phaseVersion,
    );
    await finishSession(
      fixture.host,
      fixture.joinCode,
      session2.id,
      (ended2.data as SessionAdminView).phaseVersion,
    );
    const rankings2 = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session2.id}/rankings`,
    );
    expect(rankings2.data.rankings[0]?.totalScore).toBeLessThan(100);

    const oldRankingsAgain = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session1.id}/rankings`,
    );
    expect(oldRankingsAgain.data.rankings[0]?.totalScore).toBe(82);

    const history = await fixture.host.request<RoomHistoryResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/history`,
    );
    expect(history.data.sessions.map((row) => row.sequence)).toEqual([2, 1]);

    const edit = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/questions/${fixture.questionIds[0]}`,
      {
        json: {
          locationName: '后来编辑的地点',
          answer: { lat: 40.0, lng: 100.0 },
          status: 'ready',
        },
      },
    );
    expect(edit.status).toBe(200);

    const detail = await fixture.host.request<HistoryDetailResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/history/${session1.id}`,
    );
    expect(detail.status).toBe(200);
    expect(detail.data.scoresFrozen).toBe(true);
    expect(detail.data.contentNotice).toBe(HISTORY_CONTENT_NOTICE);
    expect(detail.data.questions[0]?.currentQuestion.locationName).toBe(
      '后来编辑的地点',
    );
    expect(detail.data.questions[0]?.currentQuestion.answer).toEqual({
      lat: 40,
      lng: 100,
    });
    expect(detail.data.questions[0]?.submissions[0]?.score).toBe(82);
    expect(
      detail.data.questions[0]?.submissions[0]?.distanceKm,
    ).toBeCloseTo(111.195, 3);
    expect(detail.data.rankings[0]?.totalScore).toBe(82);

    const latestResults = await fixture.host.request<QuestionResultResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session/results`,
    );
    expect(latestResults.status).toBe(200);
    expect(latestResults.data.question.locationName).toBe('后来编辑的地点');
    expect(latestResults.data.submissions[0]?.score).toBe(rankings2.data.rankings[0]?.totalScore);

    const oldRankingsFinal = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session1.id}/rankings`,
    );
    expect(oldRankingsFinal.data.rankings[0]?.totalScore).toBe(82);
  });

  it('allows late joiners to play only from the current question', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 2,
      answerDurationSeconds: 10,
    });
    const p1 = await createPlayerClient(test.app, '全程玩家');
    const p4 = await createPlayerClient(test.app, '中途玩家');
    const session = await createSession(fixture.host, fixture.joinCode);
    await joinGame(p1.client, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    await submitAnswer(
      p1.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      fixture.answers[0] ?? { lat: 0, lng: 0 },
    );
    const ended = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
    );
    const next = await nextQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      (ended.data as SessionAdminView).phaseVersion,
    );
    const nextView = next.data as SessionAdminView;

    const joined = await joinGame(p4.client, fixture.joinCode);
    expect(joined.currentQuestion?.id).toBe(fixture.questionIds[1]);
    const pastQuestion = await submitAnswer(
      p4.client,
      fixture.joinCode,
      fixture.questionIds[0] ?? '',
      fixture.answers[0] ?? { lat: 0, lng: 0 },
    );
    expect(pastQuestion.status).toBe(409);
    expect(errorOf(pastQuestion).code).toBe('question_mismatch');
    const currentQuestion = await submitAnswer(
      p4.client,
      fixture.joinCode,
      fixture.questionIds[1] ?? '',
      fixture.answers[1] ?? { lat: 0, lng: 0 },
    );
    expect(currentQuestion.status).toBe(200);
    const ended2 = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      nextView.phaseVersion,
    );
    await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      (ended2.data as SessionAdminView).phaseVersion,
    );

    const rankings = await fixture.host.request<RankingsResponse>(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/rankings`,
    );
    const p4Ranking = rankings.data.rankings.find(
      (row) => row.playerId === p4.player.id,
    );
    expect(p4Ranking?.answeredQuestionCount).toBe(1);
    expect(p4Ranking?.totalScore).toBe(100);

    const unjoined = await createPlayerClient(test.app, '旁观者');
    const unjoinedResults = await unjoined.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/session/results`,
    );
    expect(unjoinedResults.status).toBe(403);
    expect(errorOf(unjoinedResults).code).toBe('not_joined');
    const unjoinedRankings = await unjoined.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/rankings`,
    );
    expect(unjoinedRankings.status).toBe(403);
    expect(errorOf(unjoinedRankings).code).toBe('not_joined');
  });
});
