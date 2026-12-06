import { Timestamp } from 'firebase-admin/firestore';

/** Firestore Timestamp (or Date) to an ISO string; anything else to null. */
export function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return null;
}

/** UTC calendar day, `YYYY-MM-DD`; the id of `trees/{id}/daily/{day}` documents. */
export function dayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** The last `days` UTC day keys, oldest first, ending today. */
export function lastDays(days: number, today: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    keys.push(dayKey(d));
  }
  return keys;
}
