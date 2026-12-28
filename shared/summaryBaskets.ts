import { columnForStatus } from './boardColumns';
import { issueDeadlineTone, issueIsBoardDone } from './columnMeta';
import { isAboveNormalPriority } from './priority';
import {
  defaultSummaryPeriod,
  type SummaryPeriod,
  type SummaryRow,
} from './summary';
import type { BoardColumnConfig, Developer, TrackerIssue } from './types';

export type SummaryTier = 'top' | 'mid' | 'low' | 'done';

export const SUMMARY_TIER_ORDER: Record<SummaryTier, number> = {
  top: 0,
  mid: 1,
  low: 2,
  done: 3,
};

export const SUMMARY_TIER_LABEL: Record<SummaryTier, string> = {
  top: 'TOP',
  mid: 'MID',
  low: 'LOW',
  done: 'DONE',
};

const GOLD_MS = 12 * 60 * 60 * 1000;

export function isDailySummaryPeriod(period: SummaryPeriod, today = new Date()): boolean {
  const daily = defaultSummaryPeriod(today);
  if (period.kind !== 'custom' || daily.kind !== 'custom') return false;
  return period.from === daily.from && period.to === daily.to;
}

export function dailyGoldFresh(
  formedAt: string | null | undefined,
  period: SummaryPeriod,
  now = Date.now(),
): boolean {
  if (!formedAt || !isDailySummaryPeriod(period, new Date(now))) return false;
  const at = Date.parse(formedAt);
  return Number.isFinite(at) && now - at >= 0 && now - at < GOLD_MS;
}

export function goldRemainMs(formedAt: string | null | undefined, now = Date.now()): number {
  if (!formedAt) return 0;
  const at = Date.parse(formedAt);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, GOLD_MS - (now - at));
}

function nameHit(person: Developer, value: string | null | undefined): boolean {
  const name = (value || '').trim().toLowerCase();
  if (!name || name === '—') return false;
  return [person.displayName, person.login].some((item) => item.trim().toLowerCase() === name);
}

function nameIn(person: Developer, list: string[] | undefined, current: string): boolean {
  if (nameHit(person, current)) return true;
  return (list || []).some((item) => nameHit(person, item));
}

export function issueHoldsRole(person: Developer, issue: TrackerIssue): boolean {
  return (
    nameHit(person, issue.assigneeDisplay) ||
    nameHit(person, issue.reviewerDisplay) ||
    nameHit(person, issue.qaDisplay)
  );
}

function teamHoldsRole(people: Developer[], issue: TrackerIssue): boolean {
  return people.some((person) => issueHoldsRole(person, issue));
}

export function issueIsOpen(
  issue: TrackerIssue,
  doneStatusKeys: ReadonlySet<string> | undefined,
  finalKeys: ReadonlySet<string> | null | undefined,
): boolean {
  return !issueIsBoardDone(issue, doneStatusKeys, finalKeys);
}

function issueUrgent(issue: TrackerIssue): boolean {
  if (isAboveNormalPriority(issue)) return true;
  const tone = issueDeadlineTone(issue);
  return tone === 'overdue' || tone === 'soon';
}

function issueColumn(
  issue: TrackerIssue,
  columns: BoardColumnConfig[],
): BoardColumnConfig | undefined {
  return columnForStatus(columns, issue.statusKey);
}

function dutyMatch(
  issue: TrackerIssue,
  person: Developer | null,
  columns: BoardColumnConfig[],
): boolean {
  const column = issueColumn(issue, columns);
  if (!column) return false;
  if (column.duty === 'testing') return !person || nameHit(person, issue.qaDisplay);
  if (column.duty === 'review') return !person || nameHit(person, issue.reviewerDisplay);
  if (column.duty === 'development') return !person || nameHit(person, issue.assigneeDisplay);
  return false;
}

export function summaryTier(
  issue: TrackerIssue,
  person: Developer | null,
  columns: BoardColumnConfig[],
  doneStatusKeys: ReadonlySet<string> | undefined,
  finalKeys: ReadonlySet<string> | null | undefined,
): SummaryTier {
  if (!issueIsOpen(issue, doneStatusKeys, finalKeys)) return 'done';
  if (issueUrgent(issue)) return 'top';
  if (dutyMatch(issue, person, columns)) return 'mid';
  return 'low';
}

export function isGoalIssue(
  issue: TrackerIssue,
  person: Developer | null,
  people: Developer[],
  columns: BoardColumnConfig[],
  doneStatusKeys: ReadonlySet<string> | undefined,
  finalKeys: ReadonlySet<string> | null | undefined,
): boolean {
  if (!issueIsOpen(issue, doneStatusKeys, finalKeys)) return false;
  if (person) return issueHoldsRole(person, issue);
  return dutyMatch(issue, null, columns) || teamHoldsRole(people, issue);
}

function personActed(row: SummaryRow, person: Developer): boolean {
  if ((row.changedByIds || []).includes(person.id)) return true;
  if ((row.commentsById?.[String(person.id)] || 0) > 0) return true;
  if ((row.workIds || []).includes(person.id)) return true;
  if ((row.indirectIds || []).includes(person.id)) return true;
  return false;
}

function teamActed(row: SummaryRow, people: Developer[]): boolean {
  return people.some((person) => personActed(row, person));
}

function heldRoleInPeriod(row: SummaryRow, person: Developer): boolean {
  return (
    nameIn(person, row.assignees, row.assignee) ||
    nameIn(person, row.reviewers, row.reviewer) ||
    nameIn(person, row.qas, row.qa)
  );
}

export function isActivityIssue(
  row: SummaryRow | undefined,
  issue: TrackerIssue,
  person: Developer | null,
  people: Developer[],
): boolean {
  if (!row) return false;
  if (!person) return teamActed(row, people);
  return personActed(row, person) && issueHoldsRole(person, issue);
}

export function isIndirectIssue(
  row: SummaryRow | undefined,
  issue: TrackerIssue,
  person: Developer | null,
): boolean {
  if (!row || !person) return false;
  const holds = issueHoldsRole(person, issue);
  if (personActed(row, person) && !holds) return true;
  return heldRoleInPeriod(row, person) && !holds;
}

export function isGoldIssue(
  row: SummaryRow | undefined,
  person: Developer | null,
  people: Developer[],
): boolean {
  if (!row) return false;
  if (!person) return teamActed(row, people);
  return personActed(row, person);
}
