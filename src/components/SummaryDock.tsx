import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { sourceStatusesOf } from '@shared/boardColumns';
import { PARTICIPANT_ROLES, type BoardColumnConfig, type BoardMatrix, type Developer, type SavedBoard, type TrackerIssue } from '@shared/types';
import { issueRoleLabel, trackerUserRef, type IssueRole } from '@shared/rolePick';
import { renderMarkdown } from '../markdown';
import { TrackerMarkdown } from './TrackerMarkdown';
import { buildCalendar, monthOf, toIso } from '../monthGrid';
import {
  shiftIsoDate,
  shiftIsoMonths,
  isoDate,
  previousWorkdayIso,
  type SummaryBuildRequest,
  type SummaryPeriod,
  type SummaryReport,
  type SummaryRow,
  type SummarySlice,
} from '@shared/summary';
import { resolvePersonDisplayName } from '@shared/personDisplay';
import { summarySearchParts, textHit } from '@shared/issueSearch';
import { BoardFilterBadge, FILTER_BADGE_GRAY, StatusFilterBadge } from './FilterBadges';
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckSquareIcon,
  DownloadIcon,
  EditIcon,
  CastIcon,
  IconActionButton,
  NoteClipboardButton,
  TargetIcon,
  TvIcon,
  RefreshIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
  PriorityBadge,
} from './Icons';
import { isAboveNormalPriority, priorityMarkTitle, priorityOrderOf } from '@shared/priority';
import { CopyIssueButton } from './IssuePanel';
import { LoadBar } from './LoadBar';
import { RunSpinner, stopMatchingRuns } from './ApiRunControls';
import { EllipsisTitle, InstantTip } from './InstantTip';
import { EpicFilter, EpicMark, epicOptions } from './EpicFilter';
import { StatusFlowButton } from './StatusFlowButton';
import { RolePick } from './RolePick';
import { StoryPointsControl } from './StoryPointsControl';
import { MarkdownSurface, type MarkdownHandle } from './MarkdownSurface';
import { QuickComment } from './QuickComment';
import { SortMenu, type ListSortDir } from './ListSort';
import {
  invalidateIssueStories,
  readIssueStory,
  useIssueStoryRevision,
  writeIssueStory,
} from '../issueStoryCache';

type SummarySortKey = 'taken' | 'done' | 'created' | 'activity' | 'number' | 'priority' | 'assignee' | 'summary';
type SummarySort = { key: SummarySortKey; dir: 'asc' | 'desc' };

const SORTS: Array<{ key: SummarySortKey; label: string }> = [
  { key: 'taken', label: 'Взята' },
  { key: 'done', label: 'Завершена' },
  { key: 'created', label: 'Создана' },
  { key: 'activity', label: 'Активность' },
  { key: 'number', label: 'Номер' },
  { key: 'priority', label: 'Приоритет' },
  { key: 'assignee', label: 'Исполнитель' },
  { key: 'summary', label: 'Название' },
];

let handledSummaryCommand = 0;

const RANGE_PRESETS: Array<{
  id: string;
  label: string;
  range: () => { from: string; to: string };
}> = [
  {
    id: 'last',
    label: 'Повседневная',
    range: () => ({ from: previousWorkdayIso(), to: isoDate(new Date()) }),
  },
  { id: '3d', label: '3 дня', range: () => spanDays(3) },
  { id: '7d', label: '7 дней', range: () => spanDays(7) },
  { id: '1m', label: '1 месяц', range: () => spanMonths(1) },
  { id: '2m', label: '2 месяца', range: () => spanMonths(2) },
];

