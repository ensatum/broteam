import { sourceStatusesOf } from './boardColumns';
import { daysSince, finalColumnKeys, issueIsBoardDone } from './columnMeta';
import { isAboveNormalPriority, priorityOrderOf } from './priority';
import { shiftIsoDate } from './summary';
import type { BoardColumnConfig, BoardMatrix, ColumnDuty, TrackerIssue } from './types';

export const METRICS_NO_SPRINT = -1;
export const METRICS_DAY_PX = 32;
export const METRICS_GRID_PAD = 120;

export type MetricsRole = 'assignee' | 'reviewer' | 'qa';
export type MetricsUnit = 'points' | 'tasks';
export type MetricsStage = 'done' | 'active' | 'ahead';
export type PersonGroup = 'behind' | 'middle' | 'closed';

export type SprintChoice = {
  id: number;
  name: string;
  start: string | null;
  end: string | null;
};

export type MetricsTask = {
  key: string;
  summary: string;
  url: string;
  points: number | null;
  priorityDisplay: string | null;
  priorityOrder: number | null;
  important: boolean;
  status: string;
  days: number | null;
  assignee: string;
  reviewer: string;
  qa: string;
  deadline: string | null;
  created: string | null;
  statusDay: string | null;
  stage: MetricsStage;
  person: string;
  stripe: string | null;
  stripeWidth: number;
};

export type StageTotals = {
  donePoints: number;
  activePoints: number;
  aheadPoints: number;
  doneTasks: number;
  activeTasks: number;
  aheadTasks: number;
};

export type PersonRow = StageTotals & {
  name: string;
  estimated: number;
  remainingPoints: number;
  live: number;
  importantTotal: number;
  importantDone: number;
  importantAhead: number;
  importantAheadPoints: number;
  group: PersonGroup;
};

export type VerdictNote = {
  tone: 'ok' | 'warn' | 'info';
  text: string;
  tip?: string;
};

export type MetricsModel = {
  tasks: MetricsTask[];
  start: string | null;
  end: string | null;
  today: string;
  hasDates: boolean;
  dayLabel: string | null;
  spanLabel: string | null;
  roleNote: string;
  priorityKnown: boolean;
  pointsDone: number;
  pointsEstimated: number;
  tasksDone: number;
  tasksLive: number;
  importantDone: number;
  importantLive: number;
  importantPointsDone: number;
  importantPoints: number;
  unestimated: number;
  cancelled: number;
  addedPoints: number;
  addedTasks: number;
  notes: VerdictNote[];
  bar: StageTotals;
  people: PersonRow[];
};

export type CalendarChip = {
  key: string;
  left: number;
  width: number;
  lane: number;
  trackLeft: number | null;
  trackWidth: number | null;
  placeNote: string;
};

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const PACE_TIP =
  'Закрытые очки делятся на дни от старта до сегодня включительно. Оставшиеся очки делятся на дни после сегодня.';

