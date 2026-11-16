/**
 * Ordering rules for complete live views.
 *
 * A full read is authoritative only if it is not older than what is already on
 * screen. phaseVersion alone is not enough: submissions do not bump it, and a
 * new session restarts it at 1.
 */
export interface LiveViewOrder {
  roomCode: string;
  session: {
    id: string;
    sequence: number;
    version: number;
  };
  serverTime: string;
  myAnswer?: { revision: number } | null;
}

function revisionOf(view: LiveViewOrder): number | null {
  return view.myAnswer?.revision ?? null;
}

function timeOf(view: LiveViewOrder): number {
  const parsed = Date.parse(view.serverTime);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function shouldApplyView(
  current: LiveViewOrder | null,
  incoming: LiveViewOrder,
): boolean {
  if (!current) return true;
  // A hook is scoped to one room. Never let an old code generation write in.
  if (current.roomCode !== incoming.roomCode) return false;

  const currentSequence = current.session.sequence;
  const incomingSequence = incoming.session.sequence;
  if (incomingSequence < currentSequence) return false;
  if (incomingSequence > currentSequence) return true;

  // Same sequence with a different id is not a legitimate transition.
  if (current.session.id !== incoming.session.id) return false;

  if (incoming.session.version > current.session.version) return true;
  if (incoming.session.version < current.session.version) return false;

  const currentRevision = revisionOf(current);
  const incomingRevision = revisionOf(incoming);
  if (currentRevision !== null && incomingRevision === null) return false;
  if (currentRevision !== null && incomingRevision !== null) {
    if (incomingRevision < currentRevision) return false;
    if (incomingRevision > currentRevision) return true;
  }

  return timeOf(incoming) >= timeOf(current);
}

/**
 * Monotonic request ordering + code-generation guard.
 *
 * - begin() marks a new read.
 * - A read may be *superseded* by a newer read without being discarded: the last
 *   completed read of the same generation is still allowed to apply, because
 *   `shouldApplyView` already rejects anything older than what is on screen.
 *   否则慢网下“SSE 触发的新请求”会作废已经到手的完整视图，白等下一个 RTT
 *   （实测 3 秒延迟下揭题整体推迟约 6 秒）。
 * - invalidate() is called after an authoritative write (e.g. submit response):
 *   it bumps the generation so every already in-flight read is permanently stale.
 * - advanceGeneration() is called when the room code/effect changes; every
 *   older read becomes permanently stale, even if a new effect later resets
 *   other shared flags.
 */
export class LiveRequestGate {
  private generation = 0;
  private sequence = 0;

  advanceGeneration(): number {
    this.generation += 1;
    this.sequence = 0;
    return this.generation;
  }

  begin(): { generation: number; sequence: number } {
    this.sequence += 1;
    return { generation: this.generation, sequence: this.sequence };
  }

  /** 同一代次（未被写入 / 换房间作废）的读可以应用，顺序由 `shouldApplyView` 判定。 */
  isLive(ticket: { generation: number; sequence: number }): boolean {
    return ticket.generation === this.generation;
  }

  /** 严格最新读（仅用于诊断 / 测试）。 */
  isCurrent(ticket: { generation: number; sequence: number }): boolean {
    return (
      ticket.generation === this.generation &&
      ticket.sequence === this.sequence
    );
  }

  invalidate(): void {
    // 写入后作废所有在读 GET：提升代次，旧读永远不再应用。
    this.generation += 1;
    this.sequence = 0;
  }
}
