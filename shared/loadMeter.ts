import { issueIsBoardDone } from './columnMeta';
import type { TrackerIssue } from './types';

export type LoadMeter = {
  fill: number;
  hasPoints: boolean;
  meanRemaining: number;
  openTasks: number;
  donePoints: number;
  totalPoints: number;
};

export const EMPTY_LOAD_METER: LoadMeter = {
  fill: 0,
  hasPoints: false,
  meanRemaining: 0,
  openTasks: 0,
  donePoints: 0,
  totalPoints: 0,
};

export function loadMeter(
  issues: Iterable<TrackerIssue>,
  doneStatusKeys: ReadonlySet<string> | undefined,
  finalKeys: ReadonlySet<string> | null | undefined,
): LoadMeter {
  const seen = new Set<string>();
  let totalPoints = 0;
  let finalPoints = 0;
  let anyPoints = false;
  let openTasks = 0;
  let remainingPoints = 0;
  let remainingCounted = 0;
  for (const issue of issues) {
    if (seen.has(issue.key)) continue;
    seen.add(issue.key);
    const done = issueIsBoardDone(issue, doneStatusKeys, finalKeys);
    if (!done) openTasks += 1;
    const points = issue.storyPoints;
    if (points == null || !Number.isFinite(points)) continue;
    anyPoints = true;
    totalPoints += points;
    if (done) finalPoints += points;
    else {
      remainingPoints += points;
      remainingCounted += 1;
    }
  }
  return {
    fill: totalPoints > 0 ? finalPoints / totalPoints : 0,
    hasPoints: anyPoints,
    meanRemaining: remainingCounted > 0 ? remainingPoints / remainingCounted : 0,
    openTasks,
    donePoints: finalPoints,
    totalPoints,
  };
}

export function loadPointsTip(meter: LoadMeter): string {
  return `${formatPoints(meter.donePoints)}/${formatPoints(meter.totalPoints)}`;
}

function formatPoints(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

export function loadBarColor(meanRemaining: number): string {
  if (meanRemaining <= 0) return '#7d9a78';
  if (meanRemaining <= 2) return '#8aa878';
  if (meanRemaining <= 3) return '#a3a06a';
  if (meanRemaining <= 5) return '#c4a15a';
  if (meanRemaining <= 8) return '#c4845a';
  if (meanRemaining <= 13) return '#c46a62';
  return '#b85a5a';
}

export function autoRowColor(openTasks: number, daysLeft: number | null): string {
  if (openTasks <= 0) return '#eef4ea';
  const days = daysLeft == null ? 14 : Math.max(0, daysLeft);
  const factor = days <= 0 ? 2 : days >= 14 ? 0.5 : 14 / days;
  const pressure = openTasks * factor;
  if (pressure <= 1) return '#eef4ea';
  if (pressure <= 3) return '#f3f6ee';
  if (pressure <= 6) return '#f6f3e6';
  if (pressure <= 10) return '#f6ebe0';
  return '#f6e6e6';
}

export function latestSprintEnd(sprints: Array<{ endDate?: string | null }>): string | null {
  let end: string | null = null;
  for (const sprint of sprints) {
    const value = (sprint.endDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) continue;
    if (end == null || value > end) end = value;
  }
  return end;
}

export function localTodayIso(snapshotDate?: string | null): string {
  const snapshot = (snapshotDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(snapshot)) return snapshot;
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function daysUntil(endDate: string | null, today: string): number | null {
  if (!endDate) return null;
  const end = isoDay(endDate);
  const now = isoDay(today);
  if (end == null || now == null) return null;
  return Math.round((end - now) / 86_400_000);
}

function isoDay(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
