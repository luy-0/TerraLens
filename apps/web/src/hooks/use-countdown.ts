import { useEffect, useMemo, useState } from "react";

/**
 * Countdown based on the server-provided deadline and server timestamp.
 * The offset prevents a phone with a skewed clock from showing the wrong time.
 */
export function useCountdown(
  deadlineAt: string | null | undefined,
  serverTime?: string | null,
  active = true,
) {
  const offset = useMemo(() => {
    if (!serverTime) return 0;
    const server = Date.parse(serverTime);
    return Number.isFinite(server) ? server - Date.now() : 0;
  }, [serverTime]);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active || !deadlineAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active, deadlineAt]);

  const deadline = deadlineAt ? Date.parse(deadlineAt) : Number.NaN;
  if (!deadlineAt || Number.isNaN(deadline)) {
    return {
      seconds: null as number | null,
      remainingMs: null as number | null,
      expired: false,
    };
  }

  const remainingMs = Math.max(0, deadline - (now + offset));
  return {
    seconds: Math.ceil(remainingMs / 1000),
    remainingMs,
    expired: remainingMs <= 0,
  };
}

export function serverNow(serverTime?: string | null): number {
  if (!serverTime) return Date.now();
  const server = Date.parse(serverTime);
  return Number.isFinite(server) ? server : Date.now();
}