export default function SummaryDock(props: {
  boardLocalId: number | null;
  trackerBoardId: number | null;
  queueKey: string;
  boards: SavedBoard[];
  participants: Developer[];
  columns: BoardColumnConfig[];
  personId: number | null;
  period: SummaryPeriod;
  castOn: boolean;
  hidePerson?: boolean;
  command?: { kind: 'view' | 'build'; n: number } | null;
  onStatus?: (status: {
    formedAt: string | null;
    running: boolean;
    startedAt: string | null;
    durationMs: number | null;
  }) => void;
  onPersonId: (id: number | null) => void;
  onCast: () => void;
  onOpenBoard: (boardLocalId: number) => void;
  onPeriod: (period: SummaryPeriod) => void;
  onIssueHover: (issueKey: string | null, boardLocalId: number | null, trackerBoardIds: number[]) => void;
  onMatrix?: (matrix: BoardMatrix) => void;
  onCached?: () => void;
  onRows?: (rows: SummaryRow[]) => void;
  onError?: (msg: string | null) => void;
}) {
  const roster = props.participants.filter((person) => !person.hidden);
  const people = roster.filter((person) => person.summary);
  const [rows, setRows] = useState<SummaryRow[]>([]);
  const [running, setRunning] = useState(false);
  const [requests, setRequests] = useState(0);
  const [total, setTotal] = useState(0);
  const [index, setIndex] = useState(0);
  const [formedAt, setFormedAt] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const buildStartedMs = useRef<number | null>(null);
  const [coverage, setCoverage] = useState<{ from: string; to: string; complete: boolean } | null>(null);
  const viewGen = useRef(0);
  const runningRef = useRef(false);
  const epochRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [reportNote, setReportNote] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const [issueNotes, setIssueNotes] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [epicKey, setEpicKey] = useState<string | null>(null);
  const [personOpen, setPersonOpen] = useState(false);
  const [sort, setSort] = useState<SummarySort>(loadSummarySort);
  const [plans, setPlans] = useState(true);
  const [activity, setActivity] = useState(true);
  const [indirect, setIndirect] = useState(false);
  const [other, setOther] = useState(false);
  const [peopleOrder, setPeopleOrder] = useState<number[]>(loadSummaryPeopleOrder);
  const personRef = useRef<HTMLDivElement>(null);
  const selected = roster.find((person) => person.id === props.personId) || null;

  useEffect(() => {
    if (props.boardLocalId == null || props.personId == null) {
      setReportNote('');
      setIssueNotes({});
      return;
    }
    let cancel = false;
    void window.api.getSummaryNotes(props.boardLocalId, props.personId).then((notes) => {
      if (cancel) return;
      setReportNote(notes.report);
      setIssueNotes(notes.issues);
    });
    return () => {
      cancel = true;
    };
  }, [props.boardLocalId, props.personId]);

  useEffect(() => {
    if (!running) return;
    return window.api.onSummaryProgress((progress) => {
      if (progress.epoch !== epochRef.current) return;
      if (progress.row) {
        const row = progress.row;
        setRows((prev) => (prev.some((item) => item.key === row.key) ? prev : [...prev, row]));
      }
      setIndex(progress.index);
      setTotal(progress.total);
      setRequests(progress.requests);
    });
  }, [running]);

  useEffect(() => {
    if (!running) return;
    return window.api.onTrackerActivity((state) => setRequests(state.total));
  }, [running]);

  useEffect(() => {
    return window.api.onWorkCleared(() => {
      runningRef.current = false;
      setRunning(false);
      setRows([]);
      setFormedAt(null);
      setCoverage(null);
      setRequests(0);
    });
  }, []);

  useEffect(() => {
    if (!exportOpen) return;
    const onDoc = (event: MouseEvent) => {
      if (exportRef.current?.contains(event.target as Node)) return;
      setExportOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [exportOpen]);

  useEffect(() => {
    if (!personOpen) return;
    const onDoc = (event: MouseEvent) => {
      if (personRef.current?.contains(event.target as Node)) return;
      setPersonOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [personOpen]);

  const namedRows = useMemo(
    () => dedupeSummaryRows(rows.map((row) => remapSummaryRow(row, props.participants)), props.boards),
    [rows, props.participants, props.boards],
  );
  const orderedPeople = useMemo(() => orderSummaryPeople(people, peopleOrder), [people, peopleOrder]);
  const [boardFilter, setBoardFilter] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const audienceRows = useMemo(() => {
    const people = props.participants.filter(
      (person) => !person.hidden && (person.role === 'developer' || person.role === 'qa'),
    );
    return namedRows
      .filter((row) => cardVisible(row, selected, props.columns, people, { plans, activity, indirect, other }))
      .map((row) => (selected ? focusSummaryRow(row, selected) : row));
  }, [namedRows, selected, props.columns, props.participants, plans, activity, indirect, other]);
  const boardBadges = useMemo(
    () => summaryBoardBadges(audienceRows, props.boards),
    [audienceRows, props.boards],
  );
  const statusColumns = useMemo(
    () =>
      boardFilter == null
        ? []
        : props.columns
            .filter((column) => column.enabled && column.boardLocalId === boardFilter)
            .sort((a, b) => a.sortOrder - b.sortOrder),
    [props.columns, boardFilter],
  );
  const statusBadges = useMemo(
    () => (boardFilter == null ? [] : summaryStatusBadges(audienceRows, boardFilter, statusColumns)),
    [audienceRows, boardFilter, statusColumns],
  );
  useEffect(() => {
    if (boardFilter != null && !boardBadges.some((badge) => badge.id === boardFilter)) {
      setBoardFilter(null);
      setStatusFilter(null);
    }
  }, [boardBadges, boardFilter]);
  useEffect(() => {
    if (statusFilter != null && !statusBadges.some((badge) => badge.key === statusFilter)) setStatusFilter(null);
  }, [statusBadges, statusFilter]);
  const matchedRows = useMemo(() => {
    let filtered = audienceRows;
    if (boardFilter != null) filtered = filtered.filter((row) => row.boardLocalId === boardFilter);
    if (statusFilter) filtered = filtered.filter((row) => rowStatusKey(row, statusColumns) === statusFilter);
    const needle = query.trim();
    if (needle) {
      filtered = filtered.filter((row) => textHit(needle, summarySearchParts(row, roster, props.boards)));
    }
    return sortRows(filtered, sort);
  }, [audienceRows, boardFilter, statusFilter, statusColumns, query, roster, props.boards, sort]);
  const epicChoices = useMemo(() => epicOptions(matchedRows), [matchedRows]);
  useEffect(() => {
    if (epicKey && !epicChoices.some((item) => item.key === epicKey)) setEpicKey(null);
  }, [epicKey, epicChoices]);
  const visibleRows = useMemo(
    () => (epicKey ? matchedRows.filter((row) => row.epicKey === epicKey) : matchedRows),
    [matchedRows, epicKey],
  );
  runningRef.current = running;

  function summaryRequest(period: SummaryPeriod = props.period): SummaryBuildRequest | null {
    if (props.boardLocalId == null) return null;
    return {
      boardLocalId: props.boardLocalId,
      trackerBoardId: props.trackerBoardId,
      queueKey: props.queueKey,
      participant: null,
      period,
      boards: props.boards
        .filter((board) => board.enabled)
        .map((board) => ({
          boardLocalId: board.id,
          trackerBoardId: board.trackerBoardId,
          queueKey: board.queueKey,
          name: board.name,
          alias: board.alias || '',
          color: board.color || '',
        })),
      columns: props.columns
        .filter((column) => column.enabled)
        .map((column) => ({
          statusKey: column.statusKey,
          alias: column.alias,
          statusDisplay: column.statusDisplay,
          columnName: column.columnName,
          duty: column.duty,
          ownerRole: column.ownerRole,
          boardLocalId: column.boardLocalId,
          sourceStatuses: column.sourceStatuses,
        })),
    };
  }

  function applySlice(slice: SummarySlice) {
    setRows(slice.report.rows);
    setFormedAt(slice.report.formedAt);
    setRequests(slice.report.requests);
    setCoverage({ from: slice.coverageFrom, to: slice.coverageTo, complete: slice.complete });
  }

  useEffect(() => {
    const request = summaryRequest();
    if (!request || runningRef.current) return;
    const gen = ++viewGen.current;
    void window.api.openSummary(request).then((slice) => {
      if (gen !== viewGen.current || runningRef.current) return;
      if (!slice) {
        setRows([]);
        setCoverage(null);
        setFormedAt(null);
        return;
      }
      applySlice(slice);
    });
    // The request is rebuilt from the period, person and board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.boardLocalId, props.period, props.trackerBoardId, props.queueKey, props.boards, props.columns]);

  useEffect(() => {
    props.onStatus?.({ formedAt, running, startedAt, durationMs });
    // Status is reported when the formed stamp or the run flag changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formedAt, running, startedAt, durationMs]);

  useEffect(() => {
    props.onRows?.(rows);
    // Rows are reported when the loaded journal changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  useEffect(() => {
    if (error) props.onError?.(error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  useEffect(() => {
    if (!props.command) return;
    if (handledSummaryCommand === props.command.n) return;
    handledSummaryCommand = props.command.n;
    if (props.command.kind === 'build') void build(props.period);
    // view is handled by the period effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.command?.n]);

  async function build(period: SummaryPeriod = props.period) {
    const request = summaryRequest(period);
    if (!request) return;
    const epoch = epochRef.current + 1;
    epochRef.current = epoch;
    runningRef.current = true;
    viewGen.current += 1;
    setRunning(true);
    setError(null);
    setRows([]);
    setExpanded(new Set());
    setIndex(0);
    setTotal(0);
    setRequests(0);
    const started = new Date().toISOString();
    buildStartedMs.current = Date.now();
    setStartedAt(started);
    setDurationMs(null);
    setFormedAt(started);
    try {
      const report = await window.api.buildSummary({ ...request, fresh: true, epoch });
      if (epoch !== epochRef.current || !report) return;
      const slice = await window.api.openSummary(request);
      if (epoch !== epochRef.current) return;
      if (slice) applySlice(slice);
      else {
        setRows(report.rows);
        setFormedAt(report.formedAt);
        setRequests(report.requests);
        const bounds = periodBounds(period);
        setCoverage({ from: bounds.from, to: bounds.to, complete: true });
      }
      props.onCached?.();
    } catch (err) {
      if (epoch !== epochRef.current) return;
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('Запросы остановлены')) {
        const bounds = periodBounds(period);
        setCoverage({ from: bounds.from, to: bounds.to, complete: false });
        props.onCached?.();
      } else {
        setError(message);
      }
    } finally {
      if (epoch !== epochRef.current) return;
      runningRef.current = false;
      setRunning(false);
      if (buildStartedMs.current != null) setDurationMs(Date.now() - buildStartedMs.current);
    }
  }

  function saveReportNote() {
    if (props.boardLocalId == null || props.personId == null) return;
    void window.api.setSummaryReportNote(props.boardLocalId, props.personId, reportNote);
  }

  function exportReport(format: 'xlsx' | 'docx') {
    saveReportNote();
    void window.api.exportSummary(format, reportPayload());
    setExportOpen(false);
  }

  function reportPayload(): SummaryReport & { reportNote?: string; issueNotes?: Record<string, string> } {
    const person = people.find((item) => item.id === props.personId);
    return {
      formedAt: formedAt || new Date().toISOString(),
      period: props.period,
      participantName: person?.displayName || person?.login || '',
      requests,
      rows: visibleRows,
      reportNote,
      issueNotes,
    };
  }

  const [refreshingKey, setRefreshingKey] = useState<string | null>(null);
  const personName = (selected?.displayName || selected?.login || '').trim();

  function moveSummaryPerson(id: number, delta: number) {
    setPeopleOrder((current) => {
      const next = reorderSummaryPerson(orderedPeople, current, id, delta);
      saveSummaryPeopleOrder(next);
      return next;
    });
  }

  function assignStatus(row: SummaryRow, matrix: BoardMatrix, status: { key: string; display: string }) {
    props.onMatrix?.(matrix);
    const issue = findMatrixIssue(matrix, row.key);
    setRows((prev) =>
      prev.map((item) =>
        item.key === row.key
          ? {
              ...item,
              statusKey: issue?.statusKey || status.key,
              currentStatus: issue?.statusDisplay || status.display,
              currentStatusAt: issue?.statusStartTime || new Date().toISOString(),
            }
          : item,
      ),
    );
  }

  async function assignPoints(row: SummaryRow, points: number | null) {
    setError(null);
    const matrix = await window.api.setStoryPoints(row.key, points);
    props.onMatrix?.(matrix);
    const issue = findMatrixIssue(matrix, row.key);
    const next = issue && 'storyPoints' in issue ? issue.storyPoints ?? null : points;
    setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, storyPoints: next } : item)));
  }

  async function assignRole(row: SummaryRow, role: IssueRole, person: Developer | null) {
    const login = person ? trackerUserRef(person) : null;
    if (person && !login) {
      setError('У участника нет логина Трекера.');
      return;
    }
    setRefreshingKey(row.key);
    setError(null);
    try {
      const matrix = await window.api.setIssueRole(row.key, role, login);
      props.onMatrix?.(matrix);
      const issue = findMatrixIssue(matrix, row.key);
      const display = issue ? roleDisplay(issue, role) : person?.displayName || null;
      setRows((prev) => prev.map((item) => (item.key === row.key ? patchSummaryRole(item, role, display) : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingKey((current) => (current === row.key ? null : current));
    }
  }

  async function loadHours(row: SummaryRow) {
    const request = summaryRequest();
    if (!request || row.boardLocalId == null) return;
    const columns = await window.api.loadSummaryHours(request, row.key, row.boardLocalId);
    setRows((prev) =>
      prev.map((item) => (item.key === row.key ? { ...item, columns, hoursLoaded: true } : item)),
    );
  }

  async function refreshRow(row: SummaryRow) {
    const boardLocalId = row.boardLocalId ?? props.boardLocalId;
    const request = summaryRequest();
    if (boardLocalId == null || !request) return;
    setRefreshingKey(row.key);
    setError(null);
    try {
      const next = await window.api.refreshSummaryIssue(request, row.key, boardLocalId);
      invalidateIssueStories(row.key);
      if (next) setRows((prev) => prev.map((item) => (item.key === row.key ? next : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingKey((current) => (current === row.key ? null : current));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="relative flex h-8 shrink-0 items-center gap-2 border-b border-slate-200 px-2 text-sm font-semibold text-slate-900">
        Сводка
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <div className="inline-flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="Развернуть все"
              disabled={rows.length === 0 || rows.every((row) => expanded.has(row.key))}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent"
              onClick={() => setExpanded(new Set(rows.map((row) => row.key)))}
            >
              <SummaryMaximizeIcon />
            </button>
            <button
              type="button"
              title="Свернуть все"
              disabled={rows.every((row) => !expanded.has(row.key))}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent"
              onClick={() => setExpanded(new Set())}
            >
              <SummaryMinimizeIcon />
            </button>
          </div>
          <SortMenu
            sort={sort}
            options={SORTS}
            defaultDir={defaultSummaryDir}
            onChange={(next) => {
              setSort(next);
              saveSummarySort(next);
            }}
          />
        </div>
      </div>
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-2">
        {!props.hidePerson && (
        <button
          type="button"
          title={
            selected
              ? 'Оставить на всех досках задачи этого участника'
              : props.castOn
                ? 'Выключить трансляцию'
                : 'Сначала выберите участника'
          }
          aria-pressed={props.castOn}
          disabled={!selected && !props.castOn}
          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded ${
            props.castOn
              ? 'bg-[#3647d2] text-white'
              : selected
                ? 'text-slate-600 hover:bg-white'
                : 'cursor-default text-slate-300'
          }`}
          onClick={props.onCast}
        >
          <CastIcon className="h-3.5 w-3.5" />
        </button>
        )}
        {!props.hidePerson && (
        <div ref={personRef} className="relative flex min-w-0 items-center gap-1">
          <button
            type="button"
            title="Участник"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-white"
            onClick={() => setPersonOpen((value) => !value)}
          >
            <UsersIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="min-w-0 truncate text-left text-xs text-slate-800"
            onClick={() => setPersonOpen((value) => !value)}
          >
            {selected ? personName : 'Все'}
          </button>
          {selected && (
            <button
              type="button"
              title="Все участники"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
              onClick={() => props.onPersonId(null)}
            >
              <XIcon className="h-3 w-3" />
            </button>
          )}
          {personOpen && (
            <div className="absolute left-0 top-7 z-20 max-h-72 w-72 overflow-y-auto rounded border border-slate-300 bg-white py-1 shadow-lg">
              <button
                type="button"
                className={`block w-full truncate px-2 py-1 text-left text-xs hover:bg-slate-50 ${
                  props.personId == null ? 'bg-slate-100 font-medium' : ''
                }`}
                onClick={() => {
                  props.onPersonId(null);
                  setPersonOpen(false);
                }}
              >
                Все
              </button>
              {PARTICIPANT_ROLES.map((role) => {
                const group = orderedPeople.filter((person) => person.role === role.id);
                if (!group.length) return null;
                return (
                  <div key={role.id}>
                    <div className="px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      {role.label}
                    </div>
                    {group.map((person, index) => {
                      const count = namedRows.filter((row) =>
                        cardVisible(row, person, props.columns, orderedPeople, { plans: true, activity: true, indirect: true, other: true }),
                      ).length;
                      return (
                        <div
                          key={person.id}
                          className={`flex w-full items-center gap-1 px-2 py-1 text-xs hover:bg-slate-50 ${
                            person.id === props.personId ? 'bg-slate-100 font-medium' : ''
                          }`}
                        >
                          <button
                            type="button"
                            title="Выше"
                            disabled={index === 0}
                            className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:text-slate-200 disabled:hover:bg-transparent"
                            onClick={() => moveSummaryPerson(person.id, -1)}
                          >
                            <ArrowUpIcon className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Ниже"
                            disabled={index === group.length - 1}
                            className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:text-slate-200 disabled:hover:bg-transparent"
                            onClick={() => moveSummaryPerson(person.id, 1)}
                          >
                            <ArrowDownIcon className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            className="min-w-0 flex-1 truncate text-left"
                            onClick={() => {
                              props.onPersonId(person.id);
                              setPersonOpen(false);
                            }}
                          >
                            {person.displayName || person.login}
                          </button>
                          <span className="w-5 shrink-0 text-right tabular-nums text-[10px] text-slate-400">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}
        <span className="mx-1 h-4 w-px shrink-0 bg-slate-300" aria-hidden />
        {!props.hidePerson && (
        <PeriodField
          period={props.period}
          coverage={coverage}
          onChange={props.onPeriod}
          onFetch={(period) => void build(period)}
          disabled={running || props.boardLocalId == null}
        />
        )}
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <div className="flex h-6 min-w-0 max-w-[10rem] items-center">
            <EpicFilter options={epicChoices} selected={epicKey} onSelect={setEpicKey} />
          </div>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по ключу"
            className="h-6 w-36 shrink-0 rounded border border-slate-300 bg-white px-2 text-xs font-normal text-slate-800"
          />
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-1 border-b border-slate-200 px-2 py-1">
          <div className="flex items-center gap-1">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {boardBadges.map((badge) => (
              <BoardFilterBadge
                key={badge.id}
                label={badge.label}
                count={badge.count}
                color={badge.color}
                selected={boardFilter === badge.id}
                onToggle={() => {
                  if (boardFilter === badge.id) {
                    setBoardFilter(null);
                    setStatusFilter(null);
                    return;
                  }
                  setBoardFilter(badge.id);
                  setStatusFilter(null);
                }}
              />
            ))}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-pressed={activity}
                title={
                  selected
                    ? 'Задачи, где участник сам действовал в периоде'
                    : 'Задачи, по которым была активность за период'
                }
                className={summaryToggleClass(activity, false, 'primary')}
                onClick={() => setActivity((on) => !on)}
              >
                <ZapIcon className="h-3 w-3" />
                Активность
              </button>
              <button
                type="button"
                aria-pressed={plans}
                title={
                  selected
                    ? 'Задачи участника в колонках с тегом, без его действий за период'
                    : 'Задачи в колонках с тегом, без активности за период'
                }
                className={summaryToggleClass(plans, false, 'primary')}
                onClick={() => setPlans((on) => !on)}
              >
                <TargetIcon className="h-3 w-3" />
                Цели
              </button>
              {selected && (
                <button
                  type="button"
                  aria-pressed={indirect}
                  title="Менеджерские действия и действия в задачах, где участник не держал роль"
                  className={summaryToggleClass(indirect, false, 'primary')}
                  onClick={() => setIndirect((on) => !on)}
                >
                  <TvIcon className="h-3 w-3" />
                  Косвенно
                </button>
              )}
              {selected && (
                <button
                  type="button"
                  aria-pressed={other}
                  title="Задачи участника, которые не вошли в цели, активность и косвенно"
                  className={summaryToggleClass(other, false, 'primary')}
                  onClick={() => setOther((on) => !on)}
                >
                  Прочее
                </button>
              )}
            </div>
          </div>
          {boardFilter != null && statusBadges.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {statusBadges.map((badge) => (
                <StatusFilterBadge
                  key={badge.key}
                  label={badge.label}
                  count={badge.count}
                  color={badge.color}
                  selected={statusFilter === badge.key}
                  onToggle={() => setStatusFilter((current) => (current === badge.key ? null : badge.key))}
                />
              ))}
            </div>
          )}
        </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2 text-xs [&>*]:shrink-0">
        {formedAt && (
          <div className="text-[11px] text-slate-500">
            Сформирована {formatStamp(formedAt)}
            {!running && ` · запросов к API: ${requests}`}
          </div>
        )}
        {!selected && !running && formedAt && (
          <div className="text-[11px] text-slate-500">
            Журнал один на всех. Выберите участника, чтобы открыть его сводку без новых запросов.
          </div>
        )}
        {running && (
          <div className="flex justify-center py-4">
            <RunSpinner
              requests={requests}
              seen={index}
              total={total}
              onStop={() => stopMatchingRuns((title) => title === 'Формирование сводки')}
            />
          </div>
        )}
        {error && <div className="text-red-700">{error}</div>}
        {visibleRows.map((row) => {
          const open = expanded.has(row.key);
          const color = markerColor(row, props.columns);
          const toggle = () =>
            setExpanded((prev) => {
              const next = new Set(prev);
              if (next.has(row.key)) next.delete(row.key);
              else next.add(row.key);
              return next;
            });
          return (
            <SummaryCard
              key={row.key}
              row={row}
              open={open}
              color={color}
              frame={summaryFrame(row, selected, props.columns)}
              authored={Boolean(selected && sameName(row.author, personName))}
              personId={selected?.id ?? null}
              personRole={selected?.role ?? null}
              personName={personName}
              note={issueNotes[row.key] || ''}
              columns={props.columns}
              onToggle={toggle}
              onHover={props.onIssueHover}
              onPickEpic={setEpicKey}
              refreshing={refreshingKey === row.key}
              onRefresh={() => void refreshRow(row)}
              onLoadHours={() => loadHours(row)}
              people={props.participants}
              roleBusy={refreshingKey === row.key}
              onAssignRole={(role, person) => void assignRole(row, role, person)}
              onAssignPoints={(points) => assignPoints(row, points)}
              onAssignStatus={(matrix, status) => assignStatus(row, matrix, status)}
              onPointsError={setError}
              onNoteSave={(body) => {
                setIssueNotes((prev) => ({ ...prev, [row.key]: body }));
                if (props.boardLocalId == null || props.personId == null) return;
                void window.api.setSummaryIssueNote(props.boardLocalId, props.personId, row.key, body);
              }}
              onOpenBoard={props.onOpenBoard}
            />
          );
        })}
      </div>
      <div ref={exportRef} className="relative flex shrink-0 justify-end px-2 py-1">
        {exportOpen && (
          <div className="absolute bottom-full right-2 z-30 mb-1 w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
            <label className="block text-[11px] text-slate-500">
              Примечание к отчёту
              <textarea
                className="mt-1 h-16 w-full resize-none rounded border border-slate-300 px-1 py-0.5 text-xs text-slate-800"
                value={reportNote}
                onChange={(event) => setReportNote(event.target.value)}
                onBlur={saveReportNote}
              />
            </label>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                disabled={!rows.length}
                onClick={() => exportReport('xlsx')}
              >
                Excel
              </button>
              <button
                type="button"
                className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                disabled={!rows.length}
                onClick={() => exportReport('docx')}
              >
                Word
              </button>
            </div>
          </div>
        )}
        <InstantTip text="Выгрузить" place="top">
          <button
            type="button"
            aria-label="Выгрузить"
            aria-expanded={exportOpen}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
            onClick={() => setExportOpen((open) => !open)}
          >
            <DownloadIcon className="h-3.5 w-3.5" />
          </button>
        </InstantTip>
      </div>
    </div>
  );
}

function periodLabel(period: SummaryPeriod): string {
  const bounds = periodBounds(period);
  return `${formatDay(bounds.from)} - ${formatDay(bounds.to)}`;
}

function periodBounds(period: SummaryPeriod): { from: string; to: string } {
  if (period.kind === 'custom') return { from: period.from, to: period.to };
  const days = period.id === 'day' ? 1 : period.id === 'week' ? 7 : period.id === 'month' ? 30 : 90;
  return spanDays(days);
}

function spanDays(days: number): { from: string; to: string } {
  const today = isoDate(new Date());
  const back = days === 1 ? 1 : days - 1;
  return { from: shiftIsoDate(today, -back), to: today };
}

function spanMonths(months: number): { from: string; to: string } {
  const today = isoDate(new Date());
  return { from: shiftIsoMonths(today, -months), to: today };
}

function formatDay(iso: string): string {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return iso;
  return `${Number(day)}.${Number(month)}.${year}`;
}

function todayIso(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function PeriodField(props: {
  period: SummaryPeriod;
  coverage: { from: string; to: string; complete: boolean } | null;
  onChange: (period: SummaryPeriod) => void;
  onView?: (period: SummaryPeriod) => void;
  onFetch: (period: SummaryPeriod) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const label = periodLabel(props.period);

  useLayoutEffect(() => {
    if (!open) return;
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setAnchor({ top: rect.bottom + 4, left: rect.left });
  }, [open, label]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="flex shrink-0 items-center">
      <button
        ref={buttonRef}
        type="button"
        title={label}
        className="inline-flex h-6 items-center gap-1.5 rounded border border-slate-300 bg-white px-1.5 text-[11px] font-normal leading-none text-slate-700 hover:border-slate-400 hover:bg-slate-50"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="whitespace-nowrap leading-none">{label}</span>
        <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
      </button>
      {open && anchor && (
        <PeriodPopover
          panelRef={panelRef}
          anchor={anchor}
          period={props.period}
          coverage={props.coverage}
          disabled={props.disabled}
          onView={(period) => {
            props.onChange(period);
            setOpen(false);
            props.onView?.(period);
          }}
          onFetch={(period) => {
            props.onChange(period);
            setOpen(false);
            props.onFetch(period);
          }}
        />
      )}
    </div>
  );
}

function PeriodPopover(props: {
  panelRef: RefObject<HTMLDivElement | null>;
  anchor: { top: number; left: number };
  period: SummaryPeriod;
  coverage: { from: string; to: string; complete: boolean } | null;
  disabled?: boolean;
  onView: (period: SummaryPeriod) => void;
  onFetch: (period: SummaryPeriod) => void;
}) {
  const initial = props.period.kind === 'custom' ? props.period.from : todayIso();
  const [month, setMonth] = useState(() => monthOf(initial));
  const [draftFrom, setDraftFrom] = useState<string | null>(props.period.kind === 'custom' ? props.period.from : null);
  const [draftTo, setDraftTo] = useState<string | null>(props.period.kind === 'custom' ? props.period.to : null);
  const [hover, setHover] = useState<string | null>(null);
  const [pos, setPos] = useState(props.anchor);
  const days = useMemo(() => buildCalendar(month.year, month.month), [month]);
  const monthTitle = useMemo(() => {
    const name = new Date(month.year, month.month, 1).toLocaleDateString('ru-RU', { month: 'long' });
    return `${name} ${month.year}`;
  }, [month]);
  const today = todayIso();
  const previewTo = draftTo || (draftFrom && hover ? hover : null);
  const rangeFrom = draftFrom && previewTo && draftFrom > previewTo ? previewTo : draftFrom;
  const rangeTo = draftFrom && previewTo && draftFrom > previewTo ? draftFrom : previewTo;

  useLayoutEffect(() => {
    const el = props.panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let left = props.anchor.left;
    let top = props.anchor.top;
    if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
    if (top + rect.height > window.innerHeight - 8) top = Math.max(8, props.anchor.top - rect.height - 8);
    if (left < 8) left = 8;
    setPos({ top, left });
  }, [props.anchor, props.panelRef, monthTitle]);

  function shiftMonth(delta: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  function pickDay(iso: string) {
    if (iso > today) return;
    if (!draftFrom || draftTo) {
      setDraftFrom(iso);
      setDraftTo(null);
      return;
    }
    const from = iso < draftFrom ? iso : draftFrom;
    const to = iso < draftFrom ? draftFrom : iso;
    setDraftFrom(from);
    setDraftTo(to);
  }

  function draftPeriod(): SummaryPeriod {
    const from = rangeFrom || today;
    const to = rangeTo || from;
    return { kind: 'custom', from, to };
  }

  const coveredDays = props.coverage?.complete ? coverageDays(props.coverage.from, props.coverage.to) : null;
  const viewRange = rangeFrom && rangeTo ? { from: rangeFrom, to: rangeTo } : rangeFrom ? { from: rangeFrom, to: rangeFrom } : null;
  const canView = Boolean(
    props.coverage &&
      viewRange &&
      coveredDays &&
      viewRange.from >= coveredDays.from &&
      viewRange.to <= coveredDays.to,
  );

  return createPortal(
    <div
      ref={props.panelRef}
      className="fixed z-[9999] flex flex-col gap-2 rounded-lg border border-slate-300 bg-white p-2 shadow-xl"
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="flex gap-2">
      <div className="flex w-52 flex-col">
      <div className="relative mb-2 flex items-center justify-center px-7">
        <button
          type="button"
          className="absolute left-0 inline-flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
          title="Предыдущий месяц"
          onClick={() => shiftMonth(-1)}
        >
          <ArrowLeftIcon className="h-3 w-3" />
        </button>
        <div className="text-xs font-semibold capitalize text-slate-800">{monthTitle}</div>
        <button
          type="button"
          className="absolute right-0 inline-flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
          title="Следующий месяц"
          onClick={() => shiftMonth(1)}
        >
          <ArrowRightIcon className="h-3 w-3" />
        </button>
      </div>
      <div className="mb-1 grid grid-cols-7 gap-0.5 text-center text-[10px] text-slate-500">
        {['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((day) => (
          <div key={day}>{day}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map((day, index) => {
          if (!day) return <div key={`empty-${index}`} className="h-7" />;
          const iso = toIso(month.year, month.month, day);
          const future = iso > today;
          const endpoint = iso === rangeFrom || iso === rangeTo;
          const inside = Boolean(rangeFrom && rangeTo && iso > rangeFrom && iso < rangeTo);
          const stored = Boolean(coveredDays && iso >= coveredDays.from && iso <= coveredDays.to);
          return (
            <button
              key={iso}
              type="button"
              disabled={future}
              onMouseEnter={() => setHover(iso)}
              onMouseLeave={() => setHover(null)}
              onClick={() => pickDay(iso)}
              className={`h-7 rounded text-xs ${
                future
                  ? 'cursor-default text-slate-300'
                  : endpoint
                    ? `bg-sky-600 text-white ${stored ? 'font-bold' : 'font-semibold'}`
                    : inside
                      ? `bg-sky-100 text-sky-900${stored ? ' font-bold ring-1 ring-inset ring-slate-300' : ''}`
                      : `text-slate-700 hover:bg-slate-100${stored ? ' font-bold ring-1 ring-inset ring-slate-300' : ''}`
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
      </div>
      <div className="flex w-36 flex-col gap-1 self-stretch">
        {RANGE_PRESETS.map((preset) => {
          const range = preset.range();
          const selected = draftFrom === range.from && draftTo === range.to;
          return (
            <button
              key={preset.id}
              type="button"
              className={`h-7 rounded border px-1 text-[11px] ${
                selected
                  ? 'border-sky-600 bg-sky-600 text-white'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
              onClick={() => {
                setDraftFrom(range.from);
                setDraftTo(range.to);
                setMonth(monthOf(range.to));
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          disabled={props.disabled || !canView}
          className="h-7 flex-1 rounded border border-slate-300 px-1 text-[11px] text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-300"
          onClick={() => props.onView(draftPeriod())}
        >
          Посмотреть
        </button>
        <button
          type="button"
          disabled={props.disabled}
          className="h-7 flex-1 rounded border border-emerald-600 bg-emerald-600 px-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
          onClick={() => props.onFetch(draftPeriod())}
        >
          Сформировать
        </button>
      </div>
    </div>,
    document.body,
  );
}

function SummaryMaximizeIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  );
}

function SummaryMinimizeIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <polyline points="4 14 10 14 10 20" />
      <polyline points="20 10 14 10 14 4" />
      <line x1="14" y1="10" x2="21" y2="3" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  );
}

const SUMMARY_SORT_KEY = 'broteam.summarySort';

function defaultSummaryDir(key: SummarySortKey): ListSortDir {
  return key === 'number' || key === 'assignee' || key === 'summary' ? 'asc' : 'desc';
}

function loadSummarySort(): SummarySort {
  try {
    const raw = localStorage.getItem(SUMMARY_SORT_KEY);
    if (!raw) return { key: 'taken', dir: 'desc' };
    const parsed = JSON.parse(raw) as Partial<SummarySort>;
    const key = SORTS.some((item) => item.key === parsed.key) ? (parsed.key as SummarySortKey) : 'taken';
    const dir = parsed.dir === 'asc' || parsed.dir === 'desc' ? parsed.dir : defaultSummaryDir(key);
    return { key, dir };
  } catch {
    return { key: 'taken', dir: 'desc' };
  }
}

function saveSummarySort(sort: SummarySort) {
  localStorage.setItem(SUMMARY_SORT_KEY, JSON.stringify(sort));
}

const SUMMARY_PEOPLE_KEY = 'broteam.summaryPeople';

function loadSummaryPeopleOrder(): number[] {
  try {
    const raw = localStorage.getItem(SUMMARY_PEOPLE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
  } catch {
    return [];
  }
}

function saveSummaryPeopleOrder(order: number[]) {
  localStorage.setItem(SUMMARY_PEOPLE_KEY, JSON.stringify(order));
}

function orderSummaryPeople(people: Developer[], order: number[]): Developer[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const byRole = (role: Developer['role']) =>
    people
      .filter((person) => person.role === role)
      .sort((a, b) => {
        const left = rank.get(a.id);
        const right = rank.get(b.id);
        if (left == null && right == null) return a.sortOrder - b.sortOrder;
        if (left == null) return 1;
        if (right == null) return -1;
        return left - right;
      });
  return PARTICIPANT_ROLES.flatMap((role) => byRole(role.id));
}

function reorderSummaryPerson(people: Developer[], order: number[], id: number, delta: number): number[] {
  const person = people.find((item) => item.id === id);
  if (!person) return order;
  const group = orderSummaryPeople(
    people.filter((item) => item.role === person.role),
    order,
  );
  const index = group.findIndex((item) => item.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= group.length) return order;
  const nextGroup = [...group];
  const moved = nextGroup[index];
  nextGroup.splice(index, 1);
  nextGroup.splice(target, 0, moved);
  const next: number[] = [];
  for (const role of PARTICIPANT_ROLES) {
    const list =
      role.id === person.role
        ? nextGroup
        : orderSummaryPeople(
            people.filter((item) => item.role === role.id),
            order,
          );
    for (const entry of list) next.push(entry.id);
  }
  return next;
}

function dedupeSummaryRows(rows: SummaryRow[], boards: SavedBoard[]): SummaryRow[] {
  const boardById = new Map(boards.map((board) => [board.id, board]));
  const queueOf = (key: string) => {
    const dash = key.lastIndexOf('-');
    return (dash > 0 ? key.slice(0, dash) : key).toLowerCase();
  };
  const fromQueue = (row: SummaryRow) => {
    const board = row.boardLocalId == null ? undefined : boardById.get(row.boardLocalId);
    return Boolean(board && board.queueKey.toLowerCase() === queueOf(row.key));
  };
  const byKey = new Map<string, SummaryRow>();
  for (const row of rows) {
    const prev = byKey.get(row.key);
    if (!prev || (fromQueue(row) && !fromQueue(prev))) byKey.set(row.key, row);
  }
  return [...byKey.values()];
}

function coverageDays(from: string, to: string): { from: string; to: string } {
  const start = localDay(from);
  const end = localDay(to);
  return start <= end ? { from: start, to: end } : { from: end, to: start };
}

function localDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return isoDate(date);
}

type SummaryFrame = 'plain' | 'gold' | 'primary' | 'success';

const FRAME_CLASS: Record<SummaryFrame, string> = {
  plain: 'border-slate-200',
  gold: 'border-amber-400',
  primary: 'border-sky-600',
  success: 'border-emerald-600',
};

function SummaryCard(props: {
  row: SummaryRow;
  open: boolean;
  color: string;
  frame: SummaryFrame;
  authored: boolean;
  personId: number | null;
  personRole: Developer['role'] | null;
  personName: string;
  note: string;
  columns: BoardColumnConfig[];
  onToggle: () => void;
  onHover: (issueKey: string | null, boardLocalId: number | null, trackerBoardIds: number[]) => void;
  onPickEpic: (key: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
  onLoadHours: () => Promise<void>;
  people: Developer[];
  roleBusy: boolean;
  onAssignRole: (role: IssueRole, person: Developer | null) => void;
  onAssignPoints: (points: number | null) => Promise<void>;
  onAssignStatus: (matrix: BoardMatrix, status: { key: string; display: string }) => void;
  onPointsError: (message: string | null) => void;
  onNoteSave: (body: string) => void;
  onOpenBoard: (boardLocalId: number) => void;
}) {
  const { row } = props;
  const assigneeRole = splitRole(row.assignees, row.assignee);
  const qaRole = splitRole(row.qas, row.qa);
  const reviewerRole = splitRole(row.reviewers, row.reviewer);
  const taken = row.takenAt || row.receivedAt;
  const sprints = sprintNames(row);
  const [editingNote, setEditingNote] = useState(false);
  const noteRef = useRef<MarkdownHandle>(null);
  const storyRev = useIssueStoryRevision();
  const seenStoryRev = useRef(storyRev);
  const [story, setStory] = useState(() => readIssueStory(row.key));
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyPart, setStoryPart] = useState<'description' | 'comment' | 'stats' | null>(null);
  const [storyFailed, setStoryFailed] = useState(false);
  useEffect(() => {
    if (!props.open) setEditingNote(false);
  }, [props.open]);
  useEffect(() => {
    if (seenStoryRev.current === storyRev) return;
    seenStoryRev.current = storyRev;
    const cached = readIssueStory(row.key);
    setStory(cached);
    if (cached || !storyPart || storyPart === 'stats') return;
    let alive = true;
    setStoryBusy(true);
    setStoryFailed(false);
    void window.api
      .getIssueStory(row.key)
      .then((next) => {
        writeIssueStory(row.key, next);
        if (alive) setStory(next);
      })
      .catch(() => {
        if (alive) setStoryFailed(true);
      })
      .finally(() => {
        if (alive) setStoryBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [storyRev, row.key, storyPart]);
  async function loadStory(part: 'description' | 'comment' | 'stats') {
    if (storyPart === part) {
      setStoryPart(null);
      return;
    }
    setStoryPart(part);
    if (part === 'stats') {
      if (row.hoursLoaded) return;
      setStoryBusy(true);
      setStoryFailed(false);
      try {
        await props.onLoadHours();
      } catch {
        setStoryFailed(true);
      } finally {
        setStoryBusy(false);
      }
      return;
    }
    const cached = readIssueStory(row.key);
    if (cached) {
      setStory(cached);
      setStoryFailed(false);
      return;
    }
    if (story || storyBusy) return;
    setStoryBusy(true);
    setStoryFailed(false);
    try {
      const next = await window.api.getIssueStory(row.key);
      writeIssueStory(row.key, next);
      setStory(next);
    } catch {
      setStoryFailed(true);
    } finally {
      setStoryBusy(false);
    }
  }
  const showNote = props.open && (editingNote || Boolean(props.note.trim()));
  return (
    <div
      className={`relative shrink-0 cursor-pointer overflow-hidden rounded border shadow-[0_1px_3px_rgba(15,23,42,0.18)] hover:bg-slate-50 ${FRAME_CLASS[props.frame]}`}
      onClick={props.onToggle}
      onMouseEnter={() => props.onHover(row.key, row.boardLocalId ?? null, row.trackerBoardIds || [])}
      onMouseLeave={() => props.onHover(null, null, [])}
    >
      {props.authored && (
        <span title="Автор" className="absolute inset-y-0 left-0 w-1.5 bg-emerald-200" aria-hidden />
      )}
      <div className={`flex items-center gap-1.5 px-2 py-1 ${props.open ? 'border-b border-slate-200 bg-slate-50' : ''}`}>
        <EpicMark epicKey={row.epicKey} epicDisplay={row.epicDisplay} onPick={props.onPickEpic} />
        <StatusFlowButton
          issueKey={row.key}
          statusKey={row.statusKey || ''}
          color={props.color}
          name={row.currentStatus || '—'}
          colorFor={(key) => statusMarkColor(props.columns, row.boardLocalId, key, '')}
          onApplied={props.onAssignStatus}
          onError={props.onPointsError}
        />
        {row.boardLabel ? (
          <button
            type="button"
            title="Открыть доску"
            className="inline-flex h-4 shrink-0 items-center rounded-none border border-l-[3px] border-slate-300 bg-white px-1 text-[10px] font-medium leading-none text-slate-700"
            style={{ borderLeftColor: row.boardColor || '#64748b' }}
            onClick={(event) => {
              event.stopPropagation();
              if (row.boardLocalId != null) props.onOpenBoard(row.boardLocalId);
            }}
          >
            {row.boardLabel}
          </button>
        ) : null}
        <span className="inline-flex shrink-0 items-baseline">
          <a
            href={row.url}
            className="font-medium text-sky-700 hover:underline"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void window.api.openExternal(row.url);
            }}
          >
            {row.key}
          </a>
          <span className="text-black">:</span>
        </span>
        <EllipsisTitle className="min-w-0 truncate text-black" text={row.summary} />
        <CopyIssueButton issueKey={row.key} url={row.url} summary={row.summary} />
        <span className="min-w-0 flex-1" />
        <div className="flex shrink-0 items-center gap-1">
          {isAboveNormalPriority(row) && (
            <InstantTip text={priorityMarkTitle(row.priorityDisplay)}>
              <PriorityBadge />
            </InstantTip>
          )}
          <StoryPointsControl
            value={row.storyPoints}
            onApply={props.onAssignPoints}
            onError={(message) => props.onPointsError(message || null)}
          />
          <NoteClipboardButton
            hasNote={Boolean(props.note.trim())}
            onClick={(event) => {
              event.stopPropagation();
              if (!props.open) props.onToggle();
              if (!editingNote) {
                setEditingNote(true);
                return;
              }
              const text = noteRef.current?.read() ?? props.note;
              if (!text.trim()) {
                setEditingNote(false);
                return;
              }
              props.onNoteSave(text.replace(/\s+$/, ''));
              setEditingNote(false);
            }}
          />
          <IconActionButton
            tone="muted"
            size="sm"
            title="Обновить задачу"
            disabled={props.refreshing}
            onClick={(event) => {
              event.stopPropagation();
              props.onRefresh();
            }}
          >
            <RefreshIcon className={`h-3.5 w-3.5 ${props.refreshing ? 'animate-spin' : ''}`} />
          </IconActionButton>
        </div>
      </div>
      {!props.open && (
        <div className="mt-0.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1 px-2 pb-1 pl-5 text-[10px] text-slate-500">
          <CollapsedRole
            role="assignee"
            current={assigneeRole.current}
            past={assigneeRole.past}
            selected={props.personName}
            people={props.people}
            busy={props.roleBusy}
            onChange={(person) => props.onAssignRole('assignee', person)}
          />
          <span className="text-slate-300" aria-hidden>·</span>
          <CollapsedRole
            role="reviewer"
            current={reviewerRole.current}
            past={reviewerRole.past}
            selected={props.personName}
            people={props.people}
            busy={props.roleBusy}
            onChange={(person) => props.onAssignRole('reviewer', person)}
          />
          <span className="text-slate-300" aria-hidden>·</span>
          <CollapsedRole
            role="qa"
            current={qaRole.current}
            past={qaRole.past}
            selected={props.personName}
            people={props.people}
            busy={props.roleBusy}
            onChange={(person) => props.onAssignRole('qa', person)}
          />
          <span className="min-w-0 truncate text-right">
            {dayOf(taken)} - {dayOf(row.finalStatusAt)}
            {periodDayCount(taken, row.finalStatusAt) != null ? ` (${periodDayCount(taken, row.finalStatusAt)})` : ''}
          </span>
        </div>
      )}
      {props.open && (
        <div className="mt-1 px-2 pb-1 text-[11px] text-slate-700" onClick={(event) => event.stopPropagation()}>
          {props.refreshing && (
            <div className="mb-2 pl-3.5">
              <LoadBar label="Обновление задачи…" />
            </div>
          )}
          <div className="flex items-start gap-3 pl-3.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <RoleLine
                role="assignee"
                current={assigneeRole.current}
                past={assigneeRole.past}
                selected={props.personName}
                people={props.people}
                busy={props.roleBusy}
                onChange={(person) => props.onAssignRole('assignee', person)}
              />
              <RoleLine
                role="qa"
                current={qaRole.current}
                past={qaRole.past}
                selected={props.personName}
                people={props.people}
                busy={props.roleBusy}
                onChange={(person) => props.onAssignRole('qa', person)}
              />
              <RoleLine
                role="reviewer"
                current={reviewerRole.current}
                past={reviewerRole.past}
                selected={props.personName}
                people={props.people}
                busy={props.roleBusy}
                onChange={(person) => props.onAssignRole('reviewer', person)}
              />
              <div>
                <span className="text-slate-500">Автор: </span>
                <span className={owns([row.author], props.personName) ? 'font-bold' : ''}>{row.author || '—'}</span>
              </div>
            </div>
            <div className="max-w-[40%] shrink-0 self-center px-1 text-center text-[1.5em] font-bold leading-tight text-slate-800">
              {row.currentStatus || '—'}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5 text-right">
              <div>
                <span className="text-slate-500">Создана: </span>
                {dayOf(row.createdAt)}
              </div>
              <div>
                <span className="text-slate-500">Взята: </span>
                {dayOf(taken)}
              </div>
              <div>
                <span className="text-slate-500">Завершена: </span>
                {dayOf(row.finalStatusAt)}
              </div>
            </div>
          </div>
          <div className="mt-2 flex justify-center gap-1">
            {(
              [
                ['description', 'Описание'],
                ['comment', 'Последний комментарий'],
                ['stats', 'Статистика'],
              ] as const
            ).map(([part, label]) => (
              <button
                key={part}
                type="button"
                className={`rounded border px-1.5 py-0.5 text-[10px] ${storyPart === part ? 'border-slate-400 bg-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'}`}
                onClick={() => void loadStory(part)}
              >
                {label}
              </button>
            ))}
          </div>
          {storyBusy && storyPart && (
            <div className="mt-2 px-6">
              <LoadBar
                label={
                  storyPart === 'description'
                    ? 'Загрузка описания…'
                    : storyPart === 'comment'
                      ? 'Загрузка последнего комментария…'
                      : 'Загрузка статистики…'
                }
              />
            </div>
          )}
          {storyFailed && storyPart && <div className="mt-1 px-6 text-slate-400">Не загрузилось</div>}
          {story && storyPart === 'description' && (
            <div className="mt-2 px-6">
              {story.description ? (
                <TrackerMarkdown issueKey={row.key} text={story.description} />
              ) : (
                <div className="text-slate-400">Нет описания</div>
              )}
            </div>
          )}
          {story && storyPart === 'comment' && (
            <div className="mx-6 mt-2 overflow-hidden rounded border border-amber-200/80 bg-[#fffbeb] px-2 py-1.5">
              {story.commentText ? (
                <>
                  <a
                    href={story.commentUrl}
                    className="text-[10px] font-medium text-sky-700 hover:underline"
                    onClick={(event) => {
                      event.preventDefault();
                      void window.api.openExternal(story.commentUrl);
                    }}
                  >
                    Последний комментарий
                  </a>
                  {(story.commentAuthor || story.commentAt) && (
                    <div className="text-[10px] text-slate-500">
                      {[story.commentAuthor, story.commentAt ? new Date(story.commentAt).toLocaleString('ru-RU') : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  <TrackerMarkdown
                    issueKey={row.key}
                    text={story.commentText}
                    attachments={story.commentAttachments}
                  />
                </>
              ) : (
                <div className="text-slate-400">Нет комментария</div>
              )}
              <QuickComment issueKey={row.key} />
            </div>
          )}
          {storyPart === 'stats' && row.hoursLoaded && (
            <SummaryHours
              row={row}
              personId={props.personId}
              personRole={props.personRole}
              columns={props.columns}
            />
          )}
          {sprints.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1 pl-3.5">
              {sprints.map((sprint) => (
                <span key={sprint} className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-600">
                  {sprint}
                </span>
              ))}
            </div>
          )}
          <TaskActivity row={row} />
        </div>
      )}
      {showNote && (
        <SummaryNote
          ref={noteRef}
          note={props.note}
          editing={editingNote}
          onEdit={() => setEditingNote(true)}
          onSave={(body) => {
            setEditingNote(false);
            props.onNoteSave(body);
          }}
        />
      )}
    </div>
  );
}

function TaskActivity(props: { row: SummaryRow }) {
  const when = actionStamp(props.row.lastActionAt);
  const action = [props.row.lastActionText, props.row.lastActionBy, when].filter(Boolean).join(' · ') || '—';
  return (
    <div className="mt-1.5 pl-3.5 text-[11px] text-slate-600">
      <span className="text-slate-500">Последнее действие: </span>
      {action}
    </div>
  );
}

function actionStamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function RoleLine(props: {
  role: IssueRole;
  current: string;
  past: string[];
  selected: string;
  people: Developer[];
  busy: boolean;
  onChange: (person: Developer | null) => void;
}) {
  const label = issueRoleLabel(props.role);
  const held = Boolean(props.current.trim());
  return (
    <div>
      <RolePick
        role={props.role}
        current={props.current}
        people={props.people}
        busy={props.busy}
        onChange={props.onChange}
      >
        {held ? (
          <span className="text-slate-500">
            {label}: <span className={sameName(props.current, props.selected) ? 'font-bold text-slate-800' : 'text-slate-800'}>{props.current}</span>
          </span>
        ) : (
          <span className="text-red-300 line-through">{label}</span>
        )}
      </RolePick>
      {props.past.length > 0 && (
        <span className="text-slate-400">
          {' ('}
          {props.past.map((name, index) => (
            <span key={`${name}-${index}`}>
              {index > 0 ? ', ' : ''}
              <span className={`line-through ${sameName(name, props.selected) ? 'font-bold text-slate-500' : ''}`}>
                {name}
              </span>
            </span>
          ))}
          {')'}
        </span>
      )}
    </div>
  );
}

function CollapsedRole(props: {
  role: IssueRole;
  current: string;
  past: string[];
  selected: string;
  people: Developer[];
  busy: boolean;
  onChange: (person: Developer | null) => void;
}) {
  const pastHit = props.past.find((name) => sameName(name, props.selected));
  const label = issueRoleLabel(props.role);
  return (
    <RolePick
      role={props.role}
      current={props.current}
      people={props.people}
      busy={props.busy}
      className="inline-flex w-fit max-w-full min-w-0 justify-self-start"
      onChange={props.onChange}
    >
      {pastHit ? (
        <RoleName
          role={label}
          name={pastHit}
          strike
          tip={`${label}: ${props.current || '—'}`}
          className="font-bold text-slate-500"
        />
      ) : (
        <RoleName
          role={label}
          name={props.current}
          className={sameName(props.current, props.selected) ? 'font-bold text-slate-800' : ''}
        />
      )}
    </RolePick>
  );
}

function timeClass(row: SummaryRow, kind: SummaryRow['columns'][number]['kind']): string {
  if (row.emphasizeTesting && kind === 'testing') return 'font-bold';
  if (row.emphasizeWork && kind === 'work') return 'font-bold';
  if (row.emphasizeReview && kind === 'review') return 'font-bold';
  return '';
}

function formatStamp(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU');
}

function sortRows(rows: SummaryRow[], sort: SummarySort): SummaryRow[] {
  if (sort.key === 'activity' || sort.key === 'priority') {
    return [...rows].sort((a, b) => {
      const cmp =
        sort.key === 'priority'
          ? cmpMissingLast(priorityOrderOf(a), priorityOrderOf(b), sort.dir)
          : cmpMissingLast(activityStamp(a), activityStamp(b), sort.dir);
      return cmp || a.key.localeCompare(b.key);
    });
  }
  const key = sort.key;
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => compareRows(a, b, key) * dir || a.key.localeCompare(b.key));
}

function compareRows(a: SummaryRow, b: SummaryRow, key: Exclude<SummarySortKey, 'activity' | 'priority'>): number {
  if (key === 'number') return issueNumber(a.key) - issueNumber(b.key);
  if (key === 'assignee') return a.assignee.localeCompare(b.assignee, 'ru');
  if (key === 'summary') return a.summary.localeCompare(b.summary, 'ru');
  const left = key === 'taken' ? a.takenAt || a.receivedAt : key === 'done' ? a.finalStatusAt : a.createdAt;
  const right = key === 'taken' ? b.takenAt || b.receivedAt : key === 'done' ? b.finalStatusAt : b.createdAt;
  return stampValue(left) - stampValue(right);
}

function activityStamp(row: SummaryRow): number | null {
  const iso = row.lastActivityAt || row.lastCommentAt || row.currentStatusAt || row.finalStatusAt || row.receivedAt || row.createdAt;
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : null;
}

function cmpMissingLast(a: number | null, b: number | null, dir: ListSortDir): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return dir === 'asc' ? a - b : b - a;
}

function issueNumber(key: string): number {
  const match = /-(\d+)$/.exec(key);
  return match ? Number(match[1]) : 0;
}

function stampValue(iso: string | null | undefined): number {
  if (!iso) return 0;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
}

function statusMarkColor(
  columns: BoardColumnConfig[],
  boardLocalId: number | null | undefined,
  statusKey: string,
  display: string,
): string {
  const onBoard = columns.filter((column) => boardLocalId == null || column.boardLocalId === boardLocalId);
  const named = display.trim();
  const match =
    onBoard.find((column) => sourceStatusesOf(column).some((status) => status.key === statusKey)) ||
    (named
      ? onBoard.find(
          (column) =>
            column.statusDisplay === named ||
            column.alias === named ||
            column.columnName === named ||
            sourceStatusesOf(column).some((status) => status.display === named),
        )
      : undefined);
  return match?.color || '#94a3b8';
}

function markerColor(row: SummaryRow, columns: BoardColumnConfig[]): string {
  return statusMarkColor(columns, row.boardLocalId, row.statusKey || '', row.currentStatus);
}

function remapSummaryText(name: string, developers: Developer[]): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '—') return name;
  return resolvePersonDisplayName(null, trimmed, developers) || trimmed;
}

function remapSummaryRow(row: SummaryRow, developers: Developer[]): SummaryRow {
  const mapList = (list?: string[]) => list?.map((item) => remapSummaryText(item, developers));
  return {
    ...row,
    assignee: remapSummaryText(row.assignee, developers),
    reviewer: remapSummaryText(row.reviewer, developers),
    qa: remapSummaryText(row.qa, developers),
    author: remapSummaryText(row.author, developers),
    assignees: mapList(row.assignees),
    qas: mapList(row.qas),
    reviewers: mapList(row.reviewers),
    shuffles: row.shuffles.map((item) => ({
      ...item,
      title: item.title.replace(/((?:был|стал)\s+)(.+)$/, (_match, prefix: string, name: string) => {
        return prefix + remapSummaryText(name, developers);
      }),
    })),
  };
}

function focusSummaryRow(row: SummaryRow, person: Developer): SummaryRow {
  const name = person.displayName.trim();
  const ends = (list: string[] | undefined, fallback: string) => {
    const names = namesOf(list, fallback);
    return { first: names[0] || '', last: names[names.length - 1] || '' };
  };
  const assignee = ends(row.assignees, row.assignee);
  const qa = ends(row.qas, row.qa);
  const reviewer = ends(row.reviewers, row.reviewer);
  const shuffles: SummaryRow['shuffles'] = [];
  const push = (role: SummaryRow['shuffles'][number]['role'], label: string, first: string, last: string) => {
    if (first && first !== name) shuffles.push({ role, tone: 'success', title: `${label} сначала был ${first}` });
    if (last && last !== name) shuffles.push({ role, tone: 'danger', title: `${label} стал ${last}` });
  };
  push('assignee', 'Исполнитель', assignee.first, assignee.last);
  push('qa', 'Тестировщик', qa.first, qa.last);
  push('reviewer', 'Ревьюер', reviewer.first, reviewer.last);
  return {
    ...row,
    shuffles,
    emphasizeTesting: person.role === 'qa',
    emphasizeWork: person.role === 'developer' && owns(namesOf(row.assignees, row.assignee), name),
    emphasizeReview: person.role === 'developer' && owns(namesOf(row.reviewers, row.reviewer), name),
  };
}

function findMatrixIssue(matrix: BoardMatrix, issueKey: string): TrackerIssue | null {
  for (const row of matrix.developers) {
    for (const issues of Object.values(row.issuesByColumn)) {
      const found = issues.find((issue) => issue.key === issueKey);
      if (found) return found;
    }
  }
  return null;
}

function roleDisplay(issue: TrackerIssue, role: IssueRole): string | null {
  if (role === 'assignee') return issue.assigneeDisplay;
  if (role === 'reviewer') return issue.reviewerDisplay;
  return issue.qaDisplay;
}

function patchSummaryRole(row: SummaryRow, role: IssueRole, display: string | null): SummaryRow {
  const next = (display || '').trim();
  const field = role === 'assignee' ? 'assignee' : role === 'reviewer' ? 'reviewer' : 'qa';
  const listField = role === 'assignee' ? 'assignees' : role === 'reviewer' ? 'reviewers' : 'qas';
  const names = namesOf(row[listField], row[field]);
  const list = next ? [...names.filter((name) => name !== next), next] : names;
  return { ...row, [field]: next || '—', [listField]: list };
}

function namesOf(list: string[] | undefined, fallback: string): string[] {
  const names = (list || []).map((name) => name.trim()).filter((name) => name && name !== '—');
  if (names.length) return names;
  const single = fallback.trim();
  return single && single !== '—' ? [single] : [];
}

function owns(names: string[], personName: string): boolean {
  const target = personName.trim();
  return Boolean(target) && names.some((name) => name.trim() === target);
}

function sprintNames(row: SummaryRow): string[] {
  const source = row.sprints?.length ? row.sprints : [row.receivedSprint, row.currentSprint];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of source) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === '—' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function RoleName(props: { role: string; name?: string; className?: string; strike?: boolean; tip?: string }) {
  const value = (props.name || '').trim();
  if (!value) {
    return <span className="min-w-0 justify-self-start truncate text-red-300 line-through">{props.role}</span>;
  }
  return (
    <InstantTip
      text={props.tip || props.role}
      className={`inline-flex w-fit max-w-full min-w-0 cursor-help justify-self-start ${props.className || ''}`}
    >
      <span className={`truncate ${props.strike ? 'line-through' : ''}`} style={{ cursor: 'help' }}>
        {value}
      </span>
    </InstantTip>
  );
}

function sameName(name: string | undefined, personName: string): boolean {
  const value = (name || '').trim();
  const target = personName.trim();
  return Boolean(value && target && value === target);
}

function splitRole(list: string[] | undefined, current: string): { current: string; past: string[] } {
  const names = namesOf(list, current);
  const now = current.trim();
  if (!now || now === '—') return { current: '', past: names };
  return { current: now, past: names.filter((name) => name !== now) };
}

function summaryFrame(row: SummaryRow, person: Developer | null, columns: BoardColumnConfig[]): SummaryFrame {
  if (columnOf(row, columns)?.ownerRole === 'developer') return 'success';
  if (person && (row.otherIds || []).includes(person.id) && !(row.workIds || []).includes(person.id) && !(row.goalIds || []).includes(person.id) && !(row.indirectIds || []).includes(person.id)) {
    return 'plain';
  }
  if (cardKind(row, person, columns) === 'activity' || cardKind(row, person, columns) === 'plan') return 'gold';
  if (person && (row.indirectIds || []).includes(person.id)) return 'gold';
  return 'plain';
}

export const SummaryNote = forwardRef(function SummaryNote(
  props: {
    note: string;
    editing: boolean;
    onEdit: () => void;
    onSave: (body: string) => void;
  },
  ref: Ref<MarkdownHandle>,
) {
  const surface = useRef<MarkdownHandle>(null);
  const [draft, setDraft] = useState(props.note);
  const editingNow = useRef(props.editing);
  if (editingNow.current !== props.editing) {
    editingNow.current = props.editing;
    if (props.editing) setDraft(props.note);
  }
  useImperativeHandle(ref, () => ({
    read: () => (props.editing ? surface.current?.read() ?? draft : props.note).replace(/\s+$/, ''),
  }));
  const saveButton = (
    <button
      type="button"
      title={props.editing ? 'Сохранить' : 'Редактировать'}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-white ${
        props.editing
          ? 'border-emerald-600 bg-emerald-600 hover:border-emerald-700 hover:bg-emerald-700'
          : 'border-sky-600 bg-sky-600 hover:border-sky-700 hover:bg-sky-700'
      }`}
      onClick={() => {
        if (!props.editing) {
          props.onEdit();
          return;
        }
        props.onSave((surface.current?.read() ?? draft).replace(/\s+$/, ''));
      }}
    >
      {props.editing ? <CheckSquareIcon className="h-3.5 w-3.5" /> : <EditIcon className="h-3.5 w-3.5" />}
    </button>
  );
  return (
    <div className="mt-1.5 border-t border-slate-100 px-2 pb-2 pt-1.5" onClick={(event) => event.stopPropagation()}>
      <div className="text-[11px] font-medium text-slate-700">Примечание</div>
      {props.editing ? (
        <div className="pt-1">
          <MarkdownSurface
            ref={surface}
            draft={draft}
            onDraft={setDraft}
            resetKey="edit"
            placeholder="Примечание к задаче"
            leading={saveButton}
          />
        </div>
      ) : (
        <div className="mt-1 flex items-stretch gap-1.5">
          {saveButton}
          <div
            className="summary-note markdown-body min-w-0 flex-1 p-0 text-xs leading-snug"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(props.note) }}
          />
        </div>
      )}
    </div>
  );
});

function periodDayCount(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!from) return null;
  const start = new Date(from);
  const end = to ? new Date(to) : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const ms =
    Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) -
    Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  return Math.max(0, Math.round(ms / 86_400_000));
}

function dayOf(iso: string | null | undefined): string {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const date = new Date(iso);
    if (!Number.isNaN(date.getTime())) {
      return `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`;
    }
  }
  return '—';
}

function hourCount(ms: number): string {
  const hours = Math.max(0, ms / 3_600_000);
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
}

function ownStay(
  column: SummaryRow['columns'][number] | undefined,
  personId: number | null,
  role: Developer['role'] | null,
): { own: number; total: number; split: boolean } {
  const total = column?.ms || 0;
  if (personId == null || !column) return { own: total, total, split: false };
  const key = String(personId);
  const author = column.byAuthor?.[key] || 0;
  const own =
    role === 'qa'
      ? (column.byQa?.[key] || 0) + author
      : (column.byAssignee?.[key] || 0) + (column.byReviewer?.[key] || 0) + author;
  return { own, total, split: true };
}

export function SummaryHours(props: {
  row: SummaryRow;
  personId: number | null;
  personRole: Developer['role'] | null;
  columns: BoardColumnConfig[];
}) {
  const recorded = new Map(props.row.columns.map((column) => [column.statusKey, column]));
  const ordered = props.columns
    .filter(
      (column) =>
        column.enabled &&
        (props.row.boardLocalId == null || column.boardLocalId === props.row.boardLocalId),
    )
    .flatMap((column) => {
      const sources = sourceStatusesOf(column);
      if (sources.length === 1 && sources[0].key === column.statusKey) return [column];
      return sources.map((status) => ({
        ...column,
        statusKey: status.key,
        statusDisplay: status.display || column.statusDisplay,
      }));
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
  let frontier = -1;
  ordered.forEach((column, index) => {
    if (column.statusKey === props.row.statusKey || recorded.has(column.statusKey)) frontier = index;
  });
  const lines = ordered.map((column, index) => {
    const spent = recorded.get(column.statusKey);
    return {
      key: column.statusKey,
      label: spent?.label || column.statusDisplay || column.alias || column.statusKey,
      kind: spent?.kind || 'other',
      duty: column.duty || '',
      reached: index <= frontier,
      stay: ownStay(spent, props.personId, props.personRole),
    };
  });
  const extras = props.row.columns
    .filter((extra) => !lines.some((line) => line.key === extra.statusKey))
    .map((extra) => ({
      key: extra.statusKey,
      label: extra.label,
      kind: extra.kind,
      duty: '',
      reached: true,
      stay: ownStay(extra, props.personId, props.personRole),
    }));
  const firstAhead = lines.findIndex((line) => !line.reached);
  if (extras.length) {
    if (firstAhead < 0) lines.push(...extras);
    else lines.splice(firstAhead, 0, ...extras);
  }
  const split = lines.some((line) => line.stay.split);
  const showAi = lines.some((line) => line.duty === 'ai');
  const reachedLines = lines.filter((line) => line.reached);
  const ownTotal = reachedLines.reduce((sum, line) => sum + (line.duty === 'ai' ? 0 : line.stay.own), 0);
  const allTotal = reachedLines.reduce((sum, line) => sum + line.stay.total, 0);
  const aiTotal = reachedLines.reduce((sum, line) => sum + (line.duty === 'ai' ? line.stay.total : 0), 0);
  if (!lines.length) return null;
  const cell = (line: (typeof lines)[number], ms: number) => (line.reached ? hourCount(ms) : '—');
  const hover = 'group-hover:bg-sky-100';
  return (
    <div className="my-2.5 px-6">
      <table className="w-full text-[11px] leading-snug">
        <thead>
          <tr className="text-[10px] font-medium text-slate-400">
            <th className="py-0.5 pl-2.5 text-left font-medium">Статус</th>
            <th className="py-0.5 pr-2.5 text-right font-medium">{split ? 'Часы (личные)' : 'Часы (общие)'}</th>
            {split && <th className="py-0.5 pr-2.5 text-right font-medium">Часы (общие)</th>}
            {showAi && <th className="py-0.5 pr-2.5 text-right font-medium">ИИ</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => {
            const stripe = index % 2 === 1 ? 'bg-slate-100' : '';
            const own = line.duty === 'ai' ? null : line.stay.own;
            return (
              <tr key={line.key} className={`group ${stripe} hover:bg-sky-100 ${timeClass(props.row, line.kind)}`}>
                <td className={`py-0.5 pl-2.5 text-left ${hover}`}>{line.label}</td>
                <td className={`py-0.5 pr-2.5 text-right font-medium tabular-nums ${hover}`}>
                  {own == null ? '—' : cell(line, own)}
                </td>
                {split && (
                  <td className={`py-0.5 pr-2.5 text-right tabular-nums text-slate-400 ${hover}`}>
                    {cell(line, line.stay.total)}
                  </td>
                )}
                {showAi && (
                  <td className={`py-0.5 pr-2.5 text-right tabular-nums text-slate-400 ${hover}`}>
                    {line.duty === 'ai' ? cell(line, line.stay.total) : '—'}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-200 font-semibold text-slate-700">
            <td className="py-0.5 pl-2.5 text-left">Total</td>
            <td className="py-0.5 pr-2.5 text-right tabular-nums">{hourCount(ownTotal)}</td>
            {split && <td className="py-0.5 pr-2.5 text-right tabular-nums text-slate-400">{hourCount(allTotal)}</td>}
            {showAi && <td className="py-0.5 pr-2.5 text-right tabular-nums text-slate-400">{hourCount(aiTotal)}</td>}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function summaryToggleClass(on: boolean, disabled: boolean, tone: 'default' | 'primary' = 'default'): string {
  const base = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium shadow-sm';
  if (disabled) return `${base} cursor-default border-slate-200 bg-slate-100 text-slate-300 shadow-none`;
  if (!on) return `${base} border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-100`;
  if (tone === 'primary') return `${base} border-sky-600 bg-sky-600 text-white hover:border-sky-700 hover:bg-sky-700`;
  return `${base} border-slate-800 bg-slate-800 text-white hover:bg-slate-700`;
}

function summaryBoardBadges(
  rows: SummaryRow[],
  boards: SavedBoard[],
  extra: Array<{ boardLocalId: number | null }> = [],
) {
  const counts = new Map<number, number>();
  for (const row of [...rows, ...extra]) {
    if (row.boardLocalId == null) continue;
    counts.set(row.boardLocalId, (counts.get(row.boardLocalId) || 0) + 1);
  }
  return boards
    .filter((board) => board.enabled && (counts.get(board.id) || 0) > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((board) => ({
      id: board.id,
      label: (board.alias || '').trim() || board.name,
      color: (board.color || '').trim() || FILTER_BADGE_GRAY,
      count: counts.get(board.id) || 0,
    }));
}

function summaryStatusBadges(
  rows: SummaryRow[],
  boardId: number,
  columns: BoardColumnConfig[],
  extra: Array<{ boardLocalId: number | null; statusKey: string }> = [],
) {
  const counts = new Map<string, number>();
  const add = (key: string) => {
    if (!key || !columns.some((column) => column.statusKey === key)) return;
    counts.set(key, (counts.get(key) || 0) + 1);
  };
  for (const row of rows) {
    if (row.boardLocalId !== boardId) continue;
    add(rowStatusKey(row, columns));
  }
  for (const row of extra) {
    if (row.boardLocalId !== boardId) continue;
    add(row.statusKey);
  }
  const seen = new Set<string>();
  const badges: Array<{ key: string; label: string; color: string; count: number }> = [];
  for (const column of columns) {
    if (seen.has(column.statusKey)) continue;
    const count = counts.get(column.statusKey) || 0;
    if (!count) continue;
    seen.add(column.statusKey);
    badges.push({
      key: column.statusKey,
      label: (column.alias || '').trim() || column.statusDisplay || column.columnName || column.statusKey,
      color: (column.color || '').trim() || FILTER_BADGE_GRAY,
      count,
    });
  }
  return badges;
}

function rowStatusKey(row: SummaryRow, columns: BoardColumnConfig[]): string {
  const bySource = columns.find((column) => sourceStatusesOf(column).some((status) => status.key === row.statusKey));
  if (bySource) return bySource.statusKey;
  if (row.statusKey && columns.some((column) => column.statusKey === row.statusKey)) return row.statusKey;
  const match = columns.find(
    (column) =>
      column.statusDisplay === row.currentStatus ||
      column.alias === row.currentStatus ||
      column.columnName === row.currentStatus ||
      sourceStatusesOf(column).some((status) => status.display === row.currentStatus),
  );
  return match?.statusKey || '';
}

function personHit(person: Developer, value: string | null | undefined): boolean {
  const name = (value || '').trim().toLowerCase();
  if (!name) return false;
  return [person.displayName, person.login].some((item) => item.trim().toLowerCase() === name);
}

type CardKind = 'plan' | 'activity';

function hadActivity(row: SummaryRow): boolean {
  return row.activeInPeriod !== false;
}

function columnOf(row: SummaryRow, columns: BoardColumnConfig[]): BoardColumnConfig | undefined {
  return columns.find(
    (column) =>
      column.enabled &&
      (column.statusKey === (row.statusKey || '') ||
        sourceStatusesOf(column).some((status) => status.key === row.statusKey)) &&
      (row.boardLocalId == null || column.boardLocalId === row.boardLocalId),
  );
}

function isPlanFor(column: BoardColumnConfig | undefined, row: SummaryRow, person: Developer): boolean {
  if (!column) return false;
  if (person.role === 'qa' && column.duty === 'testing' && personHit(person, row.qa)) return true;
  if (person.role === 'developer' && column.duty === 'review' && personHit(person, row.reviewer)) return true;
  if (person.role === 'developer' && column.duty === 'development' && personHit(person, row.assignee)) return true;
  return false;
}

function standsWith(column: BoardColumnConfig, row: SummaryRow, person: Developer): boolean {
  if (column.ownerRole === 'developer') return personHit(person, row.assignee);
  if (column.ownerRole === 'qa') return personHit(person, row.qa);
  return false;
}

function cardKind(row: SummaryRow, person: Developer | null, columns: BoardColumnConfig[]): CardKind | null {
  const column = columnOf(row, columns);
  if (!person) return hadActivity(row) ? 'activity' : 'plan';
  if ((row.workIds || []).includes(person.id)) return 'activity';
  if ((row.goalIds || []).includes(person.id)) return 'plan';
  if (row.workIds || row.goalIds) return null;
  if ((row.changedByIds || []).includes(person.id)) return 'activity';
  if (column?.ownerRole && column.ownerRole === person.role && standsWith(column, row, person)) {
    return hadActivity(row) ? 'activity' : 'plan';
  }
  if (!hadActivity(row) && isPlanFor(column, row, person)) return 'plan';
  return null;
}

export function summaryCardVisible(
  row: SummaryRow,
  person: Developer | null,
  columns: BoardColumnConfig[],
  people: Developer[],
  flags: { plans: boolean; activity: boolean; indirect: boolean; other?: boolean },
): boolean {
  return cardVisible(row, person, columns, people, flags);
}

export function summaryHoldBasket(
  row: SummaryRow,
  person: Developer | null,
  columns: BoardColumnConfig[],
  people: Developer[],
  flags: { plans: boolean; activity: boolean; indirect: boolean; other?: boolean },
): 'indirect' | 'other' | null {
  if (!person) return null;
  if (cardVisible(row, person, columns, people, flags)) return null;
  if (cardVisible(row, person, columns, people, { ...flags, indirect: true })) return 'indirect';
  if (cardVisible(row, person, columns, people, { ...flags, other: true })) return 'other';
  return null;
}

function cardVisible(
  row: SummaryRow,
  person: Developer | null,
  columns: BoardColumnConfig[],
  people: Developer[],
  flags: { plans: boolean; activity: boolean; indirect: boolean; other?: boolean },
): boolean {
  if (!person) {
    if (hadActivity(row)) return flags.activity;
    return flags.plans && people.some((item) => isPlanFor(columnOf(row, columns), row, item));
  }
  if (row.workIds || row.goalIds || row.otherIds) {
    if ((row.workIds || []).includes(person.id) && flags.activity) return true;
    if ((row.goalIds || []).includes(person.id) && flags.plans) return true;
    if ((row.indirectIds || []).includes(person.id) && flags.indirect) return true;
    if ((row.otherIds || []).includes(person.id) && flags.other) return true;
    return false;
  }
  if ((row.indirectIds || []).includes(person.id)) return flags.indirect;
  const kind = cardKind(row, person, columns);
  if (kind === 'activity') return flags.activity;
  if (kind === 'plan') return flags.plans;
  return false;
}
