import { sourceStatusesOf } from './boardColumns';
import type { BoardColumnConfig, ColumnDuty, ColumnOwnerRole, TrackerIssue } from './types';

export function normalizeColumnDuty(value: string | null | undefined): ColumnDuty {
  if (
    value === 'review' ||
    value === 'testing' ||
    value === 'development' ||
    value === 'ai' ||
    value === 'final'
  ) {
    return value;
  }
  return '';
}

export function normalizeColumnOwnerRole(value: string | null | undefined): ColumnOwnerRole {
  if (value === 'developer' || value === 'qa') return value;
  return '';
}

export type ColumnRole = 'review' | 'testing' | 'other';

export function columnRole(col: {
  duty?: string;
  alias?: string;
  statusKey?: string;
  statusDisplay?: string;
  columnName?: string;
}): ColumnRole {
  if (col.duty === 'review' || col.duty === 'testing') return col.duty;
  return 'other';
}

export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now - t) / (24 * 60 * 60 * 1000)));
}

export function issueMissingOwner(issue: TrackerIssue, role: ColumnRole): boolean {
  if (role === 'review') return !issue.reviewerDisplay?.trim();
  if (role === 'testing') return !issue.qaDisplay?.trim();
  return false;
}

export type MissingBadgeTone = 'warn' | 'muted';

export type CellMissingBadges = {
  missingReviewer: boolean;
  missingTester: boolean;
  reviewerTone: MissingBadgeTone;
  testerTone: MissingBadgeTone;
};

/** Missing R/T in any column. Filled danger icons only when the column tag is Ревью or Тесты. */
export function cellMissingBadges(
  issues: TrackerIssue[],
  col: BoardColumnConfig | { alias: string; statusKey: string; statusDisplay?: string },
): CellMissingBadges {
  const role = columnRole(col);
  const missingReviewer = issues.some((i) => !i.reviewerDisplay?.trim());
  const missingTester = issues.some((i) => !i.qaDisplay?.trim());
  return {
    missingReviewer,
    missingTester,
    reviewerTone: role === 'review' ? 'warn' : 'muted',
    testerTone: role === 'testing' ? 'warn' : 'muted',
  };
}

export function issueMissingBadges(
  issue: TrackerIssue,
  col: BoardColumnConfig | { alias: string; statusKey: string; statusDisplay?: string; columnName?: string },
): CellMissingBadges {
  return cellMissingBadges([issue], col);
}

export function cellHasMissingOwner(
  issues: TrackerIssue[],
  col: BoardColumnConfig | { alias: string; statusKey: string; statusDisplay?: string },
): boolean {
  const b = cellMissingBadges(issues, col);
  return b.missingReviewer || b.missingTester;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type TimeWarn = 'stale' | 'overdue';
export type DeadlineTone = 'overdue' | 'soon' | 'later';

/** Latest of status change / last comment, or null if unknown. */
export function issueLastActivityMs(issue: TrackerIssue): number | null {
  const statusTs = issue.statusStartTime ? Date.parse(issue.statusStartTime) : NaN;
  const commentTs = issue.lastCommentUpdatedAt
    ? Date.parse(issue.lastCommentUpdatedAt)
    : NaN;
  const times = [statusTs, commentTs].filter((t) => !Number.isNaN(t));
  if (!times.length) return null;
  return Math.max(...times);
}

/** Stale: no status change and no comment for more than a week. */
export function isIssueStale(issue: TrackerIssue, now = Date.now()): boolean {
  const lastActivity = issueLastActivityMs(issue);
  if (lastActivity == null) return false;
  return now - lastActivity > WEEK_MS;
}

/** Overdue: deadline date is before today (local calendar). */
export function isIssueOverdue(issue: TrackerIssue, now = Date.now()): boolean {
  if (!issue.deadline) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(issue.deadline.trim());
  if (!m) return false;
  const deadlineDay = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now);
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return deadlineDay < todayDay;
}

