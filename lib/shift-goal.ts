// Modo turno: the store's goal of confirmed orders per day, and how many days in a row it was reached. Days are
// Colombian ones ("2026-12-26").
import { holidays } from '@/lib/broadcast-hours';

const DAY = 86_400_000;
const CO = 5 * 3600_000;
export const dayOf = (t: number) => new Date(t - CO).toISOString().slice(0, 10);
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) + CO;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export const GOAL_MAX = 2000;
export const WEEK = [
  { id: 1, short: 'L', name: 'Lunes' },
  { id: 2, short: 'M', name: 'Martes' },
  { id: 3, short: 'M', name: 'Miércoles' },
  { id: 4, short: 'J', name: 'Jueves' },
  { id: 5, short: 'V', name: 'Viernes' },
  { id: 6, short: 'S', name: 'Sábado' },
  { id: 0, short: 'D', name: 'Domingo' },
];

export interface GoalRule {
  from: string; // first day it applies: changing the goal doesn't rewrite the days before
  n: number;
  days: number[]; // weekdays the team works (0 = Sunday)
}
export interface GoalSaved {
  rules: GoalRule[];
  met: string[]; // days the goal was reached. Once reached it stays, even if an order is cancelled later
  seen?: string; // last finished day already checked
  hideTeam?: boolean;
}
export const ruleOn = (g: GoalSaved, day: string): GoalRule | null => [...g.rules].reverse().find((r) => r.from <= day) || null;

// Days the team doesn't work, and holidays, neither break the streak nor are needed for it.
export function isOff(rule: GoalRule, day: string): boolean {
  const t = Date.parse(`${day}T00:00:00Z`);
  const d = new Date(t);
  return !rule.days.includes(d.getUTCDay()) || holidays(d.getUTCFullYear()).has(t);
}

export function streakOf(g: GoalSaved, today: string): number {
  const met = new Set(g.met);
  let n = met.has(today) ? 1 : 0; // today can still be reached: it only adds
  for (let day = addDays(today, -1), i = 0; i < 800; day = addDays(day, -1), i++) {
    const rule = ruleOn(g, day);
    if (!rule) break;
    if (met.has(day)) n++;
    else if (!isOff(rule, day)) break;
  }
  return n;
}

// One rule per day at most: changing it twice today leaves the last one, and today is judged again.
export function withRule(g: GoalSaved | null, rule: GoalRule): GoalSaved {
  return {
    ...g,
    rules: [...(g?.rules || []).filter((r) => r.from < rule.from), rule].slice(-60),
    met: (g?.met || []).filter((d) => d !== rule.from),
  };
}

export interface GoalView {
  goal: number | null; // null = the store has none
  days: number[];
  showTeam: boolean;
  done: number;
  alone: number; // confirmed without anyone of the team
  team: { name: string; color: string | null; closed: number; me: boolean }[];
  streak: number;
  metToday: boolean;
  off: boolean; // today isn't a working day
}
