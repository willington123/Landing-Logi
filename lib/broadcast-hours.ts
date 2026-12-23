// When advertising may be sent in Colombia (Ley 2300 de 2023, art. 3 and 5): Monday to Friday 7 a. m.–7 p. m.,
// Saturday 8 a. m.–3 p. m., never on Sundays or holidays. Colombia has no daylight saving: always UTC-5.
const OFFSET = 5 * 3600_000;
const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

function easter(y: number): number {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(y, Math.floor(n / 31), (n % 31) + 1);
}
// Holidays that move to the next Monday (Ley Emiliani).
const monday = (t: number) => t + ((8 - new Date(t).getUTCDay()) % 7) * DAY;

const known = new Map<number, Set<number>>();
export function holidays(y: number): Set<number> {
  const have = known.get(y);
  if (have) return have;
  const p = easter(y);
  const list = [
    ...[[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].map(([m, d]) => utc(y, m, d)),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => monday(utc(y, m, d))),
    p - 3 * DAY, p - 2 * DAY, p + 43 * DAY, p + 64 * DAY, p + 71 * DAY,
  ];
  const set = new Set(list);
  known.set(y, set);
  return set;
}

// [opens, closes] in hours for that Colombian day (a UTC midnight), or null if nothing may be sent.
function hoursOf(day: number): [number, number] | null {
  const d = new Date(day);
  const w = d.getUTCDay();
  if (w === 0 || holidays(d.getUTCFullYear()).has(day)) return null;
  return w === 6 ? [8, 15] : [7, 19];
}

export function adHoursOpen(now: number): boolean {
  const local = now - OFFSET;
  const day = Math.floor(local / DAY) * DAY;
  const h = hoursOf(day);
  const at = (local - day) / 3600_000;
  return Boolean(h && at >= h[0] && at < h[1]);
}
// The same moment if it's allowed, or the next opening.
export function nextAdTime(now: number): number {
  if (adHoursOpen(now)) return now;
  const local = now - OFFSET;
  const today = Math.floor(local / DAY) * DAY;
  for (let i = 0; i < 15; i++) {
    const day = today + i * DAY;
    const h = hoursOf(day);
    const opens = h ? day + h[0] * 3600_000 : 0;
    if (h && opens > local) return opens + OFFSET;
  }
  return now + DAY;
}
export const AD_HOURS_TEXT = 'lunes a viernes de 7 a. m. a 7 p. m. y sábados de 8 a. m. a 3 p. m., sin domingos ni festivos';