function deadlineDay(issue: TrackerIssue): Date | null {
  if (!issue.deadline) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(issue.deadline.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function localDay(now: number): Date {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

/** Days from today to the deadline. Negative when the date is already past. */
export function deadlineDaysLeft(issue: TrackerIssue, now = Date.now()): number | null {
  const day = deadlineDay(issue);
  if (!day) return null;
  return Math.round((day.getTime() - localDay(now).getTime()) / DAY_MS);
}

export function issueDeadlineTone(issue: TrackerIssue, now = Date.now()): DeadlineTone | null {
  const days = deadlineDaysLeft(issue, now);
  if (days == null) return null;
  if (days < 0) return 'overdue';
  if (days <= 5) return 'soon';
  return 'later';
}

export function cellDeadlineTone(issues: TrackerIssue[], now = Date.now()): DeadlineTone | null {
  let tone: DeadlineTone | null = null;
  for (const issue of issues) {
    const next = issueDeadlineTone(issue, now);
    if (next === 'overdue') return 'overdue';
    if (next === 'soon') tone = 'soon';
    else if (next === 'later' && tone == null) tone = 'later';
  }
  return tone;
}

/** Kept for widgets: stale or overdue. Table clocks use the deadline tone. */
export function issueTimeWarn(issue: TrackerIssue, now = Date.now()): TimeWarn | null {
  if (isIssueStale(issue, now)) return 'stale';
  if (isIssueOverdue(issue, now)) return 'overdue';
  return null;
}

export function cellTimeWarn(issues: TrackerIssue[], now = Date.now()): TimeWarn | null {
  if (issues.some((i) => isIssueStale(i, now))) return 'stale';
  if (issues.some((i) => isIssueOverdue(i, now))) return 'overdue';
  return null;
}

export function formatDays(days: number | null): string {
  if (days == null) return '';
  if (days === 0) return '0 дн.';
  return `${days} дн.`;
}

/** Board column that is not a Tracker status: tasks outside a final status. */
export const PENDING_COLUMN = '__pending';

/** True when Tracker classifies the issue status as type `done`. */
export function issueIsDone(
  issue: TrackerIssue,
  doneStatusKeys?: ReadonlySet<string>,
): boolean {
  if (issue.statusType) return issue.statusType === 'done';
  return doneStatusKeys?.has(issue.statusKey) ?? false;
}

/**
 * Status keys of columns tagged Финал on this board.
 * `null` when the board has no such column, so the caller keeps the Tracker done status.
 */
export function finalColumnKeys(
  columns: Array<Pick<BoardColumnConfig, 'boardLocalId' | 'duty' | 'statusKey' | 'sourceStatuses'>>,
  boardLocalId: number | null,
): ReadonlySet<string> | null {
  if (boardLocalId == null) return null;
  const mine = columns.filter((column) => column.boardLocalId === boardLocalId);
  if (!mine.some((column) => column.duty === 'final')) return null;
  const keys = new Set<string>();
  for (const column of mine) {
    if (column.duty !== 'final') continue;
    if (column.statusKey) keys.add(column.statusKey);
    for (const status of sourceStatusesOf(column)) keys.add(status.key);
  }
  return keys;
}

/** Финал columns when the board has that tag, otherwise the Tracker done status. */
export function issueIsBoardDone(
  issue: TrackerIssue,
  doneStatusKeys: ReadonlySet<string> | undefined,
  finalKeys: ReadonlySet<string> | null | undefined,
): boolean {
  if (finalKeys) return finalKeys.has(issue.statusKey);
  return issueIsDone(issue, doneStatusKeys);
}

/** Hover text for clock on a single issue. */
export function formatIssueClockTitle(
  issue: TrackerIssue,
  warn: TimeWarn,
  now = Date.now(),
): string {
  const last = issueLastActivityMs(issue);
  if (last != null) {
    const days = Math.max(0, Math.floor((now - last) / DAY_MS));
    const date = new Date(last).toLocaleDateString('ru-RU');
    return `Последняя активность ${date} (${days} дн.)`;
  }
  return warn === 'stale' ? 'Нет активности более недели' : 'Просрочена';
}

export function formatIssueDeadlineTitle(issue: TrackerIssue, tone: DeadlineTone, now = Date.now()): string {
  const days = deadlineDaysLeft(issue, now);
  const date = issue.deadline ? issue.deadline.slice(0, 10).split('-').reverse().join('.') : '';
  if (tone === 'overdue') return date ? `Срок прошёл ${date}` : 'Срок прошёл';
  if (days === 0) return date ? `Срок сегодня, ${date}` : 'Срок сегодня';
  if (tone === 'soon') return date ? `Срок ${date}, через ${days} дн.` : 'Срок близко';
  return date ? `Срок ${date}` : 'Есть дедлайн';
}

export function deadlineToneTitle(tone: DeadlineTone): string {
  if (tone === 'overdue') return 'Есть задачи с прошедшим сроком';
  if (tone === 'soon') return 'Есть задачи со сроком в ближайшие 5 дней';
  return 'Есть задачи с дедлайном';
}
