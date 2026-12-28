import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { columnForStatus, issueStatusName, sourceStatusesOf, viewColumns } from '@shared/boardColumns';
import type { BoardColumnConfig, BoardMatrix, Developer, SavedBoard, TrackerIssue } from '@shared/types';
import { resolvePersonDisplayName } from '@shared/personDisplay';
import { issueRoleLabel, trackerUserRef, type IssueRole } from '@shared/rolePick';
import { trackerLastChange } from '@shared/issueChanges';
import { issueSearchParts, textHit } from '@shared/issueSearch';
import { renderMarkdown } from '../markdown';
import { TrackerMarkdown } from './TrackerMarkdown';
import {
  PENDING_COLUMN,
  cellMissingBadges,
  formatDays,
  formatIssueDeadlineTitle,
  isIssueStale,
  issueDeadlineTone,
  issueIsBoardDone,
  issueLastActivityMs,
} from '@shared/columnMeta';
import {
  IconActionButton,
  MissingRoleMark,
  ClockBadge,
  PastSprintBadge,
  PriorityBadge,
  NoteClipboardButton,
  RefreshIcon,
  BellOffIcon,
  CopyIcon,
  ListIcon,
  CheckSquareIcon,
} from './Icons';
import IssuePeopleLines from './IssuePeopleLines';
import { RolePick } from './RolePick';
import { StoryPointsControl } from './StoryPointsControl';
import { StatusFlowButton } from './StatusFlowButton';
import { LoadBar } from './LoadBar';
import { EllipsisTitle, InstantTip } from './InstantTip';
import { EpicFilter, EpicMark, epicOptions } from './EpicFilter';
import { BoardFilterBadge, FILTER_BADGE_GRAY, StatusFilterBadge } from './FilterBadges';
import { MarkdownSurface, type MarkdownHandle } from './MarkdownSurface';
import { QuickComment } from './QuickComment';
import { SummaryHours, SummaryNote } from './SummaryDock';
import type { SummaryColumnTime, SummaryRow } from '@shared/summary';
import { sortIssues, type ListSort } from './ListSort';
import { SUMMARY_TIER_LABEL, SUMMARY_TIER_ORDER, type SummaryTier } from '@shared/summaryBaskets';
import { isAboveNormalPriority, priorityMarkTitle } from '@shared/priority';
import {
  invalidateIssueStories,
  readIssueStory,
  useIssueStoryRevision,
  writeIssueStory,
} from '../issueStoryCache';

type Selection = {
  kind?: 'issues' | 'todos';
  developerId: number | null;
  developerName: string;
  statusKey: string | null;
  issues: TrackerIssue[];
} | null;

type Props = {
  width: number;
  selection: Selection;
  columns: BoardColumnConfig[];
  groupName?: string;
  people?: Developer[];
  boards?: SavedBoard[];
  issueNotes: Record<string, string>;
  issueNoteUpdatedAt?: Record<string, string>;
  currentSprintId?: number | null;
  referenceSprintId?: number | null;
  otherSprintTone?: (sprintId: number) => 'past' | 'next';
  doneStatusKeys?: ReadonlySet<string>;
  finalKeys?: ReadonlySet<string> | null;
  readOnly: boolean;
  onClose: () => void;
  onIssueHover?: (issueKey: string | null) => void;
  onNoteChange: (issueKey: string, note: string) => Promise<void>;
  onIssueRefreshed: (matrix: BoardMatrix) => void;
  onError: (msg: string | null) => void;
  embedded?: boolean;
  listSort: ListSort;
  filterEpoch?: number;
  onShowAll?: () => void;
  onlyWithNote?: boolean;
  onlyMissingPoints?: boolean;
  onlyMissingReviewer?: boolean;
  onlyMissingQa?: boolean;
  onlyTimeWarn?: boolean;
  onlyHighPriority?: boolean;
  onlyOtherSprint?: boolean;
  onlyWithChanges?: boolean;
  changeByKey?: ReadonlyMap<string, { text: string; at: string; seen?: boolean }>;
  onDismissChange?: (issueKey: string) => void;
  expandedKeys?: ReadonlySet<string>;
  onToggleExpand?: (issueKey: string) => void;
  /** Tasks in the selected cell, including done ones hidden by the list filter. */
  cellIssues?: TrackerIssue[];
  /** Same cell before the left-panel filters. */
  unfilteredCellIssues?: TrackerIssue[];
  showDone?: boolean;
  onEnableShowDone?: () => void;
  onResetFilters?: () => void;
  lineMode?: boolean;
  pickedIssueKey?: string | null;
  summaryKeys?: ReadonlySet<string>;
  summaryTiers?: ReadonlyMap<string, SummaryTier>;
  boardLocalId?: number | null;
  hoursPersonId?: number | null;
  hoursPersonRole?: Developer['role'] | null;
  summaryRows?: SummaryRow[];
  onLoadHours?: (issueKey: string) => Promise<SummaryColumnTime[]>;
};

type ListRole = 'assignee' | 'reviewer' | 'qa' | 'author';

const LIST_ROLES: Array<{ id: ListRole; label: string }> = [
  { id: 'assignee', label: 'Исполнитель' },
  { id: 'reviewer', label: 'Ревьюер' },
  { id: 'qa', label: 'Тестировщик' },
  { id: 'author', label: 'Автор' },
];

const UNASSIGNED_ROLE = '__none__';

function roleDisplay(issue: TrackerIssue, role: ListRole): string {
  const raw =
    role === 'assignee'
      ? issue.assigneeDisplay
      : role === 'reviewer'
        ? issue.reviewerDisplay
        : role === 'qa'
          ? issue.qaDisplay
          : issue.authorDisplay;
  return (raw || '').trim();
}

