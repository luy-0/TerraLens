import type { RoomStateEvent } from '@terralens/contracts';

export type RealtimeListener = (eventName: string, payload: unknown) => void;

/**
 * 单进程内 SSE 订阅中心。只广播安全的房间状态摘要；完整视图由客户端按需
 * 通过 HTTP 重新拉取，避免把答案/坐标误发给错误角色。
 */
export class RealtimeHub {
  private readonly rooms = new Map<string, Set<RealtimeListener>>();

  subscribe(roomId: string, listener: RealtimeListener): () => void {
    let listeners = this.rooms.get(roomId);
    if (!listeners) {
      listeners = new Set();
      this.rooms.set(roomId, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
      if (listeners && listeners.size === 0) {
        this.rooms.delete(roomId);
      }
    };
  }

  publish(roomId: string, eventName: string, payload: unknown): void {
    const listeners = this.rooms.get(roomId);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      try {
        listener(eventName, payload);
      } catch {
        listeners.delete(listener);
      }
    }
  }

  publishRoomState(roomId: string, event: RoomStateEvent): void {
    this.publish(roomId, 'room-state', event);
  }

  subscriberCount(roomId: string): number {
    return this.rooms.get(roomId)?.size ?? 0;
  }

  close(): void {
    this.rooms.clear();
  }
}
