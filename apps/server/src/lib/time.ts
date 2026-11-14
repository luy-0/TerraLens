export function toIso(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined) return null;
  return new Date(ms).toISOString();
}

export function toIsoRequired(ms: number): string {
  return new Date(ms).toISOString();
}

export function secondsToMs(seconds: number): number {
  return seconds * 1000;
}
