import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent } from 'react';
import { createPortal } from 'react-dom';
import type { BoardMatrix, SavedBoard, TrackerIssue } from '@shared/types';
import {
  deadlineDaysLeft,
  formatDays,
  isIssueStale,
  issueDeadlineTone,
  issueIsDone,
  issueLastActivityMs,
  type DeadlineTone,
} from '@shared/columnMeta';
import { NORMAL_PRIORITY_ORDER, priorityOrderOf } from '@shared/priority';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CrosshairIcon,
  LockIcon,
  MoreVerticalIcon,
  PlusIcon,
  TrashIcon,
  UnlockIcon,
  XIcon,
} from './Icons';
import { EllipsisTitle, InstantTip } from './InstantTip';
import { epicOptions, type EpicRef } from './EpicFilter';
import ColorField from './ColorField';
import { darkenHex, hexTint } from '@shared/types';

export type WidgetKind = 'deadline' | 'priority' | 'stale' | 'roles' | 'custom';
type SortKey = 'epic' | 'priority' | 'deadline' | 'status';
type SortDir = 'asc' | 'desc';
type SortSpec = { key: SortKey; dir: SortDir };
type PriorityStep = 'blocker' | 'critical' | 'normal' | 'minor' | 'any';
type DeadlineStep = 'overdue' | 'soon' | 'later' | 'any';

type WidgetIssue = TrackerIssue & { statusColor?: string; statusTitle?: string };

export type WidgetPrefs = {
  epics: string[];
  priorityStep: PriorityStep;
  deadlineStep: DeadlineStep;
  statusTypes: string[];
  sorts: SortSpec[];
  limit: number;
  color: string;
  title: string;
};

export type WidgetItem = {
  id: string;
  kind: WidgetKind;
  hidden: boolean;
  prefs: WidgetPrefs;
};

type StoredWidgets = {
  items: WidgetItem[];
  wide: boolean;
  wideId: string | null;
};

type WidgetDrag = {
  id: string;
  index: number;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  phase: 'x' | 'y' | null;
  phaseX: number;
  phaseY: number;
  frozenX: number;
  frozenY: number;
  rows: number;
  cols: number;
  originRow: number;
  originCol: number;
  originLeft: number;
  originTop: number;
  cardW: number;
  cardH: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  moved: boolean;
};

const STORE_KEY = 'broteam.widgets';
const HEIGHT_KEY = 'broteam.widgetHeight';
const ORDER_KEY = 'broteam.widgetOrder';
const HIDDEN_KEY = 'broteam.widgetHidden';
const PREFS_KEY = 'broteam.widgetPrefs';
const DEFAULT_KINDS: WidgetKind[] = ['deadline', 'priority', 'stale', 'roles'];
const TITLES: Record<WidgetKind, string> = {
  deadline: 'Срок',
  priority: 'Приоритет',
  stale: 'Без движения',
  roles: 'Без ролей',
  custom: 'Отбор',
};
const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'deadline', label: 'Срок' },
  { key: 'priority', label: 'Приоритет' },
  { key: 'epic', label: 'Эпик' },
  { key: 'status', label: 'Тип статуса' },
];
const PRIORITY_STEPS: Array<{ key: PriorityStep; label: string; color: string }> = [
  { key: 'blocker', label: 'Блокер', color: '#dc2626' },
  { key: 'critical', label: 'Критичный', color: '#ea580c' },
  { key: 'normal', label: 'Средний', color: '#ca8a04' },
  { key: 'minor', label: 'Низкий', color: '#2563eb' },
  { key: 'any', label: 'Не важно', color: '#64748b' },
];
const DEADLINE_STEPS: Array<{ key: DeadlineStep; label: string; color: string }> = [
  { key: 'overdue', label: 'Прошёл', color: '#dc2626' },
  { key: 'soon', label: 'Ближайшие 5 дн', color: '#d97706' },
  { key: 'later', label: 'Больше 5 дн', color: '#2563eb' },
  { key: 'any', label: 'Не важно', color: '#64748b' },
];
const PRIORITY_RANK: Record<Exclude<PriorityStep, 'any'>, number> = {
  blocker: 0,
  critical: 1,
  normal: 2,
  minor: 3,
};
const DEADLINE_RANK: Record<DeadlineTone, number> = { overdue: 0, soon: 1, later: 2 };
const OPEN_STATUSES = ['new', 'inProgress', 'paused'];
const STATUS_TYPES: Array<{ key: string; label: string }> = [
  { key: 'new', label: 'Новый' },
  { key: 'inProgress', label: 'В работе' },
  { key: 'paused', label: 'Пауза' },
  { key: 'done', label: 'Закрыт' },
  { key: 'cancelled', label: 'Отменён' },
];
const STATUS_RANK: Record<string, number> = {
  new: 0,
  inProgress: 1,
  paused: 2,
  done: 3,
  cancelled: 4,
};
const DEFAULT_COLORS: Record<WidgetKind, string> = {
  deadline: '#dc2626',
  priority: '#ea580c',
  stale: '#1d4ed8',
  roles: '#7c3aed',
  custom: '#0891b2',
};
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const TITLE_MIN = 5;
const TITLE_MAX = 30;
const EPIC_PAGE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const MISSING_MARKS: Array<{
  letter: string;
  tip: string;
  missing: (issue: TrackerIssue) => boolean;
}> = [
  { letter: 'D', tip: 'Нет разработчика', missing: (issue) => !issue.assigneeDisplay?.trim() },
  { letter: 'R', tip: 'Нет ревьюера', missing: (issue) => !issue.reviewerDisplay?.trim() },
  { letter: 'T', tip: 'Нет тестировщика', missing: (issue) => !issue.qaDisplay?.trim() },
];

export const WIDGET_PANEL_MIN_PX = 280;
export const WIDGET_PANEL_DEFAULT_PX = 288;
export const WIDGET_CARD_MIN_W = 176;
export const WIDGET_CARD_MIN_H = 168;
const LIMIT_STEPS = [5, 10, 20, 50] as const;
export const WIDGET_SPLIT_PX = 6;
const WIDGET_GAP = 8;
const RAIL_PX = 24;
const SLIDE_MS = 180;
const WIDE_HEADER_PX = 28;
const WIDGET_FILL_MAX_ROWS = 3;
const DRAG_START_PX = 6;

export function loadWidgetHeight(): number {
  try {
    const n = Number(localStorage.getItem(HEIGHT_KEY));
    if (Number.isFinite(n) && n >= WIDGET_PANEL_MIN_PX) return Math.round(n);
  } catch {
    /* ignore */
  }
  return WIDGET_PANEL_DEFAULT_PX;
}

export function saveWidgetHeight(height: number) {
  localStorage.setItem(HEIGHT_KEY, String(Math.round(height)));
}

function defaultSorts(): SortSpec[] {
  return [
    { key: 'deadline', dir: 'asc' },
    { key: 'priority', dir: 'asc' },
  ];
}

function defaultPrefs(kind: WidgetKind): WidgetPrefs {
  return {
    epics: [],
    priorityStep: kind === 'priority' ? 'critical' : 'any',
    deadlineStep: kind === 'deadline' ? 'later' : 'any',
    statusTypes: [...OPEN_STATUSES],
    sorts: defaultSorts(),
    limit: 10,
    color: DEFAULT_COLORS[kind],
    title: TITLES[kind],
  };
}

function widgetTitle(kind: WidgetKind, prefs: WidgetPrefs): string {
  const title = prefs.title.trim();
  if (title) return title;
  return kind === 'custom' ? 'Заголовок' : TITLES[kind];
}

function epicKeysOf(items: EpicRef[]): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const key = item.epicKey?.trim();
    if (key) keys.add(key);
  }
  return keys;
}

function epicsCurrentBoardFirst(items: EpicRef[], currentKeys: Set<string>) {
  const options = epicOptions(items);
  return [...options.filter((epic) => currentKeys.has(epic.key)), ...options.filter((epic) => !currentKeys.has(epic.key))];
}

function matrixEpicRefs(matrix: BoardMatrix): Array<{ epicKey?: string | null; epicDisplay?: string | null }> {
  const items: Array<{ epicKey?: string | null; epicDisplay?: string | null }> = [];
  const seen = new Set<string>();
  for (const row of matrix.developers) {
    for (const list of Object.values(row.issuesByColumn)) {
      for (const issue of list) {
        if (seen.has(issue.key)) continue;
        seen.add(issue.key);
        items.push(issue);
      }
    }
  }
  return items;
}

function widgetUrgency(issue: TrackerIssue): number {
  const prio = priorityOrderOf(issue) ?? 0;
  const days = deadlineDaysLeft(issue);
  const due = days == null ? 0 : Math.max(0, 21 - days);
  return prio + due;
}

function deadlineDate(issue: TrackerIssue): string | null {
  if (!issue.deadline) return null;
  return issue.deadline.slice(0, 10).split('-').reverse().join('.');
}

function deadlineTip(issue: TrackerIssue): string {
  const days = deadlineDaysLeft(issue);
  if (days == null) return '';
  if (days === 0) return 'Дедлайн сегодня';
  if (days < 0) return `Дедлайн прошёл ${Math.abs(days)} дн.`;
  return `Дедлайн через ${days} дн.`;
}

function idleDays(issue: TrackerIssue): number | null {
  const last = issueLastActivityMs(issue);
  if (last == null) return null;
  return Math.max(0, Math.floor((Date.now() - last) / DAY_MS));
}

function activityTip(issue: TrackerIssue): string {
  const last = issueLastActivityMs(issue);
  if (last == null) return '';
  return `Активность\n${new Date(last).toLocaleDateString('ru-RU')}`;
}