export function formatPoints(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

export function chipWidthPx(unit: MetricsUnit, points: number | null): number {
  if (unit === 'tasks') return 36;
  const value = points == null || !Number.isFinite(points) ? 0 : Math.max(0, points);
  return Math.round(20 + value * 6);
}

export function matrixIssues(matrix: BoardMatrix): TrackerIssue[] {
  const seen = new Set<string>();
  const issues: TrackerIssue[] = [];
  for (const row of matrix.developers) {
    for (const list of Object.values(row.issuesByColumn)) {
      for (const issue of list) {
        if (seen.has(issue.key)) continue;
        seen.add(issue.key);
        issues.push(issue);
      }
    }
  }
  return issues;
}

export function sprintChoices(matrix: BoardMatrix, issues: TrackerIssue[]): SprintChoice[] {
  const byId = new Map<number, SprintChoice>();
  for (const sprint of matrix.sprintCounts) {
    byId.set(sprint.id, {
      id: sprint.id,
      name: sprint.name,
      start: dayOf(sprint.startDate),
      end: dayOf(sprint.endDate),
    });
  }
  for (const issue of issues) {
    if (issue.sprintId == null || byId.has(issue.sprintId)) continue;
    byId.set(issue.sprintId, {
      id: issue.sprintId,
      name: issue.sprintName || `Спринт ${issue.sprintId}`,
      start: null,
      end: null,
    });
  }
  const list = [...byId.values()].sort((a, b) => {
    const ae = a.end || a.start || '';
    const be = b.end || b.start || '';
    if (ae !== be) return be.localeCompare(ae);
    return b.id - a.id;
  });
  if (issues.some((issue) => issue.sprintId == null)) {
    list.push({ id: METRICS_NO_SPRINT, name: 'Без спринта', start: null, end: null });
  }
  return list;
}

export function preferredSprintId(matrix: BoardMatrix, choices: SprintChoice[]): number | null {
  const titled = choices.find((choice) => choice.id !== METRICS_NO_SPRINT && choice.name === matrix.sprintTitle);
  if (titled) return titled.id;
  const start = dayOf(matrix.sprintStartDate);
  if (start) {
    const dated = choices.find((choice) => choice.start === start);
    if (dated) return dated.id;
  }
  return choices.find((choice) => choice.id !== METRICS_NO_SPRINT)?.id ?? choices[0]?.id ?? null;
}

export function issuesInSprint(issues: TrackerIssue[], sprintId: number): TrackerIssue[] {
  if (sprintId === METRICS_NO_SPRINT) return issues.filter((issue) => issue.sprintId == null);
  return issues.filter((issue) => issue.sprintId === sprintId);
}

export function formatSpan(start: string, end: string): string {
  const [, ms, ds] = start.split('-').map(Number);
  const [, me, de] = end.split('-').map(Number);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${ds}–${de} ${MONTHS[me - 1]}`;
  return `${ds} ${MONTHS[ms - 1]} – ${de} ${MONTHS[me - 1]}`;
}

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  let cursor = from;
  while (cursor <= to && days.length < 62) {
    days.push(cursor);
    cursor = shiftIsoDate(cursor, 1);
  }
  return days;
}

export function calendarChips(
  tasks: MetricsTask[],
  days: string[],
  today: string,
  unit: MetricsUnit,
): CalendarChip[] {
  if (!days.length) return [];
  const last = days.length - 1;
  const drafts: Array<Omit<CalendarChip, 'lane'>> = [];
  for (const task of tasks) {
    if (task.stage === 'ahead') continue;
    const width = chipWidthPx(unit, task.points);
    if (task.stage === 'done') {
      if (!task.statusDay || !days.includes(task.statusDay)) continue;
      drafts.push({
        key: task.key,
        left: days.indexOf(task.statusDay) * METRICS_DAY_PX,
        width,
        trackLeft: null,
        trackWidth: null,
        placeNote: 'День, когда текущий статус начался.',
      });
      continue;
    }
    if (today < days[0]) continue;
    const endIndex = today >= days[last] ? last : Math.max(0, days.indexOf(today));
    const startIndex = task.statusDay ? clampDay(task.statusDay, days) : endIndex;
    const from = Math.min(startIndex, endIndex);
    const to = Math.max(startIndex, endIndex);
    const trackLeft = from * METRICS_DAY_PX;
    const trackRight = (to + 1) * METRICS_DAY_PX;
    drafts.push({
      key: task.key,
      left: Math.max(0, trackRight - width),
      width,
      trackLeft: task.statusDay ? trackLeft : null,
      trackWidth: task.statusDay ? trackRight - trackLeft : null,
      placeNote: task.statusDay ? `В этом статусе с ${task.statusDay}.` : 'Дня входа в статус нет.',
    });
  }
  drafts.sort((a, b) => a.left - b.left || a.key.localeCompare(b.key));
  const laneEnds: number[] = [];
  const chips: CalendarChip[] = [];
  for (const draft of drafts) {
    const boxLeft = draft.trackLeft == null ? draft.left : Math.min(draft.left, draft.trackLeft);
    const boxRight = Math.max(
      draft.left + draft.width,
      (draft.trackLeft ?? draft.left) + (draft.trackWidth ?? draft.width),
    );
    let lane = laneEnds.findIndex((end) => end <= boxLeft);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(boxRight);
    } else {
      laneEnds[lane] = boxRight;
    }
    chips.push({ ...draft, lane });
  }
  return chips;
}

export function isCalendarTask(task: MetricsTask, days: string[], today: string): boolean {
  if (!days.length || task.stage === 'ahead') return false;
  if (task.stage === 'done') return task.statusDay != null && days.includes(task.statusDay);
  return today >= days[0];
}

export function aheadRank(a: MetricsTask, b: MetricsTask): number {
  const important = Number(b.important) - Number(a.important);
  if (important) return important;
  const da = a.deadline || '9999-99-99';
  const db = b.deadline || '9999-99-99';
  if (da !== db) return da < db ? -1 : 1;
  const pa = a.priorityOrder ?? -1;
  const pb = b.priorityOrder ?? -1;
  if (pa !== pb) return pb - pa;
  return a.key.localeCompare(b.key);
}

export function buildMetrics(input: {
  issues: TrackerIssue[];
  columns: BoardColumnConfig[];
  boardLocalId: number | null;
  sprint: SprintChoice;
  role: MetricsRole;
  today: string;
}): MetricsModel {
  const duties = dutyLookup(input.columns);
  const hasReview = input.columns.some((column) => column.duty === 'review');
  const hasTesting = input.columns.some((column) => column.duty === 'testing');
  const finalKeys = finalColumnKeys(input.columns, input.boardLocalId);
  const start = input.sprint.start;
  const end = input.sprint.end;
  const dated = start != null && end != null && start <= end;
  const tasks: MetricsTask[] = [];
  let cancelled = 0;
  let priorityKnown = false;
  const peopleMap = new Map<string, PersonRow>();

  for (const issue of input.issues) {
    if (issue.priorityKey || issue.priorityDisplay || issue.priorityOrder != null) priorityKnown = true;
    const duty = duties.get(issue.statusKey) || '';
    const boardDone = issueIsBoardDone(issue, undefined, finalKeys);
    const stage = stageOf(issue, input.role, duty, boardDone, hasReview, hasTesting);
    if (stage === 'cancelled') {
      cancelled += 1;
      continue;
    }
    const points = issue.storyPoints == null || !Number.isFinite(issue.storyPoints) ? null : issue.storyPoints;
    const stripe = priorityStripe(issue);
    const task: MetricsTask = {
      key: issue.key,
      summary: issue.summary,
      url: issue.url,
      points,
      priorityDisplay: (issue.priorityDisplay || '').trim() || null,
      priorityOrder: priorityOrderOf(issue),
      important: isAboveNormalPriority(issue),
      status: issue.statusDisplay || issue.statusKey,
      days:
        issue.daysInStatus != null && Number.isFinite(issue.daysInStatus)
          ? issue.daysInStatus
          : daysSince(issue.statusStartTime),
      assignee: cleanName(issue.assigneeDisplay),
      reviewer: cleanName(issue.reviewerDisplay),
      qa: cleanName(issue.qaDisplay),
      deadline: dayOf(issue.deadline),
      created: dayOf(issue.createdAt),
      statusDay: dayOf(issue.statusStartTime),
      stage,
      person: personName(issue, input.role),
      stripe: stripe?.color ?? null,
      stripeWidth: stripe?.width ?? 0,
    };
    tasks.push(task);
    const row = peopleMap.get(task.person) || emptyPerson(task.person);
    addTask(row, task.stage, task.points);
    if (task.important) {
      row.importantTotal += 1;
      if (task.stage === 'done') row.importantDone += 1;
      if (task.stage === 'ahead') {
        row.importantAhead += 1;
        if (task.points != null) row.importantAheadPoints += task.points;
      }
    }
    peopleMap.set(task.person, row);
  }

  const activeDays = tasks
    .filter((task) => task.stage === 'active' && task.days != null)
    .map((task) => task.days as number);
  const activeMedian = median(activeDays);
  const stalePeople = new Set<string>();
  if (activeMedian != null) {
    for (const task of tasks) {
      if (task.stage === 'active' && task.days != null && task.days > activeMedian) stalePeople.add(task.person);
    }
  }

  const people = [...peopleMap.values()];
  for (const row of people) {
    row.estimated = row.donePoints + row.activePoints + row.aheadPoints;
    row.remainingPoints = row.activePoints + row.aheadPoints;
    row.live = row.doneTasks + row.activeTasks + row.aheadTasks;
    const nothingLeft = row.activeTasks + row.aheadTasks === 0;
    const pointsClosed = row.estimated > 0 && row.remainingPoints === 0;
    const importantClosed = row.importantTotal > 0 && row.importantDone === row.importantTotal;
    const behind =
      !nothingLeft && (row.remainingPoints > row.donePoints || row.importantAhead > 0 || stalePeople.has(row.name));
    row.group = behind ? 'behind' : nothingLeft || pointsClosed || importantClosed ? 'closed' : 'middle';
  }
  people.sort(comparePeople);

  const bar = emptyTotals();
  let unestimated = 0;
  let addedTasks = 0;
  let addedPoints = 0;
  let importantDone = 0;
  let importantLive = 0;
  let importantPointsDone = 0;
  let importantPoints = 0;
  for (const task of tasks) {
    addTask(bar, task.stage, task.points);
    if (task.points == null) unestimated += 1;
    if (start && task.created && task.created > start) {
      addedTasks += 1;
      if (task.points != null) addedPoints += task.points;
    }
    if (!task.important) continue;
    importantLive += 1;
    if (task.points != null) importantPoints += task.points;
    if (task.stage !== 'done') continue;
    importantDone += 1;
    if (task.points != null) importantPointsDone += task.points;
  }

  const pointsDone = bar.donePoints;
  const pointsEstimated = bar.donePoints + bar.activePoints + bar.aheadPoints;
  const tasksDone = bar.doneTasks;
  const tasksLive = bar.doneTasks + bar.activeTasks + bar.aheadTasks;
  const remainingPoints = bar.activePoints + bar.aheadPoints;
  const notes: VerdictNote[] = [];
  if (dated && start && end) {
    if (input.today < start) notes.push({ tone: 'info', text: 'Спринт ещё не начался.' });
    else if (pointsEstimated === 0) notes.push({ tone: 'info', text: 'Оценённых очков в спринте нет.' });
    else if (input.today > end && remainingPoints > 0) {
      notes.push({ tone: 'warn', text: `Срок вышел, впереди ${ruPoints(remainingPoints)}.`, tip: PACE_TIP });
    } else if (input.today > end || remainingPoints === 0) {
      notes.push({ tone: 'ok', text: input.today > end ? 'Срок вышел, оценённые очки закрыты.' : 'Оценённые очки закрыты.' });
    } else {
      const elapsed = inclusiveDays(start, input.today);
      const left = inclusiveDays(input.today, end) - 1;
      if (left <= 0) {
        notes.push({ tone: 'warn', text: `Последний день, впереди ${ruPoints(remainingPoints)}.`, tip: PACE_TIP });
      } else {
        const pace = pointsDone / elapsed;
        const need = remainingPoints / left;
        const behind = need > pace;
        notes.push({
          tone: behind ? 'warn' : 'ok',
          text: `${ruPoints(pointsDone)} за ${ruDays(elapsed)}, впереди ${ruPoints(remainingPoints)} и ${ruDays(left)} — ${behind ? 'по очкам не успеваем' : 'по очкам успеваем'}.`,
          tip: PACE_TIP,
        });
      }
    }
  }
  if (tasks.some((task) => task.important && task.stage === 'ahead')) {
    notes.push({ tone: 'warn', text: 'Важное ещё не начато.' });
  }
  if (unestimated > 0) {
    notes.push({ tone: 'info', text: `Очки неполные: ${unestimated} ${ruCount(unestimated, 'задача', 'задачи', 'задач')} без оценки.` });
  }
  if (tasksLive === 0 && cancelled === 0) notes.push({ tone: 'info', text: 'В спринте нет задач.' });

  return {
    tasks,
    start: dated ? start : null,
    end: dated ? end : null,
    today: input.today,
    hasDates: dated,
    dayLabel: dated && start && end ? dayLabel(start, end, input.today) : null,
    spanLabel: dated && start && end ? formatSpan(start, end) : null,
    roleNote: roleNote(input.role, hasReview, hasTesting, finalKeys != null),
    priorityKnown,
    pointsDone,
    pointsEstimated,
    tasksDone,
    tasksLive,
    importantDone,
    importantLive,
    importantPointsDone,
    importantPoints,
    unestimated,
    cancelled,
    addedPoints,
    addedTasks,
    notes,
    bar,
    people,
  };
}

function dayLabel(start: string, end: string, today: string): string {
  if (today < start) return 'ещё не начался';
  if (today > end) return 'срок вышел';
  return `день ${inclusiveDays(start, today)} из ${inclusiveDays(start, end)}`;
}

function comparePeople(a: PersonRow, b: PersonRow): number {
  const order = { behind: 0, middle: 1, closed: 2 };
  const byGroup = order[a.group] - order[b.group];
  if (byGroup) return byGroup;
  if (a.group === 'behind') {
    if (a.importantAheadPoints !== b.importantAheadPoints) return b.importantAheadPoints - a.importantAheadPoints;
    if (a.remainingPoints !== b.remainingPoints) return b.remainingPoints - a.remainingPoints;
  }
  return a.name.localeCompare(b.name, 'ru');
}

function emptyPerson(name: string): PersonRow {
  return {
    ...emptyTotals(),
    name,
    estimated: 0,
    remainingPoints: 0,
    live: 0,
    importantTotal: 0,
    importantDone: 0,
    importantAhead: 0,
    importantAheadPoints: 0,
    group: 'middle',
  };
}

function emptyTotals(): StageTotals {
  return { donePoints: 0, activePoints: 0, aheadPoints: 0, doneTasks: 0, activeTasks: 0, aheadTasks: 0 };
}

function addTask(totals: StageTotals, stage: MetricsStage, points: number | null) {
  if (stage === 'done') totals.doneTasks += 1;
  else if (stage === 'active') totals.activeTasks += 1;
  else totals.aheadTasks += 1;
  if (points == null) return;
  if (stage === 'done') totals.donePoints += points;
  else if (stage === 'active') totals.activePoints += points;
  else totals.aheadPoints += points;
}

function stageOf(
  issue: TrackerIssue,
  role: MetricsRole,
  duty: ColumnDuty | '',
  boardDone: boolean,
  hasReview: boolean,
  hasTesting: boolean,
): MetricsStage | 'cancelled' {
  if (issue.statusType === 'cancelled') return 'cancelled';
  if (role === 'reviewer' && hasReview) {
    if (duty === 'review') return 'active';
    if (duty === 'testing' || duty === 'final' || boardDone) return 'done';
    return 'ahead';
  }
  if (role === 'qa' && hasTesting) {
    if (duty === 'testing') return 'active';
    if (duty === 'final' || boardDone) return 'done';
    return 'ahead';
  }
  if (boardDone) return 'done';
  if (issue.statusType === 'new') return 'ahead';
  return 'active';
}

function roleNote(role: MetricsRole, hasReview: boolean, hasTesting: boolean, usesFinal: boolean): string {
  if (role === 'reviewer') {
    return hasReview
      ? 'Снимок: кто ревьюер сейчас. Сделано — задача уже не в колонке ревью.'
      : 'На доске нет колонки с тегом Ревью. Состояние взято из статуса.';
  }
  if (role === 'qa') {
    return hasTesting
      ? 'Снимок: кто тестировщик сейчас. Сделано — задача в финале.'
      : 'На доске нет колонки с тегом Тесты. Состояние взято из статуса.';
  }
  return usesFinal
    ? 'Снимок: кто исполнитель сейчас. Сделано — задача в финале доски.'
    : 'Снимок: кто исполнитель сейчас. Сделано — завершённый статус.';
}

function dutyLookup(columns: BoardColumnConfig[]): Map<string, ColumnDuty> {
  const map = new Map<string, ColumnDuty>();
  for (const column of columns) {
    for (const status of sourceStatusesOf(column)) {
      const prev = map.get(status.key);
      if (prev == null || prev === '') map.set(status.key, column.duty || '');
    }
  }
  return map;
}

function priorityStripe(issue: TrackerIssue): { color: string; width: number } | null {
  const order = priorityOrderOf(issue);
  if (order == null) return null;
  if (order >= 50) return { color: '#0f172a', width: 3 };
  if (order >= 40) return { color: '#c42222', width: 3 };
  if (order > 30) return { color: '#c47a10', width: 2 };
  if (order >= 30) return { color: '#94a3b8', width: 2 };
  return { color: '#cbd5e1', width: 1 };
}

function personName(issue: TrackerIssue, role: MetricsRole): string {
  if (role === 'assignee') return cleanName(issue.assigneeDisplay);
  if (role === 'reviewer') return cleanName(issue.reviewerDisplay);
  return cleanName(issue.qaDisplay);
}

function cleanName(value: string | null | undefined): string {
  const name = (value || '').trim();
  return name || 'Никто';
}

function dayOf(iso: string | null | undefined): string | null {
  const value = (iso || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function clampDay(day: string, days: string[]): number {
  if (day <= days[0]) return 0;
  if (day >= days[days.length - 1]) return days.length - 1;
  const found = days.indexOf(day);
  return found === -1 ? 0 : found;
}

function inclusiveDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function ruCount(value: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.round(value)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function ruPoints(value: number): string {
  return `${formatPoints(value)} ${ruCount(value, 'очко', 'очка', 'очков')}`;
}

function ruDays(value: number): string {
  return `${value} ${ruCount(value, 'день', 'дня', 'дней')}`;
}