function RoleName(props: {
  role: IssueRole;
  name?: string | null;
  people: Developer[];
  disabled?: boolean;
  busy?: boolean;
  className?: string;
  onChange: (person: Developer | null) => void;
}) {
  const value = (props.name || '').trim();
  const label = issueRoleLabel(props.role);
  return (
    <RolePick
      role={props.role}
      current={value}
      people={props.people}
      disabled={props.disabled}
      busy={props.busy}
      className={`inline-flex w-fit max-w-full min-w-0 justify-self-start ${props.className || ''}`}
      onChange={props.onChange}
    >
      {value ? (
        <InstantTip text={label} className="inline-flex w-fit max-w-full min-w-0">
          <span className="truncate">{value}</span>
        </InstantTip>
      ) : (
        <span className="truncate text-red-300 line-through">{label}</span>
      )}
    </RolePick>
  );
}

function ChangeBadge(props: {
  text: string;
  at: string;
  actor?: string | null;
  rawActor?: string | null;
  seen?: boolean;
  onDismiss: () => void;
  onOpen?: () => void;
  expanded?: boolean;
  inline?: boolean;
}) {
  const seen = Boolean(props.seen);
  const actor = (props.actor || '').trim();
  const raw = (props.rawActor || '').trim();
  let label = props.text;
  for (const name of [actor, raw]) {
    const suffix = name ? ` · ${name}` : '';
    if (suffix && label.endsWith(suffix)) label = label.slice(0, -suffix.length);
  }
  return (
    <div
      className={`flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 text-left text-[10px] ${
        props.inline ? 'relative flex-1' : 'relative max-w-[70%] flex-1'
      } ${
        seen
          ? 'border border-[#e7edf2] bg-white text-slate-400'
          : 'cursor-pointer bg-amber-100 text-amber-950'
      }`}
      onClick={(event) => {
        event.stopPropagation();
        if (seen) return;
        if (props.expanded) props.onDismiss();
        else props.onOpen?.();
      }}
    >
      {!seen && (
        <InstantTip text="Просмотрено" place="top" className="inline-flex shrink-0">
          <button
            type="button"
            className="inline-flex h-3.5 items-center border-r border-amber-300 pr-1 text-amber-950 hover:text-red-600"
            onClick={(event) => {
              event.stopPropagation();
              props.onDismiss();
            }}
          >
            <BellOffIcon className="h-3 w-3" />
          </button>
        </InstantTip>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {actor && <span className="ml-auto max-w-[40%] shrink-0 truncate">{actor}</span>}
      <span className={`shrink-0 tabular-nums ${seen ? 'text-slate-400' : 'text-amber-900/70'}`}>
        {formatChangeAt(props.at)}
      </span>
    </div>
  );
}

export default function IssuePanel(props: Props) {
  const { selection, columns, readOnly, width } = props;
  const viewedColumns = useMemo(() => viewColumns(columns), [columns]);
  const colorByStatus = useMemo(() => {
    const colors: Record<string, string> = {};
    for (const column of viewedColumns) {
      colors[column.statusKey] = column.color;
      for (const status of sourceStatusesOf(column)) colors[status.key] = column.color;
    }
    return colors;
  }, [viewedColumns]);
  const colByStatus = useMemo(() => {
    const map: Record<string, BoardColumnConfig> = {};
    for (const column of viewedColumns) {
      map[column.statusKey] = column;
      for (const status of sourceStatusesOf(column)) map[status.key] = column;
    }
    return map;
  }, [viewedColumns]);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const noteSurface = useRef<MarkdownHandle>(null);
  const inlineNoteRef = useRef<MarkdownHandle>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [linkDraft, setLinkDraft] = useState<number[]>([]);
  const [people, setPeople] = useState<Developer[]>([]);
  const [links, setLinks] = useState<Record<string, number[]>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [epicKey, setEpicKey] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<ListRole | null>(null);
  const [personFilter, setPersonFilter] = useState<string | null>(null);

  useEffect(() => {
    setMenuKey(null);
    setMenuPos(null);
    setDraft('');
    setLinkDraft([]);
    setSearch('');
    setEpicKey(null);
    setRoleFilter(null);
    setPersonFilter(null);
  }, [selection?.developerId, selection?.statusKey]);

  useEffect(() => {
    setSearch('');
    setEpicKey(null);
    setRoleFilter(null);
    setPersonFilter(null);
  }, [props.filterEpoch]);

  useEffect(() => {
    void window.api.listDevelopers().then(setPeople).catch(() => undefined);
    void window.api.listIssueNoteLinks().then(setLinks).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onDoc = () => {
      setMenuKey(null);
      setMenuPos(null);
    };
    window.addEventListener('click', onDoc);
    return () => window.removeEventListener('click', onDoc);
  }, []);

  const listedIssues = useMemo(() => {
    if (!selection) return [];
    const q = search.trim().toLowerCase();
    let matched = selection.issues;
    if (props.onlyWithNote) {
      matched = matched.filter((issue) => Boolean(props.issueNotes[issue.key]?.trim()));
    }
    if (props.onlyMissingPoints) {
      matched = matched.filter((issue) => issue.storyPoints === null);
    }
    if (props.onlyMissingReviewer) {
      matched = matched.filter((issue) => !issue.reviewerDisplay?.trim());
    }
    if (props.onlyMissingQa) {
      matched = matched.filter((issue) => !issue.qaDisplay?.trim());
    }
    if (props.onlyTimeWarn) {
      matched = matched.filter(
        (issue) => !issueIsBoardDone(issue, props.doneStatusKeys, props.finalKeys) && issueDeadlineTone(issue) != null,
      );
    }
    if (props.onlyHighPriority) {
      matched = matched.filter((issue) => isAboveNormalPriority(issue));
    }
    if (props.onlyOtherSprint) {
      matched = matched.filter(
        (issue) =>
          !issueIsBoardDone(issue, props.doneStatusKeys, props.finalKeys) &&
          issue.sprintId != null &&
          issue.sprintId !== (props.referenceSprintId ?? props.currentSprintId),
      );
    }
    if (props.onlyWithChanges) {
      matched = matched.filter((issue) => props.changeByKey?.get(issue.key)?.seen === false);
    }
    if (q) {
      matched = matched.filter((issue) =>
        textHit(q, issueSearchParts(issue, props.people?.length ? props.people : people, props.boards || [])),
      );
    }
    return matched;
  }, [
    selection,
    search,
    props.onlyWithNote,
    props.onlyMissingPoints,
    props.onlyMissingReviewer,
    props.onlyMissingQa,
    props.onlyTimeWarn,
    props.onlyHighPriority,
    props.onlyOtherSprint,
    props.onlyWithChanges,
    props.changeByKey,
    props.doneStatusKeys,
    props.currentSprintId,
    props.referenceSprintId,
    props.issueNotes,
    props.people,
    props.boards,
    people,
  ]);
  const epicChoices = useMemo(() => epicOptions(listedIssues), [listedIssues]);
  useEffect(() => {
    if (epicKey && !epicChoices.some((item) => item.key === epicKey)) setEpicKey(null);
  }, [epicKey, epicChoices]);
  const filteredIssues = useMemo(() => {
    const matched = epicKey ? listedIssues.filter((issue) => issue.epicKey === epicKey) : listedIssues;
    const sorted = sortIssues(matched, props.listSort, (issue) => issue.createdAt);
    if (!props.summaryTiers) return sorted;
    return [...sorted].sort((a, b) => {
      const left = SUMMARY_TIER_ORDER[props.summaryTiers?.get(a.key) || 'low'];
      const right = SUMMARY_TIER_ORDER[props.summaryTiers?.get(b.key) || 'low'];
      return left - right;
    });
  }, [listedIssues, epicKey, props.listSort, props.summaryTiers]);
  const personBadges = useMemo(() => {
    if (!roleFilter) return [];
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const issue of filteredIssues) {
      const name = roleDisplay(issue, roleFilter);
      if (!name) unassigned += 1;
      else counts.set(name, (counts.get(name) || 0) + 1);
    }
    const badges = [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'ru'))
      .map(([label, count]) => ({ key: label, label, count }));
    if (unassigned > 0) badges.push({ key: UNASSIGNED_ROLE, label: 'Не назначено', count: unassigned });
    return badges;
  }, [filteredIssues, roleFilter]);
  useEffect(() => {
    if (personFilter && !personBadges.some((badge) => badge.key === personFilter)) setPersonFilter(null);
  }, [personBadges, personFilter]);
  const shownIssues = useMemo(() => {
    if (!roleFilter || !personFilter) return filteredIssues;
    return filteredIssues.filter((issue) => {
      const name = roleDisplay(issue, roleFilter);
      return personFilter === UNASSIGNED_ROLE ? !name : name === personFilter;
    });
  }, [filteredIssues, roleFilter, personFilter]);
  const [paintCount, setPaintCount] = useState(40);
  const paintKey = `${selection?.developerId ?? ''}|${selection?.statusKey ?? ''}|${shownIssues.length}|${search}|${epicKey ?? ''}|${roleFilter ?? ''}|${personFilter ?? ''}|${props.listSort ?? ''}`;
  useEffect(() => {
    setPaintCount(40);
  }, [paintKey]);
  useEffect(() => {
    if (paintCount >= shownIssues.length) return;
    const id = window.setTimeout(() => {
      setPaintCount((count) => Math.min(shownIssues.length, count + 60));
    }, 0);
    return () => window.clearTimeout(id);
  }, [paintCount, paintKey, shownIssues.length]);
  const paintedIssues = shownIssues.slice(0, paintCount);

  const frameClass = props.embedded
    ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-white'
    : 'flex min-h-0 max-h-full w-full flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white';

  if (!selection) {
    return (
      <aside
        style={props.embedded ? undefined : { width }}
        className={
          props.embedded
            ? 'flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden bg-white p-4 text-center text-xs text-slate-500'
            : 'flex min-h-0 max-h-full w-full flex-1 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500'
        }
      >
        <p>Кликните по цифре в таблице, чтобы увидеть задачи.</p>
        {props.onShowAll && (
          <button
            type="button"
            className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-sky-800 hover:bg-sky-50"
            onClick={props.onShowAll}
          >
            Все задачи
          </button>
        )}
      </aside>
    );
  }

  const cellIssues = props.cellIssues ?? selection.issues;
  const unfilteredCellIssues = props.unfilteredCellIssues ?? cellIssues;
  const hiddenByListFilters = selection.issues.length > 0 && filteredIssues.length === 0;
  const hiddenByLeftFilters =
    filteredIssues.length === 0 && unfilteredCellIssues.length > cellIssues.length;
  const hiddenByFilters = hiddenByListFilters || hiddenByLeftFilters;
  const onlyDoneHidden =
    !hiddenByFilters &&
    filteredIssues.length === 0 &&
    props.showDone === false &&
    cellIssues.length > 0 &&
    cellIssues.every((issue) => issueIsBoardDone(issue, props.doneStatusKeys, props.finalKeys));
  const listNotice = onlyDoneHidden || hiddenByFilters || selection.issues.length === 0;

  async function saveNote(issueKey: string) {
    const text = (noteSurface.current?.read() ?? draft).replace(/\s+$/, '');
    await props.onNoteChange(issueKey, text);
    const saved = await window.api.setIssueNoteLinks(issueKey, linkDraft);
    setLinks((prev) => ({ ...prev, [issueKey]: saved }));
    setMenuKey(null);
    setMenuPos(null);
  }

  async function clearNote(issueKey: string) {
    setDraft('');
    setLinkDraft([]);
    await props.onNoteChange(issueKey, '');
    const saved = await window.api.setIssueNoteLinks(issueKey, []);
    setLinks((prev) => ({ ...prev, [issueKey]: saved }));
    setMenuKey(null);
    setMenuPos(null);
  }

  async function assignPoints(issueKey: string, points: number | null) {
    if (props.readOnly) return;
    props.onError(null);
    const matrix = await window.api.setStoryPoints(issueKey, points);
    invalidateIssueStories(issueKey);
    props.onIssueRefreshed(matrix);
  }

  async function assignRole(issueKey: string, role: IssueRole, person: Developer | null) {
    if (props.readOnly) return;
    const login = person ? trackerUserRef(person) : null;
    if (person && !login) {
      props.onError('У участника нет логина Трекера.');
      return;
    }
    setBusyKey(issueKey);
    props.onError(null);
    try {
      const matrix = await window.api.setIssueRole(issueKey, role, login);
      invalidateIssueStories(issueKey);
      props.onIssueRefreshed(matrix);
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey(null);
    }
  }

  async function refreshFromTracker(issueKey: string) {
    setBusyKey(issueKey);
    props.onError(null);
    try {
      const matrix = await window.api.refreshIssue(issueKey);
      invalidateIssueStories(issueKey);
      props.onIssueRefreshed(matrix);
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <aside style={props.embedded ? undefined : { width }} className={frameClass}>
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-100 px-2 py-1.5">
        <button
          type="button"
          title="Закрыть"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          onClick={props.onClose}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className="min-w-0 truncate">
            <span className="font-semibold text-sm text-slate-900">{selection.developerName}</span>
            <span className="text-[11px] text-slate-500">
              {' · '}
              {selection.statusKey == null
                ? 'TOTAL'
                : selection.statusKey === PENDING_COLUMN
                  ? 'FLOW'
                  : selection.statusKey.startsWith('group:')
                    ? props.groupName || selection.statusKey
                    : columns.find((c) => c.statusKey === selection.statusKey)?.alias ||
                      selection.statusKey}
              {' · '}
            </span>
            <span className="text-[11px] font-semibold text-slate-900">{shownIssues.length}</span>
          </div>
          <CopyIssueKeysButton issues={shownIssues} />
          <CopyStatusListButton issues={shownIssues} columns={viewedColumns} />
        </div>
        <div className="flex h-6 min-w-0 max-w-[10rem] items-center">
          <EpicFilter options={epicChoices} selected={epicKey} onSelect={setEpicKey} />
        </div>
        <input
          type="search"
          className="h-6 w-36 shrink-0 rounded border border-slate-300 bg-white px-2 text-xs"
          placeholder="Поиск по ключу"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {filteredIssues.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1 border-b border-slate-200 px-2 py-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {LIST_ROLES.map((role) => (
              <BoardFilterBadge
                key={role.id}
                label={role.label}
                color={FILTER_BADGE_GRAY}
                selected={roleFilter === role.id}
                onToggle={() => {
                  setRoleFilter((current) => (current === role.id ? null : role.id));
                  setPersonFilter(null);
                }}
              />
            ))}
          </div>
          {roleFilter && personBadges.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {personBadges.map((badge) => (
                <StatusFilterBadge
                  key={badge.key}
                  label={badge.label}
                  count={badge.count}
                  color={FILTER_BADGE_GRAY}
                  selected={personFilter === badge.key}
                  onToggle={() => setPersonFilter((current) => (current === badge.key ? null : badge.key))}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <div
        className={
          listNotice
            ? 'flex min-h-0 flex-1 items-center justify-center p-4 text-center text-[13px]'
            : 'min-h-0 flex-1 space-y-1 overflow-auto p-2 text-[13px]'
        }
      >
        {listNotice && selection.issues.length === 0 && !onlyDoneHidden && !hiddenByFilters && (
          <p className="text-slate-500">В этой ячейке нет задач</p>
        )}
        {onlyDoneHidden && (
          <div className="flex max-w-sm flex-col items-center gap-2 text-slate-600">
            <p>В ячейке только готовые задачи. Включите их отображение.</p>
            <button
              type="button"
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-sky-800 hover:bg-sky-50"
              onClick={props.onEnableShowDone}
            >
              Показать готовые
            </button>
          </div>
        )}
        {hiddenByFilters && (
          <div className="flex max-w-sm flex-col items-center gap-2 text-slate-600">
            <p>Задачи скрыты выбранными фильтрами.</p>
            <button
              type="button"
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-sky-800 hover:bg-sky-50"
              onClick={() => {
                setSearch('');
                setEpicKey(null);
                setRoleFilter(null);
                setPersonFilter(null);
                props.onResetFilters?.();
              }}
            >
              Сбросить фильтры
            </button>
          </div>
        )}
        {!listNotice && paintedIssues.map((issue, index) => {
          const color = colorByStatus[issue.statusKey] || '#64748b';
          const tier = props.summaryTiers?.get(issue.key);
          const prevTier = index > 0 ? props.summaryTiers?.get(paintedIssues[index - 1].key) : undefined;
          const tierHead =
            tier && tier !== prevTier ? (
              <div className="px-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {SUMMARY_TIER_LABEL[tier]}
              </div>
            ) : null;
          const col = colByStatus[issue.statusKey];
          const note = props.issueNotes[issue.key] || '';
          const hasNote = Boolean(note.trim());
          const noteUpdatedAt = props.issueNoteUpdatedAt?.[issue.key];
          const badges = cellMissingBadges([issue], col || {
            alias: '',
            statusKey: issue.statusKey,
            statusDisplay: issue.statusDisplay,
          });
          const done = issueIsBoardDone(issue, props.doneStatusKeys, props.finalKeys);
          const timeWarn = done ? null : issueDeadlineTone(issue);
          const otherSprint =
            !done &&
            issue.sprintId != null &&
            issue.sprintId !== (props.referenceSprintId ?? props.currentSprintId);
          const sprintTone =
            otherSprint && issue.sprintId != null
              ? props.otherSprintTone?.(issue.sprintId) ?? 'next'
              : null;
          const isMenuOpen = menuKey === issue.key;
          const expanded = props.expandedKeys?.has(issue.key) ?? false;
          const editingInlineNote = expanded && menuKey === issue.key;
          const openNote = (e: MouseEvent<Element>) => {
            e.stopPropagation();
            if (expanded) {
              if (editingInlineNote) {
                const text = (inlineNoteRef.current?.read() ?? draft).replace(/\s+$/, '');
                void props.onNoteChange(issue.key, text);
                setMenuKey(null);
                setMenuPos(null);
                return;
              }
              setDraft(note);
              setMenuKey(issue.key);
              setMenuPos(null);
              return;
            }
            if (isMenuOpen) {
              const text = (noteSurface.current?.read() ?? draft).replace(/\s+$/, '');
              if (!text.trim()) {
                setMenuKey(null);
                setMenuPos(null);
                return;
              }
              void saveNote(issue.key);
              return;
            }
            setDraft(note);
            setLinkDraft(links[issue.key] || []);
            setMenuKey(issue.key);
            const r = e.currentTarget.getBoundingClientRect();
            setMenuPos({
              top: r.bottom + 4,
              left: Math.max(8, r.right - 420),
            });
          };
          const marks = (
            <>
              {isAboveNormalPriority(issue) && (
                <InstantTip text={priorityMarkTitle(issue.priorityDisplay)}>
                  <PriorityBadge />
                </InstantTip>
              )}
              {badges.missingTester && (
                <MissingRoleMark kind="tester" tone={badges.testerTone} title="Нет тестировщика" />
              )}
              {badges.missingReviewer && (
                <MissingRoleMark kind="reviewer" tone={badges.reviewerTone} title="Нет ревьюера" />
              )}
              {timeWarn && <ClockBadge size="sm" tone={timeWarn} title={formatIssueDeadlineTitle(issue, timeWarn)} />}
              {sprintTone && (
                <PastSprintBadge
                  size="sm"
                  tone={sprintTone}
                  title={sprintToneTitle(sprintTone, issue.sprintName)}
                />
              )}
            </>
          );
          const refreshButton = !readOnly && (
            <IconActionButton
              tone="muted"
              size="sm"
              title="Обновить из Трекера"
              disabled={busyKey === issue.key}
              onClick={(e) => {
                e.stopPropagation();
                void refreshFromTracker(issue.key);
              }}
            >
              <RefreshIcon className="h-3.5 w-3.5" />
            </IconActionButton>
          );
          const traitButtons = !readOnly && (
            <NoteClipboardButton hasNote={hasNote} onClick={openNote} />
          );
          const toggleExpand = (e: MouseEvent<HTMLElement>) => {
            const target = e.target as HTMLElement;
            if (target.closest('a,button,textarea,input')) return;
            props.onToggleExpand?.(issue.key);
          };
          const notePopup = !expanded && isMenuOpen && menuPos && (
            <NoteEditorPopup
              pos={menuPos}
              surfaceRef={noteSurface}
              draftKey={issue.key}
              draft={draft}
              people={people}
              linkedIds={linkDraft}
              onDraftChange={setDraft}
              onLinkedChange={setLinkDraft}
              onSave={() => void saveNote(issue.key)}
              onClear={() => void clearNote(issue.key)}
              onClose={() => {
                setMenuKey(null);
                setMenuPos(null);
              }}
            />
          );

          const linkedNames = (links[issue.key] || [])
            .map((id) => people.find((person) => person.id === id)?.displayName)
            .filter((name): name is string => Boolean(name));
          const change = props.changeByKey?.get(issue.key);
          const freshChange = change && change.seen === false ? change : null;
          const shownChange = change || trackerLastChange(issue);
          const dueLabel = deadlineLabel(issue);
          const idleLabel = staleDaysLabel(issue);
          const acknowledge = () => {
            if (!freshChange) return;
            props.onDismissChange?.(issue.key);
          };
          const openFromBadge = () => {
            if (!expanded) props.onToggleExpand?.(issue.key);
          };
          const header = (
            <div
              className="flex cursor-pointer items-center gap-1.5 bg-slate-100 px-2 py-1 hover:bg-slate-200"
              onClick={toggleExpand}
            >
              <EpicMark
                epicKey={issue.epicKey}
                epicDisplay={issue.epicDisplay}
                onPick={(key) => setEpicKey(key)}
              />
              <StatusFlowButton
                issueKey={issue.key}
                statusKey={issue.statusKey}
                color={color}
                name={issueStatusName(issue, col)}
                disabled={readOnly}
                colorFor={(key) => colorByStatus[key] || '#94a3b8'}
                onApplied={(matrix) => {
                  invalidateIssueStories(issue.key);
                  props.onIssueRefreshed(matrix);
                }}
                onError={props.onError}
              />
              <span className="inline-flex shrink-0 items-baseline">
                <a
                  href={issue.url}
                  className="font-medium text-sky-700 hover:underline"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void window.api.openExternal(issue.url);
                  }}
                >
                  {issue.key}
                </a>
                <span className="text-black">:</span>
              </span>
              <EllipsisTitle className="min-w-0 truncate text-black" text={issue.summary} />
              <CopyIssueButton issueKey={issue.key} url={issue.url} summary={issue.summary} />
              <span className="min-w-0 flex-1" />
              <div className="flex shrink-0 items-center gap-1">
                {marks}
                <StoryPointsControl
                  value={issue.storyPoints}
                  disabled={readOnly}
                  onApply={(points) => assignPoints(issue.key, points)}
                  onError={props.onError}
                />
                {traitButtons}
                {refreshButton}
              </div>
            </div>
          );
          if (!expanded) {
            return (
              <div key={issue.key}>
              {tierHead}
              <div
                className={`overflow-hidden rounded border ${
                  props.pickedIssueKey === issue.key
                    ? 'border-sky-600 ring-1 ring-sky-400'
                    : props.summaryKeys?.has(issue.key)
                      ? 'border-amber-400'
                      : 'border-slate-200'
                }`}
                onMouseEnter={() => props.onIssueHover?.(issue.key)}
                onMouseLeave={() => props.onIssueHover?.(null)}
              >
                {header}
                {!props.lineMode && (
                <div className="mt-0.5 grid grid-cols-2 gap-2 px-2 pb-1 text-[11px] text-slate-500">
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1">
                    <RoleName
                      role="assignee"
                      name={issue.assigneeDisplay}
                      people={people}
                      disabled={props.readOnly}
                      busy={busyKey === issue.key}
                      onChange={(person) => void assignRole(issue.key, 'assignee', person)}
                    />
                    <span className="text-slate-300" aria-hidden>·</span>
                    <RoleName
                      role="reviewer"
                      name={issue.reviewerDisplay}
                      people={people}
                      disabled={props.readOnly}
                      busy={busyKey === issue.key}
                      onChange={(person) => void assignRole(issue.key, 'reviewer', person)}
                    />
                    <span className="text-slate-300" aria-hidden>·</span>
                    <RoleName
                      role="qa"
                      name={issue.qaDisplay}
                      people={people}
                      disabled={props.readOnly}
                      busy={busyKey === issue.key}
                      onChange={(person) => void assignRole(issue.key, 'qa', person)}
                    />
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5">
                    {shownChange ? (
                      <ChangeBadge
                        inline
                        text={shownChange.text}
                        at={shownChange.at}
                        actor={resolvePersonDisplayName(issue.updatedByMatchKeys, issue.updatedByDisplay, people) || ''}
                        rawActor={issue.updatedByDisplay}
                        seen={!freshChange}
                        onDismiss={acknowledge}
                        onOpen={openFromBadge}
                      />
                    ) : (
                      <span className="min-w-0 flex-1" />
                    )}
                    <span className="ml-auto shrink-0">{createdLabel(issue)}</span>
                  </div>
                </div>
                )}
                {notePopup}
              </div>
              </div>
            );
          }

          return (
            <div key={issue.key}>
            {tierHead}
            <div
              className={`overflow-hidden rounded-md border ${
                props.pickedIssueKey === issue.key
                  ? 'border-sky-600 ring-1 ring-sky-400'
                  : props.summaryKeys?.has(issue.key)
                    ? 'border-amber-400'
                    : 'border-slate-200'
              }`}
              onMouseEnter={() => props.onIssueHover?.(issue.key)}
              onMouseLeave={() => props.onIssueHover?.(null)}
            >
              {header}
              <div className="px-2 py-1.5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 leading-snug">
                    <IssuePeopleLines
                      issue={issue}
                      people={people}
                      disabled={props.readOnly}
                      busy={busyKey === issue.key}
                      onChange={(role, person) => void assignRole(issue.key, role, person)}
                    />
                  </div>
                  <div className="max-w-[40%] shrink-0 self-center px-1 text-center">
                    <div className="text-[1.5em] font-bold leading-tight text-slate-800">
                      {issueStatusName(issue, col)}
                    </div>
                    {issue.daysInStatus != null && (
                      <div className="mt-0.5 text-[10px] font-normal leading-tight text-slate-500">
                        {issue.daysInStatus === 0 ? 'сегодня' : formatDays(issue.daysInStatus)}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 text-right text-[10px] leading-snug text-slate-500">
                    <div>Создано: {createdLabel(issue) || '—'}</div>
                    {dueLabel && (
                      <div className={issueDeadlineTone(issue) === 'overdue' ? 'text-red-600' : ''}>
                        Срок: {dueLabel}
                      </div>
                    )}
                    {idleLabel && <div>Без активности: {idleLabel}</div>}
                  </div>
                </div>
                {shownChange && (
                  <div className="mt-1.5">
                    <ChangeBadge
                      inline
                      text={shownChange.text}
                      at={shownChange.at}
                      actor={resolvePersonDisplayName(issue.updatedByMatchKeys, issue.updatedByDisplay, people) || ''}
                      rawActor={issue.updatedByDisplay}
                      seen={!freshChange}
                      expanded
                      onDismiss={acknowledge}
                      onOpen={openFromBadge}
                    />
                  </div>
                )}
                <IssueStory
                  issueKey={issue.key}
                  issue={issue}
                  readOnly={props.readOnly}
                  columns={props.columns}
                  boardLocalId={props.boardLocalId ?? null}
                  personId={props.hoursPersonId ?? null}
                  personRole={props.hoursPersonRole ?? null}
                  sprints={
                    props.summaryRows?.find((row) => row.key === issue.key)?.sprints ||
                    (issue.sprintName ? [issue.sprintName] : [])
                  }
                  onLoadHours={props.onLoadHours}
                />
              </div>
              {(editingInlineNote || hasNote) && (
                <SummaryNote
                  ref={inlineNoteRef}
                  note={note}
                  editing={editingInlineNote}
                  onEdit={() => {
                    setDraft(note);
                    setMenuKey(issue.key);
                  }}
                  onSave={(body) => {
                    void props.onNoteChange(issue.key, body);
                    setMenuKey(null);
                  }}
                />
              )}
              {linkedNames.length > 0 && (
                <div className="px-2 pb-1 text-[10px] text-slate-500">{linkedNames.join(', ')}</div>
              )}
              {notePopup}
            </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function IssueStory(props: {
  issueKey: string;
  issue: TrackerIssue;
  readOnly?: boolean;
  columns: BoardColumnConfig[];
  boardLocalId: number | null;
  personId: number | null;
  personRole: Developer['role'] | null;
  sprints: string[];
  onLoadHours?: (issueKey: string) => Promise<SummaryColumnTime[]>;
}) {
  const storyRev = useIssueStoryRevision();
  const [story, setStory] = useState(() => readIssueStory(props.issueKey));
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [part, setPart] = useState<'description' | 'comment' | 'stats' | null>(null);
  const [hours, setHours] = useState<SummaryColumnTime[] | null>(null);
  useEffect(() => {
    setPart(null);
    setFailed(false);
    setStory(readIssueStory(props.issueKey));
  }, [props.issueKey]);
  useEffect(() => {
    setStory(readIssueStory(props.issueKey));
  }, [props.issueKey, storyRev]);
  async function toggle(next: 'description' | 'comment' | 'stats') {
    if (part === next) {
      setPart(null);
      return;
    }
    setPart(next);
    if (next === 'stats') {
      if (hours || !props.onLoadHours) return;
      setBusy(true);
      setFailed(false);
      try {
        setHours(await props.onLoadHours(props.issueKey));
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
      return;
    }
    const cached = readIssueStory(props.issueKey);
    if (cached) {
      setStory(cached);
      setFailed(false);
      return;
    }
    if (story || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const loaded = await window.api.getIssueStory(props.issueKey);
      writeIssueStory(props.issueKey, loaded);
      setStory(loaded);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const buttonClass = (active: boolean) =>
    `rounded border px-1.5 py-0.5 text-[10px] ${active ? 'border-slate-400 bg-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'}`;
  return (
    <div className="mt-2 text-[11px] leading-snug text-slate-700">
      <div className="flex justify-center gap-1">
        <button type="button" className={buttonClass(part === 'description')} onClick={() => void toggle('description')}>
          Описание
        </button>
        <button type="button" className={buttonClass(part === 'comment')} onClick={() => void toggle('comment')}>
          Последний комментарий
        </button>
        <button type="button" className={buttonClass(part === 'stats')} onClick={() => void toggle('stats')}>
          Статистика
        </button>
      </div>
      {busy && part && (
        <div className="mt-2">
          <LoadBar
            label={
              part === 'description'
                ? 'Загрузка описания…'
                : part === 'comment'
                  ? 'Загрузка последнего комментария…'
                  : 'Загрузка статистики…'
            }
          />
        </div>
      )}
      {failed && part && <div className="mt-1 text-center text-slate-400">Не загрузилось</div>}
      {story && part === 'description' && (
        <div className="mt-2">
          {story.description ? (
            <TrackerMarkdown issueKey={props.issueKey} text={story.description} />
          ) : (
            <div className="text-slate-400">Нет описания</div>
          )}
        </div>
      )}
      {story && part === 'comment' && (
        <div className="mt-2 overflow-hidden rounded border border-amber-200/80 bg-[#fffbeb] px-2 py-1.5">
          {story.commentText ? (
            <>
              {(story.commentAuthor || story.commentAt) && (
                <div className="text-[10px] text-slate-500">
                  {[story.commentAuthor, story.commentAt ? new Date(story.commentAt).toLocaleString('ru-RU') : '']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              {story.commentUrl && (
                <a
                  href={story.commentUrl}
                  className="text-[10px] text-sky-700 hover:underline"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void window.api.openExternal(story.commentUrl);
                  }}
                >
                  Открыть в Трекере
                </a>
              )}
              <TrackerMarkdown
                issueKey={props.issueKey}
                text={story.commentText}
                attachments={story.commentAttachments}
              />
            </>
          ) : (
            <div className="text-slate-400">Нет комментария</div>
          )}
          {!props.readOnly && <QuickComment issueKey={props.issueKey} />}
        </div>
      )}
      {part === 'stats' && hours && (
        <SummaryHours
          row={{
            key: props.issue.key,
            summary: props.issue.summary,
            url: props.issue.url,
            assignee: props.issue.assigneeDisplay || '',
            reviewer: props.issue.reviewerDisplay || '',
            qa: props.issue.qaDisplay || '',
            author: props.issue.authorDisplay || '',
            createdAt: props.issue.createdAt || null,
            finalStatusAt: null,
            receivedAt: null,
            receivedStatus: '',
            receivedSprint: '',
            currentSprint: props.issue.sprintName || '',
            currentStatus: props.issue.statusDisplay,
            currentStatusAt: props.issue.statusStartTime,
            commentCount: 0,
            firstCommentAt: null,
            lastCommentAt: props.issue.lastCommentUpdatedAt,
            statusKey: props.issue.statusKey,
            boardLocalId: props.boardLocalId,
            columns: hours,
            hoursLoaded: true,
            shuffles: [],
            emphasizeTesting: false,
            emphasizeWork: false,
            emphasizeReview: false,
          }}
          personId={props.personId}
          personRole={props.personRole}
          columns={props.columns}
        />
      )}
      {props.sprints.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {props.sprints.map((sprint) => (
            <span key={sprint} className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-600">
              {sprint}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function useCopiedFlash(ms = 900): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current);
    },
    [],
  );
  function flash() {
    setCopied(true);
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), ms);
  }
  return [copied, flash];
}

function issueKeyParts(key: string): { name: string; number: number } {
  const dash = key.lastIndexOf('-');
  const name = dash > 0 ? key.slice(0, dash) : key;
  const number = dash > 0 ? Number(key.slice(dash + 1)) : Number.NaN;
  return { name, number: Number.isFinite(number) ? number : 0 };
}

function compareIssueKeys(a: string, b: string): number {
  const left = issueKeyParts(a);
  const right = issueKeyParts(b);
  const byName = left.name.localeCompare(right.name, 'en', { sensitivity: 'base' });
  if (byName) return byName;
  return left.number - right.number || a.localeCompare(b, 'en');
}

function headerCopyClass(copied: boolean, empty: boolean): string {
  return `inline-flex h-6 w-6 items-center justify-center rounded ${
    copied
      ? 'text-emerald-600'
      : empty
        ? 'cursor-default text-slate-300'
        : 'text-slate-500 hover:bg-slate-200 hover:text-slate-700'
  }`;
}

function CopyIssueKeysButton(props: { issues: readonly { key: string }[] }) {
  const [copied, flash] = useCopiedFlash(1000);
  const empty = props.issues.length === 0;
  return (
    <InstantTip text="Скопировать номера задач" className="inline-flex shrink-0">
      <button
        type="button"
        disabled={empty}
        className={headerCopyClass(copied, empty)}
        onClick={() => {
          if (empty) return;
          const line = props.issues
            .map((issue) => issue.key)
            .sort(compareIssueKeys)
            .join(' ');
          void navigator.clipboard.writeText(line).then(
            () => flash(),
            () => undefined,
          );
        }}
      >
        {copied ? <CheckSquareIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
      </button>
    </InstantTip>
  );
}

function statusHeading(name: string): string {
  return name.trim().toLocaleUpperCase('ru');
}

function statusListClipboard(
  issues: readonly TrackerIssue[],
  columns: BoardColumnConfig[],
): { plain: string; html: string } {
  const rankOf = new Map<string, number>();
  let nextRank = 0;
  for (const column of columns) {
    for (const status of sourceStatusesOf(column)) {
      if (!rankOf.has(status.key)) rankOf.set(status.key, nextRank++);
    }
  }
  const groups = new Map<string, { rank: number; lines: TrackerIssue[] }>();
  let unknownRank = nextRank;
  for (const issue of issues) {
    const label = statusHeading(issueStatusName(issue, columnForStatus(columns, issue.statusKey)));
    const known = rankOf.get(issue.statusKey);
    const group = groups.get(label);
    if (!group) {
      groups.set(label, { rank: known ?? unknownRank++, lines: [issue] });
      continue;
    }
    if (known != null && known < group.rank) group.rank = known;
    group.lines.push(issue);
  }
  const ordered = [...groups.entries()].sort(
    (left, right) => left[1].rank - right[1].rank || left[0].localeCompare(right[0], 'ru'),
  );
  const plain = ordered
    .map(([label, group]) =>
      [`${label}:`, ...group.lines.map((issue) => `${issue.key}: ${issue.summary}`)].join('\n'),
    )
    .join('\n\n');
  const html = ordered
    .map(([label, group]) =>
      [
        `${escapeHtml(label)}:`,
        ...group.lines.map((issue) => linkedIssueHtml(issue.key, issue.url, issue.summary)),
      ].join('<br>'),
    )
    .join('<br><br>');
  return { plain, html };
}

function CopyStatusListButton(props: { issues: readonly TrackerIssue[]; columns: BoardColumnConfig[] }) {
  const [copied, flash] = useCopiedFlash(1000);
  const empty = props.issues.length === 0;
  return (
    <InstantTip text="Скопировать список по статусам" className="inline-flex shrink-0">
      <button
        type="button"
        disabled={empty}
        className={headerCopyClass(copied, empty)}
        onClick={() => {
          if (empty) return;
          const { plain, html } = statusListClipboard(props.issues, props.columns);
          void copyRichText(plain, html).then((ok) => {
            if (ok) flash();
          });
        }}
      >
        {copied ? <CheckSquareIcon className="h-3.5 w-3.5" /> : <ListIcon className="h-3.5 w-3.5" />}
      </button>
    </InstantTip>
  );
}

export function CopyIssueButton(props: { issueKey: string; url: string; summary: string }) {
  const [copied, flash] = useCopiedFlash();
  return (
    <button
      type="button"
      title="Скопировать номер и название"
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-white ${
        copied ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-700'
      }`}
      onClick={(event) => {
        event.stopPropagation();
        void copyIssueLink(props.issueKey, props.url, props.summary).then((ok) => {
          if (ok) flash();
        });
      }}
    >
      {copied ? <CheckSquareIcon className="h-3 w-3" /> : <CopyIcon className="h-3 w-3" />}
    </button>
  );
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

function linkedIssueHtml(issueKey: string, url: string, summary: string): string {
  return `<a href="${escapeAttr(url)}">${escapeHtml(issueKey)}</a>: ${escapeHtml(summary)}`;
}

async function copyRichText(plain: string, html: string): Promise<boolean> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(plain);
      return true;
    } catch {
      return false;
    }
  }
}

async function copyIssueLink(issueKey: string, url: string, summary: string): Promise<boolean> {
  return copyRichText(`${issueKey}: ${summary}`, linkedIssueHtml(issueKey, url, summary));
}

function formatChangeAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.toLocaleDateString('ru-RU')} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function createdLabel(issue: TrackerIssue): string {
  if (!issue.createdAt) return '';
  const date = new Date(issue.createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ru-RU');
}

function deadlineLabel(issue: TrackerIssue): string {
  if (!issue.deadline) return '';
  return issue.deadline.slice(0, 10).split('-').reverse().join('.');
}

function staleDaysLabel(issue: TrackerIssue): string {
  if (!isIssueStale(issue)) return '';
  const last = issueLastActivityMs(issue);
  if (last == null) return '';
  return formatDays(Math.max(0, Math.floor((Date.now() - last) / (24 * 60 * 60 * 1000))));
}

export function NoteEditorPopup(props: {
  pos: { top: number; left: number };
  draft: string;
  draftKey?: string;
  surfaceRef?: Ref<MarkdownHandle>;
  people?: Developer[];
  linkedIds?: number[];
  onDraftChange: (v: string) => void;
  onLinkedChange?: (ids: number[]) => void;
  onSave: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(props.pos);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let left = props.pos.left;
    let top = props.pos.top;
    if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
    if (top + rect.height > window.innerHeight - 8) {
      top = Math.max(8, props.pos.top - rect.height - 8);
    }
    if (left < 8) left = 8;
    setPos({ top, left });
  }, [props.pos]);

  return createPortal(
    <div
      ref={ref}
      className="fixed z-[9999] w-[420px] max-w-[calc(100vw-16px)] rounded-lg border border-slate-300 bg-white p-2 shadow-xl"
      style={{ top: pos.top, left: pos.left }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1 text-[11px] font-medium text-slate-700">Примечание</div>
      <MarkdownSurface
        ref={props.surfaceRef}
        draft={props.draft}
        onDraft={props.onDraftChange}
        resetKey={props.draftKey}
        minRows={4}
        placeholder="Примечание к задаче"
      />
      {props.people && props.onLinkedChange && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {(props.linkedIds || []).map((id) => {
            const person = props.people?.find((item) => item.id === id);
            if (!person) return null;
            return (
              <button
                key={id}
                type="button"
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700"
                onClick={() =>
                  props.onLinkedChange?.((props.linkedIds || []).filter((item) => item !== id))
                }
              >
                {person.displayName} ×
              </button>
            );
          })}
          <select
            className="rounded border border-slate-200 px-1 py-0.5 text-[10px] text-slate-600"
            value=""
            aria-label="Связать с участником"
            onChange={(e) => {
              const id = Number(e.target.value);
              if (!id || (props.linkedIds || []).includes(id)) return;
              props.onLinkedChange?.([...(props.linkedIds || []), id]);
            }}
          >
            <option value="">+ участник</option>
            {props.people
              .filter((person) => !(props.linkedIds || []).includes(person.id))
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
          </select>
        </div>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
          onClick={props.onClear}
        >
          Очистить
        </button>
        <button
          type="button"
          className="rounded border border-slate-300 px-2.5 py-1 text-[11px]"
          onClick={props.onClose}
        >
          Отмена
        </button>
        <button
          type="button"
          className="rounded bg-slate-900 px-2.5 py-1 text-[11px] text-white"
          onClick={props.onSave}
        >
          Сохранить
        </button>
      </div>
    </div>,
    document.body,
  );
}

function sprintToneTitle(tone: 'past' | 'next', name: string | null): string {
  const label = tone === 'past' ? 'Задача из прошлого спринта' : 'Задача из следующего спринта';
  return name ? `${label}: ${name}` : label;
}