function missingRoles(issue: TrackerIssue): string[] {
  const missing: string[] = [];
  if (!issue.assigneeDisplay?.trim()) missing.push('исполнителя');
  if (!issue.reviewerDisplay?.trim()) missing.push('ревьюера');
  if (!issue.qaDisplay?.trim()) missing.push('тестировщика');
  return missing;
}

function MetaTip(props: { text: string; className?: string; children: ReactNode }) {
  return (
    <InstantTip text={props.text} className={`cursor-default ${props.className || ''}`.trim()}>
      {props.children}
    </InstantTip>
  );
}

const DEADLINE_CLASS: Record<DeadlineTone, string> = {
  overdue: 'text-red-600',
  soon: 'text-amber-500',
  later: 'text-sky-500',
};

function WidgetMeta(props: { issue: TrackerIssue; kind: WidgetKind }) {
  const date = deadlineDate(props.issue);
  const tone = issueDeadlineTone(props.issue);
  const priority = props.issue.priorityDisplay?.trim() || '';
  const idle = idleDays(props.issue);
  const marks = props.kind === 'roles' ? MISSING_MARKS.filter((mark) => mark.missing(props.issue)) : [];
  const parts: ReactNode[] = [];
  if (date && tone) {
    parts.push(
      <MetaTip key="deadline" text={deadlineTip(props.issue)} className={`shrink-0 font-semibold ${DEADLINE_CLASS[tone]}`}>
        {date}
      </MetaTip>,
    );
  }
  if (priority) {
    parts.push(
      <MetaTip key="priority" text="Приоритет" className="inline-block min-w-0 max-w-full truncate">
        {priority}
      </MetaTip>,
    );
  }
  if (idle != null) {
    parts.push(
      <MetaTip key="idle" text={activityTip(props.issue)} className="shrink-0">
        {formatDays(idle)}
      </MetaTip>,
    );
  }
  for (const mark of marks) {
    parts.push(
      <MetaTip key={mark.letter} text={mark.tip} className="shrink-0 font-medium">
        {mark.letter}
      </MetaTip>,
    );
  }
  if (!parts.length) return null;
  return (
    <div className="flex min-w-0 items-baseline overflow-hidden pl-2 text-[10px] text-slate-400">
      {parts.map((part, index) => (
        <span key={index} className="inline-flex min-w-0 items-baseline">
          {index > 0 ? <span className="shrink-0 px-0.5">·</span> : null}
          {part}
        </span>
      ))}
    </div>
  );
}

function isPriorityStep(value: unknown): value is PriorityStep {
  return PRIORITY_STEPS.some((step) => step.key === value);
}

function isDeadlineStep(value: unknown): value is DeadlineStep {
  return DEADLINE_STEPS.some((step) => step.key === value);
}

function isSortKey(value: unknown): value is SortKey {
  return SORTS.some((sort) => sort.key === value);
}

function snapLimit(value: number): number {
  const rounded = Math.round(value);
  return LIMIT_STEPS.reduce((best, step) => (Math.abs(step - rounded) < Math.abs(best - rounded) ? step : best), 10);
}

function parseSorts(raw: unknown): SortSpec[] {
  if (!Array.isArray(raw)) return defaultSorts();
  const next: SortSpec[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && isSortKey(item) && !next.some((sort) => sort.key === item)) {
      next.push({ key: item, dir: item === 'priority' ? 'desc' : 'asc' });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const key = (item as { key?: unknown }).key;
    const dir = (item as { dir?: unknown }).dir;
    if (!isSortKey(key) || next.some((sort) => sort.key === key)) continue;
    next.push({ key, dir: dir === 'desc' ? 'desc' : 'asc' });
  }
  return next.length ? next : defaultSorts();
}

function parsePrefs(kind: WidgetKind, raw: Partial<WidgetPrefs> | undefined): WidgetPrefs {
  const fallback = defaultPrefs(kind);
  if (!raw) return fallback;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, TITLE_MAX) : '';
  return {
    epics: Array.isArray(raw.epics) ? raw.epics.filter((value) => typeof value === 'string') : [],
    priorityStep: isPriorityStep(raw.priorityStep) ? raw.priorityStep : fallback.priorityStep,
    deadlineStep: isDeadlineStep(raw.deadlineStep) ? raw.deadlineStep : fallback.deadlineStep,
    statusTypes: Array.isArray(raw.statusTypes)
      ? raw.statusTypes.filter((value) => typeof value === 'string')
      : [...OPEN_STATUSES],
    sorts: parseSorts(raw.sorts),
    limit: typeof raw.limit === 'number' && raw.limit >= 1 ? snapLimit(raw.limit) : 10,
    color: typeof raw.color === 'string' && COLOR_RE.test(raw.color) ? raw.color : DEFAULT_COLORS[kind],
    title: title.length >= TITLE_MIN ? title : title === '' && kind === 'custom' ? '' : fallback.title,
  };
}

function oldDeadlineStep(deadlines: unknown, kind: WidgetKind): DeadlineStep {
  if (!Array.isArray(deadlines) || !deadlines.length) return kind === 'deadline' ? 'later' : 'any';
  if (deadlines.includes('later')) return 'later';
  if (deadlines.includes('soon')) return 'soon';
  if (deadlines.includes('overdue')) return 'overdue';
  return kind === 'deadline' ? 'later' : 'any';
}

function oldPriorityStep(priorities: unknown, kind: WidgetKind): PriorityStep {
  if (!Array.isArray(priorities) || !priorities.length) return kind === 'priority' ? 'critical' : 'any';
  const keys = priorities.filter((value): value is string => typeof value === 'string');
  if (keys.includes('minor') || keys.includes('trivial') || keys.includes('minimal')) return 'minor';
  if (keys.includes('normal')) return 'normal';
  if (keys.includes('critical') || keys.includes('important')) return 'critical';
  if (keys.includes('blocker')) return 'blocker';
  return kind === 'priority' ? 'critical' : 'any';
}

function migrateLegacy(): StoredWidgets | null {
  try {
    const orderRaw = localStorage.getItem(ORDER_KEY);
    const prefsRaw = localStorage.getItem(PREFS_KEY);
    const hiddenRaw = localStorage.getItem(HIDDEN_KEY);
    if (orderRaw == null && prefsRaw == null && hiddenRaw == null) return null;
    const oldOrder = JSON.parse(orderRaw || '[]') as unknown;
    const oldPrefs = JSON.parse(prefsRaw || '{}') as Record<string, Record<string, unknown>>;
    const kinds = Array.isArray(oldOrder)
      ? oldOrder.filter((item): item is string => typeof item === 'string')
      : [];
    const items: WidgetItem[] = [];
    const seen = new Set<string>();
    const pushKind = (kind: WidgetKind, hidden = false) => {
      if (seen.has(kind) && kind !== 'custom') return;
      seen.add(kind);
      const raw = oldPrefs[kind === 'custom' ? 'scope' : kind] || {};
      const prefs = parsePrefs(kind, {
        epics: Array.isArray(raw.epics) ? (raw.epics as string[]) : [],
        priorityStep: oldPriorityStep(raw.priorities, kind),
        deadlineStep: oldDeadlineStep(raw.deadlines, kind),
        statusTypes: Array.isArray(raw.statusTypes) && raw.statusTypes.length ? (raw.statusTypes as string[]) : OPEN_STATUSES,
        sorts: parseSorts(raw.sorts),
        limit: typeof raw.limit === 'number' ? raw.limit : 10,
        color: typeof raw.color === 'string' ? raw.color : DEFAULT_COLORS[kind],
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : TITLES[kind],
      });
      items.push({
        id: kind === 'custom' ? 'custom-migrated' : kind,
        kind,
        hidden,
        prefs,
      });
    };
    for (const kind of kinds) {
      if (kind === 'scope') {
        const raw = oldPrefs.scope || {};
        const customized =
          hiddenRaw !== '1' &&
          ((typeof raw.title === 'string' && raw.title.trim()) ||
            (typeof raw.color === 'string' && raw.color !== DEFAULT_COLORS.custom) ||
            (Array.isArray(raw.epics) && raw.epics.length) ||
            (Array.isArray(raw.priorities) && raw.priorities.length) ||
            (Array.isArray(raw.deadlines) && raw.deadlines.length) ||
            (Array.isArray(raw.statusTypes) && raw.statusTypes.length));
        if (customized) pushKind('custom', false);
        continue;
      }
      if (kind === 'deadline' || kind === 'priority' || kind === 'stale' || kind === 'roles') pushKind(kind);
    }
    for (const kind of DEFAULT_KINDS) pushKind(kind);
    return { items, wide: false, wideId: items[0]?.id ?? null };
  } catch {
    return null;
  }
}

function defaultStore(): StoredWidgets {
  const items = DEFAULT_KINDS.map((kind) => ({
    id: kind,
    kind,
    hidden: false,
    prefs: defaultPrefs(kind),
  }));
  return { items, wide: false, wideId: items[0]?.id ?? null };
}

function parseStore(raw: unknown): StoredWidgets | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<StoredWidgets>;
  if (!Array.isArray(data.items) || !data.items.length) return null;
  const items: WidgetItem[] = [];
  for (const item of data.items) {
    if (!item || typeof item !== 'object') continue;
    const kind = item.kind;
    if (kind !== 'deadline' && kind !== 'priority' && kind !== 'stale' && kind !== 'roles' && kind !== 'custom') continue;
    const id = typeof item.id === 'string' && item.id ? item.id : kind;
    items.push({
      id,
      kind,
      hidden: Boolean(item.hidden),
      prefs: parsePrefs(kind, item.prefs),
    });
  }
  if (!items.length) return null;
  for (const kind of DEFAULT_KINDS) {
    if (!items.some((item) => item.kind === kind)) {
      items.push({ id: kind, kind, hidden: false, prefs: defaultPrefs(kind) });
    }
  }
  const wideId = typeof data.wideId === 'string' && items.some((item) => item.id === data.wideId) ? data.wideId : items[0].id;
  return { items, wide: Boolean(data.wide), wideId };
}

