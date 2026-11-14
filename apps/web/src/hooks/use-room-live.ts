import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { isApiError, isAuthError } from "@/lib/api/errors";
import type { HostLiveView, PlayerLiveView } from "@/lib/api/types";
import { LiveRequestGate, shouldApplyView } from "@/lib/live-order";

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

export interface RoomLiveResult<T> {
  view: T | null;
  loading: boolean;
  error: unknown;
  connection: ConnectionState;
  lastSyncedAt: number | null;
  refresh: () => Promise<void>;
  /** Apply an authoritative write response (e.g. submit) without a re-read. */
  applyServerView: (view: T) => void;
}

type Mode = "player" | "host";
type View = PlayerLiveView | HostLiveView;

const POLL_INTERVAL_MS = 4000;
const STALE_AFTER_MS = 22000;

export function useRoomLive(
  mode: "player",
  code: string,
): RoomLiveResult<PlayerLiveView>;
export function useRoomLive(
  mode: "host",
  code: string,
): RoomLiveResult<HostLiveView>;
// The public overloads narrow the view for player/host. `any` is only the
// implementation bridge; callers still see RoomLiveResult<PlayerLiveView> or
// RoomLiveResult<HostLiveView>.
export function useRoomLive(
  mode: Mode,
  code: string,
): RoomLiveResult<any> {
  const [view, setView] = useState<View | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [connection, setConnection] =
    useState<ConnectionState>("connecting");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const viewRef = useRef<View | null>(null);
  const disposedRef = useRef(false);
  const gateRef = useRef(new LiveRequestGate());
  const sseOpenRef = useRef(false);
  const retryCountRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const debounceRef = useRef<number | null>(null);
  const lastEventAtRef = useRef(Date.now());

  const applyView = useCallback((incoming: View) => {
    setView((current) => {
      if (!shouldApplyView(current, incoming)) return current;
      viewRef.current = incoming;
      return incoming;
    });
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (disposedRef.current) return;
    const ticket = gateRef.current.begin();
    try {
      const incoming =
        mode === "player"
          ? await api.getPlayerRoom(code)
          : await api.getHostRoom(code);
      if (disposedRef.current || !gateRef.current.isCurrent(ticket)) return;

      applyView(incoming);
      retryCountRef.current = 0;
      setError(null);
      setLastSyncedAt(Date.now());
      lastEventAtRef.current = Date.now();
      setConnection((current) =>
        sseOpenRef.current
          ? "connected"
          : current === "offline"
            ? "reconnecting"
            : current === "connecting"
              ? "connecting"
              : "reconnecting",
      );
      if (sseOpenRef.current) stopPolling();
    } catch (cause) {
      if (disposedRef.current || !gateRef.current.isCurrent(ticket)) return;

      if (isAuthError(cause)) {
        // The page switches to join/key-recovery based on a cleared view.
        stopPolling();
        setView(null);
        viewRef.current = null;
        setError(cause);
        setConnection("reconnecting");
        return;
      }

      retryCountRef.current += 1;
      setError(cause);
      if (isApiError(cause) && cause.status === 0) {
        setConnection("offline");
      }
      // Repeated read failures degrade to polling even while SSE is open.
      if (retryCountRef.current >= 2) stopPollingAndStart();
    } finally {
      if (disposedRef.current || !gateRef.current.isCurrent(ticket)) return;
      setLoading(false);
    }
  }, [applyView, code, mode, stopPolling]);

  // Defined after refresh to avoid a circular hook dependency; the retry effect
  // below starts polling after repeated failures.
  const stopPollingAndStart = useCallback(() => {
    if (pollTimerRef.current !== null) return;
    pollTimerRef.current = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void refresh();
    }, POLL_INTERVAL_MS);
  }, [refresh]);

  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void refresh();
    }, 140);
  }, [refresh]);

  const applyServerView = useCallback(
    (incoming: View) => {
      // A write response wins over any GET that was already in flight.
      gateRef.current.invalidate();
      applyView(incoming);
      retryCountRef.current = 0;
      setError(null);
      setLastSyncedAt(Date.now());
      lastEventAtRef.current = Date.now();
      setConnection((current) =>
        sseOpenRef.current
          ? "connected"
          : current === "connecting"
            ? "connecting"
            : "reconnecting",
      );
    },
    [applyView],
  );

  useEffect(() => {
    disposedRef.current = false;
    gateRef.current.advanceGeneration();
    sseOpenRef.current = false;
    retryCountRef.current = 0;
    setLoading(true);
    setError(null);
    setView(null);
    viewRef.current = null;
    setConnection("connecting");
    lastEventAtRef.current = Date.now();
    void refresh();

    let generation = 0;
    let retryTimer: number | null = null;
    let unsubscribe: () => void = () => {};

    const clearRetry = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (retryTimer !== null || disposedRef.current) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!disposedRef.current) connect();
      }, 3000);
    };

    const connect = () => {
      const currentGeneration = ++generation;
      unsubscribe();
      unsubscribe = api.subscribeRoom(
        code,
        (event) => {
          if (disposedRef.current || currentGeneration !== generation) return;
          lastEventAtRef.current = Date.now();
          if (event.type === "heartbeat") return;
          // Always read the complete view on a notification. This also covers a
          // brand-new session whose version restarts at 1.
          scheduleRefresh();
        },
        (state) => {
          if (disposedRef.current || currentGeneration !== generation) return;
          if (state === "open") {
            clearRetry();
            sseOpenRef.current = true;
            setConnection("connected");
            stopPolling();
            // A reconnect always reads the complete view, not a cached patch.
            void refresh();
          } else {
            sseOpenRef.current = false;
            setConnection((current) =>
              current === "offline" ? current : "reconnecting",
            );
            stopPollingAndStart();
            scheduleReconnect();
          }
        },
      );
    };

    connect();

    const heartbeatTimer = window.setInterval(() => {
      if (Date.now() - lastEventAtRef.current > STALE_AFTER_MS) {
        sseOpenRef.current = false;
        setConnection((current) =>
          current === "offline" ? current : "reconnecting",
        );
        stopPollingAndStart();
        scheduleReconnect();
      }
    }, 5000);

    const handleOnline = () => {
      sseOpenRef.current = false;
      setConnection("reconnecting");
      connect();
      void refresh();
    };
    const handleOffline = () => {
      sseOpenRef.current = false;
      setConnection("offline");
      stopPollingAndStart();
    };
    const handleVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      disposedRef.current = true;
      gateRef.current.advanceGeneration();
      sseOpenRef.current = false;
      generation += 1;
      clearRetry();
      unsubscribe();
      stopPolling();
      window.clearInterval(heartbeatTimer);
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [
    code,
    refresh,
    scheduleRefresh,
    stopPolling,
    stopPollingAndStart,
  ]);

  // Self-heal a failed complete read even while SSE is open and no new event
  // arrives. Authentication failures intentionally go to the page branches.
  useEffect(() => {
    if (!error || isAuthError(error)) return;
    const attempt = Math.max(1, retryCountRef.current);
    if (attempt >= 2) stopPollingAndStart();
    const delay = Math.min(1000 * 2 ** Math.min(attempt - 1, 3), 8000);
    const timer = window.setTimeout(() => void refresh(), delay);
    return () => window.clearTimeout(timer);
  }, [error, refresh, stopPollingAndStart]);

  // If the SSE notification for "time is up" is delayed or lost, refresh just
  // after the deadline. Both timers are tracked so switching code/room cannot
  // fire an old-room request from the second refresh.
  const deadline =
    view?.session.phase === "answering" ? view.session.deadlineAt : null;
  useEffect(() => {
    if (!deadline) return;
    const target = Date.parse(deadline);
    if (Number.isNaN(target)) return;
    const offset = view?.serverTime ? Date.parse(view.serverTime) - Date.now() : 0;
    const delay = Math.max(0, target - (Date.now() + offset)) + 900;
    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        void refresh();
        timers.push(window.setTimeout(() => void refresh(), 2200));
      }, delay),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [deadline, refresh, view?.serverTime]);

  return {
    view,
    loading,
    error,
    connection,
    lastSyncedAt,
    refresh,
    applyServerView,
  };
}
