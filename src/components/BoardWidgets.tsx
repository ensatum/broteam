import { useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { isAboveNormalPriority, priorityOrderOf } from '@shared/priority';
import { ArrowLeftIcon, ArrowRightIcon, CrosshairIcon, EyeOffIcon, GearIcon } from './Icons';
import { InstantTip } from './InstantTip';
import { epicOptions, type EpicRef } from './EpicFilter';
import { darkenHex, hexTint } from '@shared/types';

export type WidgetKind = 'deadline' | 'priority' | 'stale' | 'scope' | 'roles';
type SortKey = 'epic' | 'priority' | 'deadline' | 'status';

type WidgetIssue = TrackerIssue & { statusColor?: string; statusTitle?: string };

type WidgetPrefs = {
  epics: string[];
  priorities: string[];
  deadlines: DeadlineTone[];
  statusTypes: string[];
  sorts: SortKey[];
  limit: number;
  color: string;
  title: string;
};

const ORDER_KEY = 'broteam.widgetOrder';
const HIDDEN_KEY = 'broteam.widgetHidden';
const PREFS_KEY = 'broteam.widgetPrefs';
const DEFAULT_ORDER: WidgetKind[] = ['deadline', 'priority', 'stale', 'roles', 'scope'];
const TITLES: Record<WidgetKind, string> = {
  deadline: 'Срок',
  priority: 'Приоритет',
  stale: 'Без движения',
  roles: 'Без ролей',
  scope: 'Отбор',
};
const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'deadline', label: 'Срок' },
  { key: 'priority', label: 'Приоритет' },
  { key: 'epic', label: 'Эпик' },
  { key: 'status', label: 'Тип статуса' },
];
const DEADLINES: Array<{ key: DeadlineTone; label: string; color: string }> = [
  { key: 'overdue', label: 'Срок прошёл', color: '#dc2626' },
  { key: 'soon', label: 'Сегодня или 5 дней', color: '#d97706' },
  { key: 'later', label: 'Дальше', color: '#2563eb' },
];
const DEADLINE_CLASS: Record<DeadlineTone, string> = {
  overdue: 'text-red-600',
  soon: 'text-amber-500',
  later: 'text-sky-500',
};
const MISSING_MARKS: Array<{
  letter: string;
  tip: string;
  missing: (issue: TrackerIssue) => boolean;
}> = [
  { letter: 'D', tip: 'Нет разработчика', missing: (issue) => !issue.assigneeDisplay?.trim() },
  { letter: 'R', tip: 'Нет ревьюера', missing: (issue) => !issue.reviewerDisplay?.trim() },
  { letter: 'T', tip: 'Нет тестировщика', missing: (issue) => !issue.qaDisplay?.trim() },
];
const DAY_MS = 24 * 60 * 60 * 1000;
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
  scope: '#0891b2',
};
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function defaultPrefs(kind: WidgetKind = 'scope'): WidgetPrefs {
  return {
    epics: [],
    priorities: [],
    deadlines: [],
    statusTypes: [],
    sorts: ['deadline', 'priority'],
    limit: 10,
    color: DEFAULT_COLORS[kind],
    title: '',
  };
}

function widgetTitle(kind: WidgetKind, prefs: WidgetPrefs): string {
  return prefs.title.trim() || TITLES[kind];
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

function loadOrder(): WidgetKind[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || '[]') as unknown;
    if (!Array.isArray(raw)) return DEFAULT_ORDER;
    const next = raw.filter((item): item is WidgetKind => DEFAULT_ORDER.includes(item as WidgetKind));
    for (const kind of DEFAULT_ORDER) if (!next.includes(kind)) next.push(kind);
    return next;
  } catch {
    return DEFAULT_ORDER;
  }
}

function loadHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function loadPrefs(): Record<WidgetKind, WidgetPrefs> {
  const fallback = {
    deadline: defaultPrefs('deadline'),
    priority: defaultPrefs('priority'),
    stale: defaultPrefs('stale'),
    roles: defaultPrefs('roles'),
    scope: defaultPrefs('scope'),
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<Record<WidgetKind, Partial<WidgetPrefs>>>;
    for (const kind of DEFAULT_ORDER) {
      const item = raw[kind];
      if (!item) continue;
      fallback[kind] = {
        epics: Array.isArray(item.epics) ? item.epics.filter((value) => typeof value === 'string') : [],
        priorities: Array.isArray(item.priorities) ? item.priorities.filter((value) => typeof value === 'string') : [],
        deadlines: Array.isArray(item.deadlines)
          ? item.deadlines.filter((value): value is DeadlineTone => value === 'overdue' || value === 'soon' || value === 'later')
          : [],
        statusTypes: Array.isArray(item.statusTypes) ? item.statusTypes.filter((value) => typeof value === 'string') : [],
        sorts: Array.isArray(item.sorts)
          ? item.sorts.filter((value): value is SortKey => SORTS.some((sort) => sort.key === value))
          : ['deadline', 'priority'],
        limit: typeof item.limit === 'number' && item.limit >= 1 ? Math.min(50, Math.round(item.limit)) : 10,
        color: typeof item.color === 'string' && COLOR_RE.test(item.color) ? item.color : DEFAULT_COLORS[kind],
        title: typeof item.title === 'string' ? item.title.trim().slice(0, 40) : '',
      };
      if (!fallback[kind].sorts.length) fallback[kind].sorts = ['deadline', 'priority'];
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function closedIssue(issue: TrackerIssue): boolean {
  return issueIsDone(issue) || issue.statusType === 'cancelled';
}

function matchesKind(issue: TrackerIssue, kind: WidgetKind): boolean {
  if (kind === 'deadline') return issueDeadlineTone(issue) != null;
  if (kind === 'priority') return isAboveNormalPriority(issue);
  if (kind === 'stale') return isIssueStale(issue);
  if (kind === 'roles') return missingRoles(issue).length > 0;
  return true;
}

function compareIssues(a: TrackerIssue, b: TrackerIssue, sorts: SortKey[]): number {
  for (const sort of sorts) {
    let cmp = 0;
    if (sort === 'priority') cmp = (priorityOrderOf(b) ?? 0) - (priorityOrderOf(a) ?? 0);
    if (sort === 'deadline') {
      const left = deadlineDaysLeft(a);
      const right = deadlineDaysLeft(b);
      if (left == null && right == null) cmp = 0;
      else if (left == null) cmp = 1;
      else if (right == null) cmp = -1;
      else cmp = left - right;
    }
    if (sort === 'epic') cmp = (a.epicDisplay || a.epicKey || '').localeCompare(b.epicDisplay || b.epicKey || '', 'ru');
    if (sort === 'status') cmp = (STATUS_RANK[a.statusType || ''] ?? 9) - (STATUS_RANK[b.statusType || ''] ?? 9);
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
  const allowClosed = prefs.statusTypes.includes('done') || prefs.statusTypes.includes('cancelled');
  const matched = issues.filter((issue) => {
    if (!allowClosed && closedIssue(issue)) return false;
    if (!matchesKind(issue, kind)) return false;
    if (prefs.epics.length && !prefs.epics.includes(issue.epicKey || '')) return false;
    if (prefs.priorities.length && !prefs.priorities.includes(issue.priorityKey || '')) return false;
    if (prefs.deadlines.length) {
      const tone = issueDeadlineTone(issue);
      if (!tone || !prefs.deadlines.includes(tone)) return false;
    }
    if (prefs.statusTypes.length && !prefs.statusTypes.includes(issue.statusType || '')) return false;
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

function fillSlot(count: number, index: number): string {
  if (count <= 3) return 'col-span-2';
  if (count === 4) return 'col-span-3';
  if (index < 3) return 'col-span-2';
  return 'col-span-3';
}

export function BoardWidgets(props: {
  issues: TrackerIssue[];
  boards?: SavedBoard[];
  activeBoardId?: number | null;
  fill?: boolean;
  columnOf: (issue: TrackerIssue) => { color: string; title: string };
  onPick: (issue: TrackerIssue) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [settingsKind, setSettingsKind] = useState<WidgetKind | null>(null);
  const [epicQuery, setEpicQuery] = useState('');
  const [draft, setDraft] = useState<WidgetPrefs>(() => defaultPrefs('scope'));
  const [order, setOrder] = useState<WidgetKind[]>(loadOrder);
  const [scopeHidden, setScopeHidden] = useState(loadHidden);
  const [prefs, setPrefs] = useState<Record<WidgetKind, WidgetPrefs>>(loadPrefs);
  const [boardEpics, setBoardEpics] = useState(() => epicsCurrentBoardFirst(props.issues, epicKeysOf(props.issues)));
  const epics = boardEpics;
  const priorities = useMemo(() => {
    const byKey = new Map<string, { key: string; label: string; order: number }>();
    for (const issue of props.issues) {
      const key = issue.priorityKey?.trim();
      if (!key || byKey.has(key)) continue;
      byKey.set(key, { key, label: issue.priorityDisplay?.trim() || key, order: priorityOrderOf(issue) ?? 0 });
    }
    return [...byKey.values()].sort((a, b) => b.order - a.order || a.label.localeCompare(b.label, 'ru'));
  }, [props.issues]);
  const visible = order.filter((kind) => kind !== 'scope' || editing || !scopeHidden);
  const shown = settingsKind ? visible.filter((kind) => kind === settingsKind) : visible;
  const epicNeedle = epicQuery.trim().toLowerCase();
  const shownEpics = epics.filter((epic) => {
    if (draft.epics.includes(epic.key)) return true;
    if (!epicNeedle) return true;
    return epic.key.toLowerCase().includes(epicNeedle) || epic.display.toLowerCase().includes(epicNeedle);
  });

  function move(kind: WidgetKind, dir: -1 | 1) {
    setOrder((prev) => {
      const index = prev.indexOf(kind);
      const nextIndex = index + dir;
      if (index < 0 || nextIndex < 0 || nextIndex >= prev.length) return prev;
      const next = prev.slice();
      const [item] = next.splice(index, 1);
      next.splice(nextIndex, 0, item);
      localStorage.setItem(ORDER_KEY, JSON.stringify(next));
      return next;
    });
  }

  function toggleScopeHidden() {
    setScopeHidden((hidden) => {
      const next = !hidden;
      localStorage.setItem(HIDDEN_KEY, next ? '1' : '0');
      return next;
    });
  }

  function openSettings(kind: WidgetKind) {
    setEpicQuery('');
    if (settingsKind === kind) {
      setSettingsKind(null);
      return;
    }
    setDraft(prefs[kind]);
    setSettingsKind(kind);
  }

  useEffect(() => {
    const currentItems: EpicRef[] = [...props.issues];
    if (!settingsKind) {
      setBoardEpics(epicsCurrentBoardFirst(currentItems, epicKeysOf(currentItems)));
      return;
    }
    let cancelled = false;
    const boards = (props.boards || []).filter((board) => board.enabled && board.id > 0);
    setBoardEpics(epicsCurrentBoardFirst(currentItems, epicKeysOf(currentItems)));
    void (async () => {
      const items: EpicRef[] = [...props.issues];
      for (const board of boards) {
        const matrix = await window.api.getLastBoard(board.id);
        if (cancelled) return;
        if (!matrix) continue;
        const refs = matrixEpicRefs(matrix);
        items.push(...refs);
        if (props.activeBoardId != null && board.id === props.activeBoardId) currentItems.push(...refs);
      }
      if (!cancelled) setBoardEpics(epicsCurrentBoardFirst(items, epicKeysOf(currentItems)));
    })();
    return () => {
      cancelled = true;
    };
  }, [settingsKind, props.issues, props.boards, props.activeBoardId]);

  function applySettings() {
    if (!settingsKind) return;
    const next = {
      ...prefs,
      [settingsKind]: {
        ...draft,
        title: draft.title.trim().slice(0, 40),
        limit: Math.max(1, Math.min(50, Math.round(draft.limit) || 10)),
      },
    };
    if (!next[settingsKind].sorts.length) next[settingsKind].sorts = ['deadline', 'priority'];
    setPrefs(next);
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    setSettingsKind(null);
    setEpicQuery('');
  }

  return (
    <div
      className={`flex w-full min-w-0 flex-col border-t border-slate-200 bg-slate-50 ${
        props.fill ? 'min-h-0 flex-1' : 'h-[320px] shrink-0'
      }`}
    >
      <div className="flex h-6 shrink-0 items-center justify-end px-2">
        <button
          type="button"
          aria-pressed={editing}
          className={`h-5 rounded px-1.5 text-[11px] ${editing ? 'bg-slate-700 text-white' : 'text-slate-600 hover:bg-slate-200'}`}
          onClick={() => setEditing((on) => !on)}
        >
          {editing ? 'Готово' : 'Править виджеты'}
        </button>
      </div>
      <div
        className={`min-h-0 min-w-0 flex-1 gap-2 overflow-hidden px-2 pb-1.5 ${
          props.fill && !settingsKind ? 'grid grid-cols-6 grid-rows-2' : 'flex'
        }`}
      >
        {shown.map((kind, index) => {
          const rows = collectWidgetIssues(props.issues, kind, props.columnOf, prefs[kind]);
          const hidden = kind === 'scope' && scopeHidden;
          const settingsOpen = settingsKind === kind;
          const color = settingsOpen ? draft.color : prefs[kind].color;
          const title = widgetTitle(kind, settingsOpen ? draft : prefs[kind]);
          const headerBg = hexTint(color, 0.16);
          const headerText = darkenHex(color, 0.45);
          return (
            <section
              key={kind}
              className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded border bg-white shadow-[0_1px_4px_rgba(15,23,42,0.16)] ${
                props.fill && !settingsKind ? fillSlot(visible.length, index) : 'flex-1'
              } ${hidden ? 'border-dashed opacity-60' : ''}`}
              style={{ borderColor: color }}
            >
              <header
                className="flex min-h-7 shrink-0 items-center gap-1 border-b px-2 py-0.5 text-sm font-semibold"
                style={{ background: headerBg, borderColor: hexTint(color, 0.35), color: headerText }}
              >
                <span className="min-w-0 truncate">{title}</span>
                <span className="shrink-0 tabular-nums" style={{ color: hexTint(headerText, 0.7) }}>{rows.length}</span>
                {editing && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      title="Левее"
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                      onClick={() => move(kind, -1)}
                    >
                      <ArrowLeftIcon className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Правее"
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                      onClick={() => move(kind, 1)}
                    >
                      <ArrowRightIcon className="h-3 w-3" />
                    </button>
                    {kind === 'scope' && (
                      <button
                        type="button"
                        title={scopeHidden ? 'Показать виджет' : 'Скрыть виджет'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                        onClick={toggleScopeHidden}
                      >
                        <EyeOffIcon className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                )}
                <button
                  type="button"
                  title="Настройки виджета"
                  aria-pressed={settingsOpen}
                  className={`ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${
                    settingsOpen ? 'bg-slate-200 text-slate-800' : 'text-slate-500 hover:bg-slate-100'
                  }`}
                  onClick={() => openSettings(kind)}
                >
                  <GearIcon className="h-3.5 w-3.5" />
                </button>
              </header>
              {settingsOpen ? (
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-1 text-[11px] text-slate-700">
                  <label className="flex items-center gap-1">
                    <span className="shrink-0 font-medium text-slate-500">Заголовок</span>
                    <input
                      type="text"
                      className="h-6 min-w-0 flex-1 rounded border border-slate-200 px-1.5"
                      maxLength={40}
                      placeholder={TITLES[kind]}
                      value={draft.title}
                      onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="font-medium text-slate-500">Оттенок</span>
                    <input
                      type="color"
                      className="h-5 w-8 cursor-pointer rounded border border-slate-200 bg-white p-0"
                      value={draft.color}
                      onChange={(event) => setDraft((prev) => ({ ...prev, color: event.target.value }))}
                    />
                  </label>
                  <div>
                    <div className="font-medium text-slate-500">Эпик</div>
                    <input
                      type="search"
                      className="mt-0.5 h-6 w-full max-w-md rounded border border-slate-200 px-1.5"
                      placeholder="номер или название"
                      value={epicQuery}
                      onChange={(event) => setEpicQuery(event.target.value)}
                    />
                    <div className="mt-0.5 flex max-h-36 flex-col gap-0.5 overflow-y-auto">
                      {shownEpics.map((epic) => (
                        <label key={epic.key} className="flex min-w-0 items-center gap-1">
                          <input
                            type="checkbox"
                            checked={draft.epics.includes(epic.key)}
                            onChange={() => setDraft((prev) => ({ ...prev, epics: toggleValue(prev.epics, epic.key) }))}
                          />
                          <span className="shrink-0 font-medium">{epic.key}</span>
                          {epic.display ? <span className="min-w-0 truncate">{epic.display}</span> : null}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="font-medium text-slate-500">Приоритет</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                      {priorities.map((priority) => (
                        <label key={priority.key} className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={draft.priorities.includes(priority.key)}
                            onChange={() =>
                              setDraft((prev) => ({ ...prev, priorities: toggleValue(prev.priorities, priority.key) }))
                            }
                          />
                          {priority.label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="font-medium text-slate-500">Срок</div>
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {DEADLINES.map((item) => (
                        <label key={item.key} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={draft.deadlines.includes(item.key)}
                            onChange={() => setDraft((prev) => ({ ...prev, deadlines: toggleValue(prev.deadlines, item.key) }))}
                          />
                          <span className="h-2 w-2 rounded-full" style={{ background: item.color }} aria-hidden />
                          {item.label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="font-medium text-slate-500">Тип статуса</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                      {STATUS_TYPES.map((item) => (
                        <label key={item.key} className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={draft.statusTypes.includes(item.key)}
                            onChange={() =>
                              setDraft((prev) => ({ ...prev, statusTypes: toggleValue(prev.statusTypes, item.key) }))
                            }
                          />
                          {item.label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <label className="flex items-center gap-1">
                    <span className="font-medium text-slate-500">Задач</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      className="h-5 w-12 rounded border border-slate-200 px-1"
                      value={draft.limit}
                      onChange={(event) => setDraft((prev) => ({ ...prev, limit: Number(event.target.value) }))}
                    />
                  </label>
                  <div>
                    <div className="font-medium text-slate-500">Сортировка</div>
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {draft.sorts.map((sort, sortIndex) => (
                        <div key={sort} className="flex items-center gap-1">
                          <span className="w-3 tabular-nums text-slate-400">{sortIndex + 1}</span>
                          <span className="min-w-0 flex-1">{SORTS.find((item) => item.key === sort)?.label}</span>
                          <button
                            type="button"
                            className="h-4 px-1 text-slate-500 hover:bg-slate-100"
                            onClick={() =>
                              setDraft((prev) => {
                                if (sortIndex === 0) return prev;
                                const next = prev.sorts.slice();
                                [next[sortIndex - 1], next[sortIndex]] = [next[sortIndex], next[sortIndex - 1]];
                                return { ...prev, sorts: next };
                              })
                            }
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="h-4 px-1 text-slate-500 hover:bg-slate-100"
                            onClick={() =>
                              setDraft((prev) => {
                                if (prev.sorts.length <= 1) return prev;
                                return { ...prev, sorts: prev.sorts.filter((item) => item !== sort) };
                              })
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      {SORTS.filter((item) => !draft.sorts.includes(item.key)).map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className="text-left text-sky-700 hover:underline"
                          onClick={() => setDraft((prev) => ({ ...prev, sorts: [...prev.sorts, item.key] }))}
                        >
                          + {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="h-6 rounded bg-sky-700 px-2 text-white hover:bg-sky-800"
                    onClick={applySettings}
                  >
                    Применить
                  </button>
                </div>
              ) : rows.length === 0 ? (
                <div className="flex min-h-0 flex-1 items-center justify-center text-[12px] text-slate-400">Чисто</div>
              ) : (
                <ul className="min-h-0 flex-1 overflow-y-auto px-1 py-0.5">
                  {rows.slice(0, prefs[kind].limit).map((issue) => (
                    <li key={issue.key} className="flex flex-col py-0.5 text-[12px]">
                      <div className="flex h-5 items-center gap-1">
                        <InstantTip
                          text={issue.statusTitle || issue.statusDisplay || issue.statusKey}
                          className="inline-flex h-3 w-1 shrink-0"
                        >
                          <span
                            className="h-full w-full rounded-sm"
                            style={{ background: issue.statusColor || '#94a3b8' }}
                          />
                        </InstantTip>
                        <a
                          href={issue.url}
                          className="shrink-0 font-medium text-sky-700 hover:underline"
                          onClick={(event) => {
                            event.preventDefault();
                            void window.api.openExternal(issue.url);
                          }}
                        >
                          {issue.key}
                        </a>
                        <InstantTip text={issue.summary} className="min-w-0 flex-1 cursor-default">
                          <span className="block cursor-default truncate text-slate-700">{issue.summary}</span>
                        </InstantTip>
                        <button
                          type="button"
                          title="Выбрать задачу"
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          onClick={() => props.onPick(issue)}
                        >
                          <CrosshairIcon className="h-3 w-3" />
                        </button>
                      </div>
                      <WidgetMeta issue={issue} kind={kind} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