function loadStore(): StoredWidgets {
  try {
    const parsed = parseStore(JSON.parse(localStorage.getItem(STORE_KEY) || 'null'));
    if (parsed) return parsed;
  } catch {
    /* ignore */
  }
  const migrated = migrateLegacy();
  const store = migrated || defaultStore();
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
  return store;
}

function saveStore(store: StoredWidgets) {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

function closedIssue(issue: TrackerIssue): boolean {
  return issueIsDone(issue) || issue.statusType === 'cancelled';
}

function issuePriorityStep(issue: TrackerIssue): Exclude<PriorityStep, 'any'> | null {
  const order = priorityOrderOf(issue);
  if (order == null) return null;
  if (order >= 50) return 'blocker';
  if (order > NORMAL_PRIORITY_ORDER) return 'critical';
  if (order >= NORMAL_PRIORITY_ORDER) return 'normal';
  return 'minor';
}

function matchesKind(issue: TrackerIssue, kind: WidgetKind): boolean {
  if (kind === 'stale') return isIssueStale(issue);
  if (kind === 'roles') return missingRoles(issue).length > 0;
  return true;
}

function compareIssues(a: TrackerIssue, b: TrackerIssue, sorts: SortSpec[]): number {
  for (const sort of sorts) {
    let cmp = 0;
    if (sort.key === 'priority') cmp = (priorityOrderOf(a) ?? 0) - (priorityOrderOf(b) ?? 0);
    if (sort.key === 'deadline') {
      const left = deadlineDaysLeft(a);
      const right = deadlineDaysLeft(b);
      if (left == null && right == null) cmp = 0;
      else if (left == null) cmp = 1;
      else if (right == null) cmp = -1;
      else cmp = left - right;
    }
    if (sort.key === 'epic') cmp = (a.epicDisplay || a.epicKey || '').localeCompare(b.epicDisplay || b.epicKey || '', 'ru');
    if (sort.key === 'status') cmp = (STATUS_RANK[a.statusType || ''] ?? 9) - (STATUS_RANK[b.statusType || ''] ?? 9);
    if (sort.dir === 'desc') cmp = -cmp;
    if (cmp) return cmp;
  }
  return widgetUrgency(b) - widgetUrgency(a) || a.key.localeCompare(b.key, 'en');
}

export function collectWidgetIssues(
  issues: TrackerIssue[],
  kind: WidgetKind,
  columnOf: (issue: TrackerIssue) => { color: string; title: string },
  prefs: WidgetPrefs,
): WidgetIssue[] {
  const statusTypes = prefs.statusTypes.length ? prefs.statusTypes : OPEN_STATUSES;
  const allowClosed = statusTypes.includes('done') || statusTypes.includes('cancelled');
  const priorityLimit = prefs.priorityStep === 'any' ? 99 : PRIORITY_RANK[prefs.priorityStep];
  const deadlineLimit = prefs.deadlineStep === 'any' ? 99 : DEADLINE_RANK[prefs.deadlineStep];
  const matched = issues.filter((issue) => {
    if (!allowClosed && closedIssue(issue)) return false;
    if (!matchesKind(issue, kind)) return false;
    if (prefs.epics.length && !prefs.epics.includes(issue.epicKey || '')) return false;
    if (prefs.priorityStep !== 'any') {
      const step = issuePriorityStep(issue);
      if (step == null || PRIORITY_RANK[step] > priorityLimit) return false;
    }
    if (prefs.deadlineStep !== 'any') {
      const tone = issueDeadlineTone(issue);
      if (!tone || DEADLINE_RANK[tone] > deadlineLimit) return false;
    }
    if (!statusTypes.includes(issue.statusType || '')) return false;
    return true;
  });
  return matched
    .slice()
    .sort((a, b) => compareIssues(a, b, prefs.sorts))
    .map((issue) => {
      const column = columnOf(issue);
      return { ...issue, statusColor: column.color, statusTitle: column.title };
    });
}

function toggleValue<T extends string>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function moveSort(sorts: SortSpec[], from: SortKey | null, over: SortKey | null): SortSpec[] {
  if (!from || !over || from === over) return sorts;
  const next = sorts.slice();
  const fromIndex = next.findIndex((item) => item.key === from);
  const toIndex = next.findIndex((item) => item.key === over);
  if (fromIndex < 0 || toIndex < 0) return sorts;
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function fitCount(space: number, min: number, gap: number): number {
  if (space <= 0) return 1;
  return Math.max(1, Math.floor((space + gap) / (min + gap)));
}

function clampOffset(offset: number, total: number, fit: number): number {
  const max = Math.max(0, total - fit);
  return Math.max(0, Math.min(max, offset));
}

function centerOffset(index: number, total: number, fit: number): number {
  if (total <= fit) return 0;
  return clampOffset(index - Math.floor((fit - 1) / 2), total, fit);
}

function revealOffset(index: number, current: number, total: number, fit: number): number {
  if (total <= fit) return 0;
  if (index < current) return index;
  if (index >= current + fit) return clampOffset(index - fit + 1, total, fit);
  return clampOffset(current, total, fit);
}

function rowWindow(width: number, offset: number, total: number) {
  let fit = fitCount(width, WIDGET_CARD_MIN_W, WIDGET_GAP);
  if (total <= fit) return { fit: total, left: false, right: false, inner: width, card: width > 0 ? (width - WIDGET_GAP * Math.max(0, total - 1)) / Math.max(1, total) : WIDGET_CARD_MIN_W };
  let left = offset > 0;
  let right = true;
  let inner = width;
  for (let i = 0; i < 3; i += 1) {
    inner = width - (left ? RAIL_PX + WIDGET_GAP : 0) - (right ? RAIL_PX + WIDGET_GAP : 0);
    fit = Math.max(1, Math.min(total, fitCount(inner, WIDGET_CARD_MIN_W, WIDGET_GAP)));
    const off = clampOffset(offset, total, fit);
    left = off > 0;
    right = off + fit < total;
  }
  inner = width - (left ? RAIL_PX + WIDGET_GAP : 0) - (right ? RAIL_PX + WIDGET_GAP : 0);
  const card = Math.max(WIDGET_CARD_MIN_W, (inner - WIDGET_GAP * Math.max(0, fit - 1)) / Math.max(1, fit));
  return { fit, left, right, inner, card };
}

function fillBand(width: number, height: number, offset: number, total: number) {
  const maxRows = Math.max(1, Math.min(WIDGET_FILL_MAX_ROWS, fitCount(height, WIDGET_CARD_MIN_H, WIDGET_GAP)));
  const choose = (space: number) => {
    const maxCols = fitCount(space, WIDGET_CARD_MIN_W, WIDGET_GAP);
    let rows = 1;
    for (let row = 1; row <= maxRows; row += 1) {
      rows = row;
      if (Math.ceil(Math.max(total, 1) / row) <= maxCols) break;
    }
    const colsNeeded = Math.max(1, Math.ceil(Math.max(total, 1) / rows));
    const cols = Math.max(1, Math.min(maxCols, colsNeeded));
    return { rows, cols, colsNeeded };
  };
  let picked = choose(width);
  let left = offset > 0;
  let right = offset + picked.cols < picked.colsNeeded;
  let inner = width;
  for (let i = 0; i < 3; i += 1) {
    inner = width - (left ? RAIL_PX + WIDGET_GAP : 0) - (right ? RAIL_PX + WIDGET_GAP : 0);
    picked = choose(inner);
    const off = clampOffset(offset, picked.colsNeeded, picked.cols);
    left = off > 0;
    right = off + picked.cols < picked.colsNeeded;
  }
  inner = Math.max(0, width - (left ? RAIL_PX + WIDGET_GAP : 0) - (right ? RAIL_PX + WIDGET_GAP : 0));
  picked = choose(inner);
  const card =
    inner > 0
      ? Math.max(WIDGET_CARD_MIN_W, (inner - WIDGET_GAP * Math.max(0, picked.cols - 1)) / Math.max(1, picked.cols))
      : WIDGET_CARD_MIN_W;
  return { ...picked, left, right, inner, card };
}

function bandHidden(fromCol: number, toCol: number, rows: number, colsNeeded: number, total: number) {
  let count = 0;
  for (let col = fromCol; col < toCol; col += 1) {
    for (let row = 0; row < rows; row += 1) {
      if (row * colsNeeded + col < total) count += 1;
    }
  }
  return count;
}

function shiftHex(hex: string, toward: string, amount: number) {
  const parse = (value: string) => {
    const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (!match) return null;
    const n = parseInt(match[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const from = parse(hex);
  const to = parse(toward);
  if (!from || !to) return hex;
  return `#${from
    .map((channel, index) => Math.round(channel + (to[index] - channel) * amount).toString(16).padStart(2, '0'))
    .join('')}`;
}

function headerWindow(height: number, offset: number, total: number) {
  let fit = fitCount(height, WIDE_HEADER_PX, 4);
  if (total <= fit) return { fit: total, up: false, down: false };
  let up = offset > 0;
  let down = true;
  for (let i = 0; i < 3; i += 1) {
    const inner = height - (up ? RAIL_PX + 4 : 0) - (down ? RAIL_PX + 4 : 0);
    fit = Math.max(1, Math.min(total, fitCount(inner, WIDE_HEADER_PX, 4)));
    const off = clampOffset(offset, total, fit);
    up = off > 0;
    down = off + fit < total;
  }
  return { fit, up, down };
}

function epicBadgeText(key: string, display: string): string {
  const short = display.trim().slice(0, 10);
  return short ? `${key} ${short}` : key;
}

function StepSlider<T extends string>(props: {
  label: string;
  steps: Array<{ key: T; label: string; color: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const count = props.steps.length;
  const index = Math.max(0, props.steps.findIndex((step) => step.key === props.value));
  const trackRef = useRef<HTMLDivElement>(null);
  const pick = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = Math.round(((clientX - rect.left) / rect.width) * (count - 1));
    const clamped = Math.max(0, Math.min(count - 1, next));
    props.onChange(props.steps[clamped]?.key ?? props.steps[0].key);
  };
  const selected = props.steps[index] || props.steps[0];
  const fill = selected?.color || '#64748b';
  const start = props.steps[0]?.color || fill;
  const markShift = (item: number) => (item === 0 ? '0' : item === count - 1 ? '-100%' : '-50%');
  return (
    <div className="rounded border border-slate-200 bg-white px-1.5 py-1">
      <div className="flex items-baseline gap-1 text-[11px] leading-none">
        <span className="text-slate-500">{props.label}:</span>
        <span className="font-semibold" style={{ color: fill }}>
          {selected?.label}
        </span>
      </div>
      <div
        ref={trackRef}
        className="relative mt-0.5 cursor-pointer select-none"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          pick(event.clientX);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          pick(event.clientX);
        }}
      >
        <div className="pointer-events-none absolute top-[5px] right-0 left-0 h-1 rounded bg-slate-200">
          <div
            className="h-full rounded"
            style={{
              width: `${count <= 1 ? 0 : (index / (count - 1)) * 100}%`,
              background: `linear-gradient(to right, ${start}, ${fill})`,
            }}
          />
        </div>
        <div className="relative h-3">
          {props.steps.map((step, item) => (
            <div
              key={step.key}
              className="absolute top-0 flex h-3 items-center"
              style={{ left: `${count <= 1 ? 0 : (item / (count - 1)) * 100}%`, transform: `translateX(${markShift(item)})` }}
            >
              {item === index ? (
                <span className="h-3 w-3 rounded-full border border-white" style={{ backgroundColor: fill }} />
              ) : (
                <span className="h-2 w-px bg-slate-300" />
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-px flex justify-between text-[9px] leading-none text-slate-400">
        <span>{props.steps[0]?.label}</span>
        <span>{props.steps[count - 1]?.label}</span>
      </div>
    </div>
  );
}

function DropMenu(props: {
  open: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  onScrollEnd?: () => void;
  stamp?: number;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    if (!props.open || !props.anchor) {
      setPlace(null);
      return;
    }
    const placeMenu = () => {
      const box = props.anchor!.getBoundingClientRect();
      const width = Math.max(box.width, 220);
      const gap = 4;
      const spaceBelow = window.innerHeight - box.bottom - 8;
      const spaceAbove = box.top - 8;
      const wanted = Math.min(menuRef.current?.scrollHeight || 240, 480);
      const openUp = spaceBelow < Math.min(wanted, 160) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(96, (openUp ? spaceAbove : spaceBelow) - gap);
      const height = Math.min(wanted, maxHeight);
      let left = box.left;
      let top = openUp ? box.top - gap - height : box.bottom + gap;
      if (left + width > window.innerWidth - 8) left = window.innerWidth - 8 - width;
      if (left < 8) left = 8;
      if (top < 8) top = 8;
      setPlace({ left, top, width, maxHeight });
    };
    placeMenu();
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [props.open, props.anchor, props.stamp]);
  useEffect(() => {
    if (!props.open) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || props.anchor?.contains(target)) return;
      props.onClose();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [props.open, props.anchor, props.onClose]);
  if (!props.open) return null;
  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[10040] overflow-y-auto rounded border border-slate-300 bg-white py-1 shadow-lg"
      style={{
        left: place?.left ?? -9999,
        top: place?.top ?? 0,
        width: place?.width ?? 220,
        maxHeight: place?.maxHeight ?? 240,
        visibility: place ? 'visible' : 'hidden',
      }}
      onScroll={(event) => {
        const node = event.currentTarget;
        if (node.scrollHeight - node.scrollTop - node.clientHeight < 16) props.onScrollEnd?.();
      }}
    >
      {props.children}
    </div>,
    document.body,
  );
}

function SlideRail(props: {
  axis: 'x' | 'y';
  dir: 'prev' | 'next';
  count: number;
  disabled?: boolean;
  onClick: () => void;
}) {
  const vertical = props.axis === 'x';
  const Icon =
    props.dir === 'prev' ? (vertical ? ChevronLeftIcon : ChevronUpIcon) : vertical ? ChevronRightIcon : ChevronDownIcon;
  return (
    <button
      type="button"
      disabled={props.disabled || props.count <= 0}
      className={`relative flex shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-white ${
        vertical ? 'h-full w-6' : 'h-6 w-full'
      }`}
      onClick={props.onClick}
    >
      <Icon className="h-3.5 w-3.5" />
      {props.count > 0 ? (
        <span
          className={`absolute tabular-nums text-[10px] leading-none text-slate-500 ${
            vertical ? 'bottom-1 left-0 right-0 text-center' : 'left-1 top-1/2 -translate-y-1/2'
          }`}
        >
          {props.count}
        </span>
      ) : null}
    </button>
  );
}

export function ActionMenu(props: {
  open: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!props.open || !props.anchor) {
      setPlace(null);
      return;
    }
    const placeMenu = () => {
      const box = props.anchor!.getBoundingClientRect();
      const width = 168;
      const height = menuRef.current?.offsetHeight || 72;
      let left = box.right - width;
      let top = box.bottom + 4;
      if (left < 8) left = 8;
      if (left + width > window.innerWidth - 8) left = window.innerWidth - 8 - width;
      if (top + height > window.innerHeight - 8) top = Math.max(8, box.top - 4 - height);
      setPlace({ left, top });
    };
    placeMenu();
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [props.open, props.anchor]);
  useEffect(() => {
    if (!props.open) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || props.anchor?.contains(target)) return;
      props.onClose();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [props.open, props.anchor, props.onClose]);
  if (!props.open) return null;
  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[10040] min-w-[10.5rem] rounded border border-slate-300 bg-white py-1 shadow-lg"
      style={{ left: place?.left ?? -9999, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
    >
      {props.children}
    </div>,
    document.body,
  );
}

export function MenuItem(props: { active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      className={`flex w-full items-center gap-1.5 px-2 py-1 text-left text-xs disabled:text-slate-300 ${
        props.active ? 'bg-slate-100 text-slate-900' : 'text-slate-700 hover:bg-slate-50'
      }`}
      onClick={props.onClick}
    >
      <span className="inline-flex h-3.5 w-3.5 items-center justify-center">
        {props.active ? <CheckIcon className="h-3 w-3" /> : null}
      </span>
      {props.children}
    </button>
  );
}

export function BoardWidgets(props: {
  issues: TrackerIssue[];
  boards?: SavedBoard[];
  activeBoardId?: number | null;
  fill?: boolean;
  height?: number;
  columnOf: (issue: TrackerIssue) => { color: string; title: string };
  onPick: (issue: TrackerIssue) => void;
}) {
  const [store, setStore] = useState<StoredWidgets>(loadStore);
  const [unlocked, setUnlocked] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const stripInnerRef = useRef<HTMLDivElement>(null);
  const [stripBox, setStripBox] = useState({ w: 0, h: 0 });
  const [slideX, setSlideX] = useState(0);
  const [slideY, setSlideY] = useState(0);
  const [focus, setFocus] = useState<{ id: string; center: boolean } | null>(null);
  const [drag, setDrag] = useState<WidgetDrag | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const dragRef = useRef<WidgetDrag | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const dragMovedRef = useRef(false);
  const [epicQuery, setEpicQuery] = useState('');
  const [epicOpen, setEpicOpen] = useState(false);
  const [epicShown, setEpicShown] = useState(EPIC_PAGE);
  const [sortOpen, setSortOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [hoverIssue, setHoverIssue] = useState<string | null>(null);
  const [linkHover, setLinkHover] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [draft, setDraft] = useState<WidgetPrefs>(() => defaultPrefs('custom'));
  const [boardEpics, setBoardEpics] = useState(() => epicsCurrentBoardFirst(props.issues, epicKeysOf(props.issues)));
  const epicInputRef = useRef<HTMLInputElement>(null);
  const sortInputRef = useRef<HTMLButtonElement>(null);
  const statusInputRef = useRef<HTMLButtonElement>(null);
  const [sortDrag, setSortDrag] = useState<SortKey | null>(null);
  const [sortOver, setSortOver] = useState<SortKey | null>(null);
  const [widgetPage, setWidgetPage] = useState<Record<string, number>>({});
  const items = store.items;
  const visible = items.filter((item) => unlocked || !item.hidden);
  const settingsItem = settingsId ? items.find((item) => item.id === settingsId) || null : null;
  const shown = settingsItem ? [settingsItem] : visible;
  const wide = store.wide && !settingsItem && !unlocked;
  const wideItem = visible.find((item) => item.id === store.wideId) || visible[0] || null;
  const epicNeedle = epicQuery.trim().toLowerCase();
  const filteredEpics = boardEpics.filter((epic) => {
    if (draft.epics.includes(epic.key)) return false;
    if (!epicNeedle) return true;
    return epic.key.toLowerCase().includes(epicNeedle) || epic.display.toLowerCase().includes(epicNeedle);
  });
  const shownEpics = filteredEpics.slice(0, epicShown);

  function commit(next: StoredWidgets) {
    setStore(next);
    saveStore(next);
  }

  function patchItems(update: (prev: WidgetItem[]) => WidgetItem[]) {
    commit({ ...store, items: update(store.items) });
  }

  function moveTo(id: string, toIndex: number) {
    patchItems((prev) => {
      const from = prev.findIndex((item) => item.id === id);
      if (from < 0) return prev;
      const next = prev.slice();
      const [item] = next.splice(from, 1);
      const clamped = Math.max(0, Math.min(next.length, toIndex > from ? toIndex - 1 : toIndex));
      next.splice(clamped, 0, item);
      return next;
    });
  }

  function dropPending(id: string | null) {
    if (!id) return;
    commit({
      ...store,
      items: store.items.filter((item) => item.id !== id),
      wideId: store.wideId === id ? store.items.find((item) => item.id !== id)?.id ?? null : store.wideId,
    });
    setPendingId((current) => (current === id ? null : current));
  }

  function openSettings(item: WidgetItem) {
    setEpicQuery('');
    setEpicOpen(false);
    setSortOpen(false);
    setStatusOpen(false);
    setTitleError('');
    setEpicShown(EPIC_PAGE);
    if (settingsId === item.id) {
      closeSettings();
      return;
    }
    if (pendingId && pendingId !== item.id) dropPending(pendingId);
    setDraft({
      ...item.prefs,
      title: pendingId === item.id ? item.prefs.title : widgetTitle(item.kind, item.prefs),
      statusTypes: item.prefs.statusTypes.length ? item.prefs.statusTypes : [...OPEN_STATUSES],
    });
    setSettingsId(item.id);
  }

  useEffect(() => {
    const currentItems: EpicRef[] = [...props.issues];
    if (!settingsId) {
      setBoardEpics(epicsCurrentBoardFirst(currentItems, epicKeysOf(currentItems)));
      return;
    }
    let cancelled = false;
    const boards = (props.boards || []).filter((board) => board.enabled && board.id > 0);
    setBoardEpics(epicsCurrentBoardFirst(currentItems, epicKeysOf(currentItems)));
    void (async () => {
      const next: EpicRef[] = [...props.issues];
      for (const board of boards) {
        const matrix = await window.api.getLastBoard(board.id);
        if (cancelled) return;
        if (!matrix) continue;
        const refs = matrixEpicRefs(matrix);
        next.push(...refs);
        if (props.activeBoardId != null && board.id === props.activeBoardId) currentItems.push(...refs);
      }
      if (!cancelled) setBoardEpics(epicsCurrentBoardFirst(next, epicKeysOf(currentItems)));
    })();
    return () => {
      cancelled = true;
    };
  }, [settingsId, props.issues, props.boards, props.activeBoardId]);

  function applySettings() {
    if (!settingsItem) return;
    const title = draft.title.trim();
    if (title.length < TITLE_MIN) {
      setTitleError('Заголовок от 5 символов');
      return;
    }
    const prefs: WidgetPrefs = {
      ...draft,
      title: title.slice(0, TITLE_MAX),
      limit: snapLimit(draft.limit || 10),
      sorts: draft.sorts.length ? draft.sorts : defaultSorts(),
      statusTypes: draft.statusTypes.length ? draft.statusTypes : [...OPEN_STATUSES],
    };
    patchItems((prev) => prev.map((item) => (item.id === settingsItem.id ? { ...item, prefs } : item)));
    setWidgetPage((prev) => ({ ...prev, [settingsItem.id]: 0 }));
    setPendingId((current) => (current === settingsItem.id ? null : current));
    closeSettings(false);
  }

  function closeSettings(discardPending = true) {
    const id = settingsId;
    const dropping = Boolean(discardPending && pendingId && settingsId === pendingId);
    if (dropping) dropPending(pendingId);
    setSettingsId(null);
    setEpicQuery('');
    setEpicOpen(false);
    setSortOpen(false);
    setStatusOpen(false);
    setTitleError('');
    if (id && !dropping) setFocus({ id, center: false });
  }

  function deleteWidget(id: string) {
    if (pendingId === id) setPendingId(null);
    patchItems((prev) => prev.filter((entry) => entry.id !== id));
    setSettingsId(null);
    setEpicQuery('');
    setEpicOpen(false);
    setSortOpen(false);
    setStatusOpen(false);
    setTitleError('');
    setFocus(null);
  }

  function addWidget() {
    const kept = pendingId ? store.items.filter((entry) => entry.id !== pendingId) : store.items;
    const id = `custom-${Date.now()}`;
    const item: WidgetItem = {
      id,
      kind: 'custom',
      hidden: false,
      prefs: { ...defaultPrefs('custom'), title: '' },
    };
    commit({ ...store, items: [...kept, item], wideId: store.wideId && store.wideId !== pendingId ? store.wideId : id });
    setPendingId(id);
    setEpicQuery('');
    setEpicOpen(false);
    setSortOpen(false);
    setStatusOpen(false);
    setTitleError('');
    setEpicShown(EPIC_PAGE);
    setDraft({ ...item.prefs, statusTypes: [...OPEN_STATUSES] });
    setSettingsId(id);
  }

  const panelStyle = props.fill ? undefined : { height: props.height ?? WIDGET_PANEL_DEFAULT_PX };

  useLayoutEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const measure = () =>
      setStripBox({
        w: Math.max(0, node.clientWidth - 16),
        h: Math.max(0, node.clientHeight - 6),
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [props.fill, props.height, wide, settingsId, visible.length, store.wide]);

  useEffect(() => {
    setSlideX(0);
    setSlideY(0);
  }, [props.fill, unlocked]);

  useEffect(() => () => {
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    if (!drag) return;
    const onMove = (event: PointerEvent) => moveDrag(event);
    const onUp = (event: PointerEvent) => endDrag(event);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [drag]);

  useLayoutEffect(() => {
    if (!focus || wide || settingsItem) return;
    const node = stripRef.current;
    if (!node) return;
    const width = Math.max(0, node.clientWidth - 16);
    const height = Math.max(0, node.clientHeight - 6);
    if (width <= 0) return;
    const index = visible.findIndex((item) => item.id === focus.id);
    if (index < 0) {
      setFocus(null);
      return;
    }
    if (props.fill) {
      let win = fillBand(width, height, 0, visible.length);
      const colOf = (colsNeeded: number) => index % Math.max(1, colsNeeded);
      let next = focus.center
        ? centerOffset(colOf(win.colsNeeded), win.colsNeeded, win.cols)
        : revealOffset(colOf(win.colsNeeded), slideX, win.colsNeeded, win.cols);
      win = fillBand(width, height, next, visible.length);
      next = focus.center
        ? centerOffset(colOf(win.colsNeeded), win.colsNeeded, win.cols)
        : revealOffset(colOf(win.colsNeeded), slideX, win.colsNeeded, win.cols);
      setSlideX(next);
    } else {
      let fit = rowWindow(width, 0, visible.length).fit;
      let next = focus.center ? centerOffset(index, visible.length, fit) : revealOffset(index, slideX, visible.length, fit);
      fit = rowWindow(width, next, visible.length).fit;
      next = focus.center ? centerOffset(index, visible.length, fit) : revealOffset(index, slideX, visible.length, fit);
      setSlideX(next);
    }
    setFocus(null);
  }, [focus, wide, settingsItem, visible, props.fill, slideX, slideY]);

  function renderHeader(item: WidgetItem, compact: boolean) {
    const settingsOpen = settingsId === item.id;
    const prefs = settingsOpen ? draft : item.prefs;
    const rows = collectWidgetIssues(props.issues, item.kind, props.columnOf, prefs);
    const color = prefs.color;
    const title = widgetTitle(item.kind, prefs);
    const headerBg = hexTint(color, 0.16);
    const headerText = darkenHex(color, 0.45);
    const iconBtn = 'inline-flex h-5 w-5 items-center justify-center rounded hover:bg-white/50';
    return (
      <header
        className={`flex min-h-7 shrink-0 items-center gap-1 px-2 py-0.5 text-sm font-semibold ${compact ? '' : 'border-b'} ${
          settingsOpen ? '' : unlocked && !compact ? 'cursor-grab' : 'cursor-pointer'
        }`}
        style={{ background: headerBg, borderColor: hexTint(color, 0.35), color: headerText }}
        onDoubleClick={(event) => {
          if (compact || unlocked || settingsId) return;
          event.preventDefault();
          if (store.wide) {
            commit({ ...store, wide: false });
            setFocus({ id: item.id, center: true });
          } else commit({ ...store, wide: true, wideId: item.id });
        }}
      >
        {settingsOpen && !compact ? (
          <>
            <span
              className="inline-flex h-5 shrink-0 items-center"
              onDoubleClick={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <ColorField
                size="xs"
                placement="below"
                value={draft.color}
                onChange={(hex) => setDraft((prev) => ({ ...prev, color: hex }))}
              />
            </span>
            <input
              type="text"
              className="h-5 w-1/2 min-w-0 shrink-0 rounded border border-slate-300 bg-white px-1.5 text-sm font-semibold"
              style={{ color: headerText }}
              maxLength={TITLE_MAX}
              placeholder="Заголовок"
              value={draft.title}
              onChange={(event) => {
                setTitleError('');
                setDraft((prev) => ({ ...prev, title: event.target.value }));
              }}
              onDoubleClick={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            />
          </>
        ) : (
          <span className={`min-w-0 truncate ${prefs.title.trim() ? '' : 'font-medium opacity-70'}`}>{title}</span>
        )}
        <span className="shrink-0 tabular-nums">· {rows.length}</span>
        {settingsOpen && !compact ? (
          <div className="ml-auto flex shrink-0 items-center">
            {settingsItem?.kind === 'custom' ? (
              <InstantTip text="Удалить виджет">
                <button
                  type="button"
                  className={iconBtn}
                  style={{ color: shiftHex(color, '#dc2626', 0.42) }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (settingsItem) deleteWidget(settingsItem.id);
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </InstantTip>
            ) : null}
            <InstantTip text="Отменить">
              <button
                type="button"
                className={iconBtn}
                style={{ color }}
                onClick={(event) => {
                  event.stopPropagation();
                  closeSettings();
                }}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </InstantTip>
            <InstantTip text="Применить">
              <button
                type="button"
                className={iconBtn}
                style={{ color: shiftHex(color, '#16a34a', 0.42) }}
                onClick={(event) => {
                  event.stopPropagation();
                  applySettings();
                }}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <CheckIcon className="h-3.5 w-3.5" />
              </button>
            </InstantTip>
          </div>
        ) : (
          <InstantTip text="Настройки виджета" className="ml-auto">
            <button
              type="button"
              aria-pressed={settingsOpen}
              className={`${iconBtn} ${settingsOpen ? 'bg-white/60' : ''}`}
              style={{ color }}
              onClick={(event) => {
                event.stopPropagation();
                openSettings(item);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              <MoreVerticalIcon className="h-3.5 w-3.5" />
            </button>
          </InstantTip>
        )}
      </header>
    );
  }

  function renderBody(item: WidgetItem) {
    const rows = collectWidgetIssues(props.issues, item.kind, props.columnOf, settingsId === item.id ? draft : item.prefs);
    if (settingsId === item.id) {
      return (
        <div className="@container flex min-h-0 flex-1 flex-col bg-slate-50 text-[11px] text-slate-700">
          <div className="max-h-[52%] min-h-0 shrink-0 overflow-y-auto px-2 py-2">
            {titleError ? <div className="mb-1.5 text-[10px] text-red-600">{titleError}</div> : null}
            <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <label className="flex h-6 items-center gap-1.5 text-slate-600">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-300"
                  checked={!settingsItem?.hidden}
                  onChange={() => {
                    if (!settingsItem) return;
                    patchItems((prev) =>
                      prev.map((entry) => (entry.id === settingsItem.id ? { ...entry, hidden: !entry.hidden } : entry)),
                    );
                  }}
                />
                Видимость
              </label>
              <div className="flex h-6 items-center gap-1.5">
                <span className="shrink-0 text-slate-500">Задач</span>
                <div className="flex h-6 w-36 overflow-hidden rounded border border-slate-200 bg-white">
                  {LIMIT_STEPS.map((step) => {
                    const active = snapLimit(draft.limit) === step;
                    return (
                      <button
                        key={step}
                        type="button"
                        aria-pressed={active}
                        className={`min-w-0 flex-1 ${active ? 'bg-sky-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
                        onClick={() => setDraft((prev) => ({ ...prev, limit: step }))}
                      >
                        {step}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 items-start gap-x-3">
              <div>
                <button
                  ref={statusInputRef}
                  type="button"
                  className="flex h-6 w-full items-center rounded border border-slate-200 bg-white px-1.5 text-left text-[11px] text-slate-500"
                  onClick={() => setStatusOpen((open) => !open)}
                >
                  Тип статуса
                </button>
                <DropMenu open={statusOpen} anchor={statusInputRef.current} onClose={() => setStatusOpen(false)}>
                  {STATUS_TYPES.filter((entry) => !draft.statusTypes.includes(entry.key)).map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="flex w-full px-2 py-1 text-left text-xs hover:bg-slate-50"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          statusTypes: prev.statusTypes.includes(entry.key) ? prev.statusTypes : [...prev.statusTypes, entry.key],
                        }));
                        setStatusOpen(false);
                      }}
                    >
                      {entry.label}
                    </button>
                  ))}
                  {STATUS_TYPES.every((entry) => draft.statusTypes.includes(entry.key)) && (
                    <div className="px-2 py-1 text-xs text-slate-400">Все типы уже выбраны</div>
                  )}
                </DropMenu>
                {draft.statusTypes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {draft.statusTypes.map((key) => (
                    <span
                      key={key}
                      className="inline-flex h-5 items-center gap-0.5 rounded border border-slate-300 bg-white pl-1.5 pr-0.5 text-[10px] text-slate-700"
                    >
                      {STATUS_TYPES.find((entry) => entry.key === key)?.label || key}
                      <button
                        type="button"
                        className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-slate-100"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, statusTypes: prev.statusTypes.filter((item) => item !== key) }))
                        }
                      >
                        <XIcon className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                )}
              </div>
              <div>
                <button
                  ref={sortInputRef}
                  type="button"
                  className="flex h-6 w-full items-center rounded border border-slate-200 bg-white px-1.5 text-left text-[11px] text-slate-500"
                  onClick={() => setSortOpen((open) => !open)}
                >
                  Сортировка
                </button>
                <DropMenu open={sortOpen} anchor={sortInputRef.current} onClose={() => setSortOpen(false)}>
                  {SORTS.filter((entry) => !draft.sorts.some((sort) => sort.key === entry.key)).map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="flex w-full px-2 py-1 text-left text-xs hover:bg-slate-50"
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, sorts: [...prev.sorts, { key: entry.key, dir: 'asc' }] }));
                        setSortOpen(false);
                      }}
                    >
                      {entry.label}
                    </button>
                  ))}
                  {SORTS.every((entry) => draft.sorts.some((sort) => sort.key === entry.key)) && (
                    <div className="px-2 py-1 text-xs text-slate-400">Все поля уже в сортировке</div>
                  )}
                </DropMenu>
                <div
                  className="mt-2 flex flex-wrap gap-1"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (sortDrag && sortOver) {
                      setDraft((prev) => ({ ...prev, sorts: moveSort(prev.sorts, sortDrag, sortOver) }));
                    }
                    setSortDrag(null);
                    setSortOver(null);
                  }}
                >
                  {moveSort(draft.sorts, sortDrag, sortOver).map((sort, sortIndex) => (
                    <span
                      key={sort.key}
                      draggable
                      onDragStart={() => {
                        setSortDrag(sort.key);
                        setSortOver(sort.key);
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (sortOver !== sort.key) setSortOver(sort.key);
                      }}
                      onDragEnd={() => {
                        setSortDrag(null);
                        setSortOver(null);
                      }}
                      className={`inline-flex h-5 cursor-grab items-center gap-0.5 rounded border bg-white pl-1 pr-0.5 text-[10px] text-slate-700 ${
                        sortDrag === sort.key ? 'border-sky-400 opacity-60' : 'border-slate-300'
                      }`}
                    >
                      <span className="tabular-nums text-slate-400">{sortIndex + 1}</span>
                      <span>{SORTS.find((entry) => entry.key === sort.key)?.label}</span>
                      <button
                        type="button"
                        title={sort.dir === 'asc' ? 'По возрастанию' : 'По убыванию'}
                        className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-slate-100"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            sorts: prev.sorts.map((item) =>
                              item.key === sort.key ? { ...item, dir: item.dir === 'asc' ? 'desc' : 'asc' } : item,
                            ),
                          }))
                        }
                      >
                        {sort.dir === 'asc' ? <ChevronDownIcon className="h-3 w-3" /> : <ChevronUpIcon className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-slate-100"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            sorts: prev.sorts.length <= 1 ? prev.sorts : prev.sorts.filter((item) => item.key !== sort.key),
                          }))
                        }
                      >
                        <XIcon className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <input
                ref={epicInputRef}
                type="text"
                className="h-6 w-full rounded border border-slate-200 bg-white px-1.5"
                maxLength={TITLE_MAX}
                placeholder="Эпик"
                value={epicQuery}
                onFocus={() => {
                  setEpicOpen(true);
                  setEpicShown(EPIC_PAGE);
                }}
                onChange={(event) => {
                  setEpicQuery(event.target.value);
                  setEpicOpen(true);
                  setEpicShown(EPIC_PAGE);
                }}
              />
              <DropMenu
                open={epicOpen}
                anchor={epicInputRef.current}
                onClose={() => setEpicOpen(false)}
                onScrollEnd={() => setEpicShown((count) => count + EPIC_PAGE)}
                stamp={shownEpics.length}
              >
                {shownEpics.length === 0 ? (
                  <div className="px-2 py-1 text-xs text-slate-400">Нет эпиков</div>
                ) : (
                  shownEpics.map((epic) => (
                    <button
                      key={epic.key}
                      type="button"
                      className="flex w-full min-w-0 items-baseline gap-1 px-2 py-1 text-left text-xs hover:bg-slate-50"
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, epics: prev.epics.includes(epic.key) ? prev.epics : [...prev.epics, epic.key] }));
                        setEpicQuery('');
                        setEpicShown(EPIC_PAGE);
                        setEpicOpen(false);
                      }}
                    >
                      <span className="shrink-0 font-medium">{epic.key}</span>
                      {epic.display ? <span className="min-w-0 truncate">{epic.display}</span> : null}
                    </button>
                  ))
                )}
              </DropMenu>
              {draft.epics.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {draft.epics.map((key) => {
                    const epic = boardEpics.find((item) => item.key === key);
                    const display = epic?.display || '';
                    return (
                      <InstantTip key={key} text={display ? `${key}: ${display}` : key} className="inline-flex">
                        <span className="inline-flex h-5 max-w-full items-center gap-0.5 rounded border border-sky-300 bg-sky-50 pl-1.5 pr-0.5 text-[10px] text-sky-900">
                          <span className="min-w-0 truncate">{epicBadgeText(key, display)}</span>
                          <button
                            type="button"
                            className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-sky-100"
                            onClick={() => setDraft((prev) => ({ ...prev, epics: prev.epics.filter((item) => item !== key) }))}
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        </span>
                      </InstantTip>
                    );
                  })}
                  {draft.epics.length > 1 && (
                    <button
                      type="button"
                      className="h-5 px-1 text-[10px] text-slate-500 hover:underline"
                      onClick={() => setDraft((prev) => ({ ...prev, epics: [] }))}
                    >
                      Сбросить
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 items-start gap-x-3">
              <StepSlider
                label="Приоритет"
                steps={PRIORITY_STEPS}
                value={draft.priorityStep}
                onChange={(priorityStep) => setDraft((prev) => ({ ...prev, priorityStep }))}
              />
              <StepSlider
                label="Дедлайн"
                steps={DEADLINE_STEPS}
                value={draft.deadlineStep}
                onChange={(deadlineStep) => setDraft((prev) => ({ ...prev, deadlineStep }))}
              />
            </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col border-t border-slate-200 bg-white">
            <div className="shrink-0 px-2 pt-1.5 text-[10px] font-medium text-slate-400">В выборке · {rows.length}</div>
            {renderIssueList(item, rows, draft.color, false)}
          </div>
        </div>
      );
    }
    return renderIssueList(item, rows, item.prefs.color, true);
  }

  function renderIssueList(item: WidgetItem, rows: WidgetIssue[], color: string, paged: boolean) {
    if (rows.length === 0) {
      return <div className="flex min-h-0 flex-1 items-center justify-center text-[12px] text-slate-400">Чисто</div>;
    }
    const limit = snapLimit(item.prefs.limit);
    const pageCount = paged ? Math.max(1, Math.ceil(rows.length / limit)) : 1;
    const page = paged ? Math.min(widgetPage[item.id] || 0, pageCount - 1) : 0;
    const pageRows = paged ? rows.slice(page * limit, page * limit + limit) : rows;
    const canPage = paged && rows.length > limit;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
      <ul className="min-h-0 flex-1 overflow-y-auto px-1 py-0.5">
        {pageRows.map((issue) => {
          const hovered = hoverIssue === issue.key;
          const crosshair = hovered ? (linkHover ? hexTint(color, 0.42) : color) : '#94a3b8';
          return (
          <li
            key={issue.key}
            className="flex cursor-pointer flex-col rounded px-0.5 py-0.5 text-[12px]"
            style={hovered ? { background: hexTint(color, 0.08) } : undefined}
            onMouseEnter={() => setHoverIssue(issue.key)}
            onMouseLeave={() => {
              setHoverIssue((current) => (current === issue.key ? null : current));
              setLinkHover(false);
            }}
            onClick={() => props.onPick(issue)}
          >
            <div className="flex h-5 items-center gap-1">
              <InstantTip text={issue.statusTitle || issue.statusDisplay || issue.statusKey} className="inline-flex h-3 w-1 shrink-0">
                <span className="h-full w-full rounded-sm" style={{ background: issue.statusColor || '#94a3b8' }} />
              </InstantTip>
              <a
                href={issue.url}
                className="shrink-0 font-medium text-sky-700 hover:underline"
                onMouseEnter={() => setLinkHover(true)}
                onMouseLeave={() => setLinkHover(false)}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void window.api.openExternal(issue.url);
                }}
              >
                {issue.key}
              </a>
              <EllipsisTitle text={issue.summary} className="block min-w-0 flex-1 cursor-pointer truncate text-slate-700" />
              <button
                type="button"
                title="Выбрать задачу"
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded"
                style={{ color: crosshair }}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onPick(issue);
                }}
              >
                <CrosshairIcon className="h-3 w-3" />
              </button>
            </div>
            <WidgetMeta issue={issue} kind={item.kind} />
          </li>
          );
        })}
      </ul>
      {canPage ? (
        <div
          className="@container flex h-6 shrink-0 items-center justify-between border-t px-1"
          style={{ borderColor: hexTint(color, 0.28), background: hexTint(color, 0.08) }}
        >
          <button
            type="button"
            disabled={page <= 0}
            className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-white/70 disabled:hover:bg-transparent"
            style={{ color: darkenHex(color, 0.35) }}
            onClick={() => setWidgetPage((prev) => ({ ...prev, [item.id]: page - 1 }))}
          >
            <ChevronLeftIcon className="h-3.5 w-3.5" />
          </button>
          <span className="hidden min-w-0 truncate tabular-nums text-[10px] text-slate-500 @[9.5rem]:inline">
            {page * limit + 1}–{Math.min(rows.length, (page + 1) * limit)}
          </span>
          <button
            type="button"
            disabled={page >= pageCount - 1}
            className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-white/70 disabled:hover:bg-transparent"
            style={{ color: darkenHex(color, 0.35) }}
            onClick={() => setWidgetPage((prev) => ({ ...prev, [item.id]: page + 1 }))}
          >
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      </div>
    );
  }

  function renderCard(item: WidgetItem, className: string, index: number, overlay = false) {
    const settingsOpen = settingsId === item.id;
    const color = settingsOpen ? draft.color : item.prefs.color;
    const canDrag = unlocked && !settingsItem && !wide;
    const dragging = drag?.id === item.id && drag.moved;
    const host = overlay ? stripInnerRef.current?.getBoundingClientRect() : null;
    return (
      <section
        key={item.id}
        data-widget-id={item.id}
        onPointerDown={(event) => beginDrag(event, item, index)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (!dragMovedRef.current) return;
          event.preventDefault();
          event.stopPropagation();
          dragMovedRef.current = false;
        }}
        className={`@container relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded border bg-white shadow-[0_1px_4px_rgba(15,23,42,0.16)] ${className} ${
          canDrag ? `select-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}` : ''
        } ${item.hidden && !dragging ? 'opacity-60' : ''} ${dragging ? 'z-30 opacity-[0.45]' : ''}`}
        style={{
          borderColor: color,
          touchAction: canDrag ? 'none' : undefined,
          ...(overlay && drag
            ? {
                position: 'absolute',
                left: drag.originLeft - (host?.left ?? drag.originLeft),
                top: drag.originTop - (host?.top ?? drag.originTop),
                width: drag.cardW,
                height: drag.cardH,
                transform: `translate(${drag.x}px, ${drag.y}px)`,
              }
            : null),
        }}
      >
        {renderHeader(item, false)}
        {renderBody(item)}
      </section>
    );
  }

  const rowSlide = rowWindow(stripBox.w, slideX, shown.length);
  const fillSlide = fillBand(stripBox.w, stripBox.h, slideX, shown.length);
  const headerSlide = headerWindow(stripBox.h, slideY, visible.length);
  const rowOffset = clampOffset(slideX, shown.length, rowSlide.fit);
  const fillOffset = clampOffset(slideX, fillSlide.colsNeeded, fillSlide.cols);
  const headerOffset = clampOffset(slideY, visible.length, headerSlide.fit);
  const dragFrom = drag?.moved ? shown.findIndex((item) => item.id === drag.id) : -1;
  const draggedItem = dragFrom >= 0 ? shown[dragFrom] : null;
  const placeholderAt =
    dragFrom >= 0 ? ((dropIndex ?? dragFrom) > dragFrom ? (dropIndex ?? dragFrom) - 1 : (dropIndex ?? dragFrom)) : -1;
  const stripItems = draggedItem ? shown.filter((item) => item.id !== draggedItem.id) : shown;

  function renderStripSlots(fill: boolean) {
    const nodes = [];
    let itemAt = 0;
    for (let slot = 0; slot < shown.length; slot += 1) {
      if (slot === placeholderAt) {
        nodes.push(
          <div
            key="drop-slot"
            data-slot-index={slot}
            className={`rounded border-2 border-dashed border-sky-500 ${fill ? 'min-h-0' : 'h-full shrink-0'}`}
            style={fill ? undefined : { width: rowSlide.card }}
          />,
        );
        continue;
      }
      const item = stripItems[itemAt];
      itemAt += 1;
      if (!item) continue;
      nodes.push(
        <div
          key={item.id}
          data-slot-index={slot}
          className={fill ? 'relative min-h-0' : 'relative h-full shrink-0'}
          style={fill ? undefined : { width: rowSlide.card }}
        >
          {renderCard(item, fill ? 'h-full min-h-0' : 'h-full', slot)}
        </div>,
      );
    }
    return nodes;
  }

  function writeDrag(next: WidgetDrag | null) {
    dragRef.current = next;
    setDrag(next);
  }

  function writeDrop(next: number | null) {
    dropIndexRef.current = next;
    setDropIndex(next);
  }

  function slotBoxes() {
    const root = stripInnerRef.current;
    if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>('[data-slot-index]')].map((node) => {
      const box = node.getBoundingClientRect();
      return {
        index: Number(node.dataset.slotIndex),
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
      };
    });
  }

  function dropFromDrag(current: WidgetDrag) {
    const boxes = slotBoxes();
    if (boxes.length === 0) return current.index;
    const cx = current.originLeft + current.cardW / 2 + current.x;
    const cy = current.originTop + current.cardH / 2 + current.y;
    let best = boxes[0];
    let bestDist = Infinity;
    for (const box of boxes) {
      const dx = cx - (box.left + box.width / 2);
      const dy = cy - (box.top + box.height / 2);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = box;
      }
    }
    return best.index >= current.index ? best.index + 1 : best.index;
  }

  function beginDrag(event: ReactPointerEvent<HTMLElement>, item: WidgetItem, index: number) {
    if (!unlocked || settingsItem || wide || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button, a, input, textarea')) return;
    const card = event.currentTarget.getBoundingClientRect();
    const strip = stripRef.current?.getBoundingClientRect();
    if (!strip) return;
    const rows = props.fill ? fillSlide.rows : 1;
    const cols = props.fill ? fillSlide.colsNeeded : Math.max(1, shown.length);
    event.preventDefault();
    document.body.style.userSelect = 'none';
    window.getSelection()?.removeAllRanges();
    event.currentTarget.setPointerCapture(event.pointerId);
    writeDrop(index);
    writeDrag({
      id: item.id,
      index,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: 0,
      y: 0,
      phase: null,
      phaseX: event.clientX,
      phaseY: event.clientY,
      frozenX: 0,
      frozenY: 0,
      rows,
      cols,
      originRow: Math.floor(index / cols),
      originCol: index % cols,
      originLeft: card.left,
      originTop: card.top,
      cardW: card.width,
      cardH: card.height,
      minX: strip.left - card.left,
      maxX: strip.right - card.right,
      minY: strip.top - card.top,
      maxY: strip.bottom - card.bottom,
      moved: false,
    });
  }

  function moveDrag(event: ReactPointerEvent<HTMLElement> | PointerEvent) {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
    let phase = current.phase;
    let phaseX = current.phaseX;
    let phaseY = current.phaseY;
    let frozenX = current.frozenX;
    let frozenY = current.frozenY;
    if (!phase) {
      phase = current.rows <= 1 || Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      phaseX = current.startX;
      phaseY = current.startY;
    }
    const switchX = 44;
    const switchY = 44;
    let x = phase === 'x' ? Math.max(current.minX, Math.min(current.maxX, frozenX + (event.clientX - phaseX))) : frozenX;
    let y = phase === 'y' ? Math.max(current.minY, Math.min(current.maxY, frozenY + (event.clientY - phaseY))) : frozenY;
    const colStep = current.cardW + WIDGET_GAP;
    const rowStep = current.cardH + WIDGET_GAP;
    const visualCol = current.originCol + Math.round(x / Math.max(1, colStep));
    const visualRow = current.originRow + Math.round(y / Math.max(1, rowStep));
    if (current.rows > 1 && phase === 'x') {
      const shift = event.clientY - phaseY;
      const dir = shift < 0 ? -1 : 1;
      if (Math.abs(shift) >= switchY && visualRow + dir >= 0 && visualRow + dir < current.rows) {
        frozenX = x;
        frozenY = y;
        phase = 'y';
        phaseX = event.clientX;
        phaseY = phaseY + dir * switchY;
        y = Math.max(current.minY, Math.min(current.maxY, frozenY + (event.clientY - phaseY)));
      }
    } else if (current.rows > 1 && phase === 'y') {
      const shift = event.clientX - phaseX;
      const dir = shift < 0 ? -1 : 1;
      if (Math.abs(shift) >= switchX && visualCol + dir >= 0 && visualCol + dir < current.cols) {
        frozenX = x;
        frozenY = y;
        phase = 'x';
        phaseY = event.clientY;
        phaseX = phaseX + dir * switchX;
        x = Math.max(current.minX, Math.min(current.maxX, frozenX + (event.clientX - phaseX)));
      }
    }
    const next = { ...current, x, y, phase, phaseX, phaseY, frozenX, frozenY, moved: true };
    writeDrag(next);
    writeDrop(dropFromDrag(next));
  }

  function endDrag(event: ReactPointerEvent<HTMLElement> | PointerEvent) {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      dragMovedRef.current = true;
      const target = dropIndexRef.current;
      if (target != null) moveTo(current.id, target);
    }
    document.body.style.userSelect = '';
    window.getSelection()?.removeAllRanges();
    writeDrag(null);
    writeDrop(null);
    const node = event.currentTarget;
    if (node instanceof HTMLElement && node.hasPointerCapture(event.pointerId)) {
      node.releasePointerCapture(event.pointerId);
    }
  }

  function onFillWheel(event: WheelEvent<HTMLDivElement>) {
    if (fillSlide.colsNeeded <= fillSlide.cols) return;
    event.preventDefault();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    setSlideX((current) => clampOffset(current + (delta > 0 ? 1 : -1), fillSlide.colsNeeded, fillSlide.cols));
  }

  function onHeaderWheel(event: WheelEvent<HTMLDivElement>) {
    if (visible.length <= headerSlide.fit) return;
    event.preventDefault();
    setSlideY((current) => clampOffset(current + (event.deltaY > 0 ? 1 : -1), visible.length, headerSlide.fit));
  }

  return (
    <div
      className={`flex w-full min-w-0 flex-col border-t border-slate-200 bg-slate-50 ${props.fill ? 'min-h-0 flex-1' : 'shrink-0'}`}
      style={panelStyle}
    >
      <div className="flex h-6 shrink-0 items-center justify-end gap-0.5 px-2">
        <InstantTip text="Добавить виджет">
          <button
            type="button"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-slate-200"
            onClick={() => addWidget()}
          >
            <PlusIcon className="h-3.5 w-3.5" />
          </button>
        </InstantTip>
        <InstantTip text={unlocked ? 'Запретить перетаскивание' : 'Разрешить перетаскивание'}>
          <button
            type="button"
            aria-pressed={unlocked}
            className={`inline-flex h-5 w-5 items-center justify-center rounded ${
              unlocked ? 'bg-slate-700 text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
            onClick={() => {
              if (unlocked) closeSettings();
              setUnlocked((on) => !on);
            }}
          >
            {unlocked ? <UnlockIcon className="h-3.5 w-3.5" /> : <LockIcon className="h-3.5 w-3.5" />}
          </button>
        </InstantTip>
      </div>
      {wide && wideItem ? (
        <div ref={stripRef} className="flex min-h-0 min-w-0 flex-1 gap-2 overflow-hidden px-2 pb-1.5">
          <div className="flex w-[20%] min-w-0 shrink-0 flex-col gap-1" onWheel={onHeaderWheel}>
            {headerSlide.up ? (
              <SlideRail
                axis="y"
                dir="prev"
                count={headerOffset}
                onClick={() => setSlideY((current) => clampOffset(current - 1, visible.length, headerSlide.fit))}
              />
            ) : null}
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
              <div
                className="flex flex-col gap-1"
                style={{
                  transform: `translateY(-${headerOffset * (WIDE_HEADER_PX + 4)}px)`,
                  transition: `transform ${SLIDE_MS}ms ease`,
                }}
              >
                {visible.map((item) => {
                  const color = item.prefs.color;
                  const selected = item.id === wideItem.id;
                  return (
                    <div
                      key={item.id}
                      className={`cursor-pointer overflow-hidden rounded border text-left ${selected ? 'shadow-[0_1px_4px_rgba(15,23,42,0.16)]' : 'opacity-80'}`}
                      style={{ borderColor: color }}
                      onClick={() => commit({ ...store, wideId: item.id })}
                    >
                      {renderHeader(item, true)}
                    </div>
                  );
                })}
              </div>
            </div>
            {headerSlide.down ? (
              <SlideRail
                axis="y"
                dir="next"
                count={Math.max(0, visible.length - headerOffset - headerSlide.fit)}
                onClick={() => setSlideY((current) => clampOffset(current + 1, visible.length, headerSlide.fit))}
              />
            ) : null}
          </div>
          {renderCard(wideItem, 'min-h-0 flex-1', 0)}
        </div>
      ) : (
        <div ref={stripRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 pb-1.5">
          {shown.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-[12px] text-slate-400">Нет виджетов</div>
          ) : settingsItem ? (
            renderCard(settingsItem, 'min-h-0 flex-1', 0)
          ) : props.fill ? (
            <div className="flex min-h-0 min-w-0 flex-1 gap-2 overflow-hidden" onWheel={onFillWheel}>
              {fillSlide.left ? (
                <SlideRail
                  axis="x"
                  dir="prev"
                  count={bandHidden(0, fillOffset, fillSlide.rows, fillSlide.colsNeeded, shown.length)}
                  onClick={() => setSlideX((current) => clampOffset(current - 1, fillSlide.colsNeeded, fillSlide.cols))}
                />
              ) : null}
              <div ref={stripInnerRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                <div
                  className="grid h-full gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${fillSlide.colsNeeded}, ${fillSlide.card}px)`,
                    gridTemplateRows: `repeat(${fillSlide.rows}, minmax(0, 1fr))`,
                    width: fillSlide.colsNeeded * fillSlide.card + Math.max(0, fillSlide.colsNeeded - 1) * WIDGET_GAP,
                    transform: `translateX(-${fillOffset * (fillSlide.card + WIDGET_GAP)}px)`,
                    transition: drag?.moved ? undefined : `transform ${SLIDE_MS}ms ease`,
                  }}
                >
                  {renderStripSlots(true)}
                </div>
                {draggedItem ? renderCard(draggedItem, '', dragFrom, true) : null}
              </div>
              {fillSlide.right ? (
                <SlideRail
                  axis="x"
                  dir="next"
                  count={bandHidden(fillOffset + fillSlide.cols, fillSlide.colsNeeded, fillSlide.rows, fillSlide.colsNeeded, shown.length)}
                  onClick={() => setSlideX((current) => clampOffset(current + 1, fillSlide.colsNeeded, fillSlide.cols))}
                />
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-0 min-w-0 flex-1 gap-2 overflow-hidden">
              {rowSlide.left ? (
                <SlideRail
                  axis="x"
                  dir="prev"
                  count={rowOffset}
                  onClick={() => setSlideX((current) => clampOffset(current - 1, shown.length, rowSlide.fit))}
                />
              ) : null}
              <div ref={stripInnerRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                <div
                  className="flex h-full gap-2"
                  style={{
                    transform: `translateX(-${rowOffset * (rowSlide.card + WIDGET_GAP)}px)`,
                    transition: `transform ${SLIDE_MS}ms ease`,
                  }}
                >
                  {renderStripSlots(false)}
                </div>
                {draggedItem ? renderCard(draggedItem, '', dragFrom, true) : null}
              </div>
              {rowSlide.right ? (
                <SlideRail
                  axis="x"
                  dir="next"
                  count={Math.max(0, shown.length - rowOffset - rowSlide.fit)}
                  onClick={() => setSlideX((current) => clampOffset(current + 1, shown.length, rowSlide.fit))}
                />
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
