import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type UIEvent } from 'react';
import type { BoardMatrix, SavedBoard } from '@shared/types';
import { formatDays } from '@shared/columnMeta';
import { localTodayIso } from '@shared/loadMeter';
import {
  METRICS_DAY_PX,
  METRICS_GRID_PAD,
  aheadRank,
  buildMetrics,
  calendarChips,
  chipWidthPx,
  eachDay,
  formatPoints,
  isCalendarTask,
  issuesInSprint,
  matrixIssues,
  preferredSprintId,
  sprintChoices,
  type MetricsRole,
  type MetricsStage,
  type MetricsTask,
  type MetricsUnit,
  type PersonGroup,
  type PersonRow,
  type StageTotals,
} from '@shared/metrics';
import { InstantTip } from '../components/InstantTip';
import { RefreshIcon } from '../components/Icons';

type Slice =
  | { kind: 'sprint' }
  | { kind: 'stage'; stage: MetricsStage }
  | { kind: 'person'; name: string }
  | { kind: 'person-stage'; name: string; stage: MetricsStage };

const ROLES: Array<{ id: MetricsRole; label: string }> = [
  { id: 'assignee', label: 'Исполнители' },
  { id: 'reviewer', label: 'Ревьюеры' },
  { id: 'qa', label: 'Тестировщики' },
];
const GROUPS: Array<{ id: PersonGroup; label: string }> = [
  { id: 'behind', label: 'Осталось больше, чем сделал' },
  { id: 'middle', label: 'В работе' },
  { id: 'closed', label: 'Закрыл своё' },
];

const STAGE_LABEL: Record<MetricsStage, string> = {
  done: 'Сделано',
  active: 'В работе',
  ahead: 'Впереди',
};

const STAGE_COLOR: Record<MetricsStage, string> = {
  done: '#059669',
  active: '#0284c7',
  ahead: '#cbd5e1',
};

export default function MetricsPage(props: {
  boards: SavedBoard[];
  initialBoardId: number | null;
  liveMatrix: BoardMatrix | null;
  refreshingBoardId: number | null;
  onRefresh: (boardId: number) => Promise<unknown>;
}) {
  const liveAtStart =
    props.liveMatrix?.sourceBoardLocalId != null && props.liveMatrix.sourceBoardLocalId === props.initialBoardId
      ? props.liveMatrix
      : null;
  const [boardId, setBoardId] = useState<number | null>(props.initialBoardId);
  const [matrix, setMatrix] = useState<BoardMatrix | null>(liveAtStart);
  const [booting, setBooting] = useState(liveAtStart == null && props.initialBoardId != null);
  const [sprintId, setSprintId] = useState<number | null>(null);
  const [role, setRole] = useState<MetricsRole>('assignee');
  const [unit, setUnit] = useState<MetricsUnit>('points');
  const [slice, setSlice] = useState<Slice>({ kind: 'sprint' });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (boardId == null) return;
    if (props.liveMatrix?.sourceBoardLocalId === boardId) {
      setMatrix(props.liveMatrix);
      setBooting(false);
      return;
    }
    let stop = false;
    setBooting(true);
    void window.api
      .getLastBoard(boardId)
      .then((next) => {
        if (stop) return;
        setMatrix(next);
        setBooting(false);
      })
      .catch(() => {
        if (!stop) setBooting(false);
      });
    return () => {
      stop = true;
    };
  }, [boardId, props.liveMatrix]);

  useEffect(() => {
    if (!matrix) return;
    const choices = sprintChoices(matrix, matrixIssues(matrix));
    setSprintId((prev) => (prev != null && choices.some((choice) => choice.id === prev) ? prev : preferredSprintId(matrix, choices)));
  }, [matrix]);

  const issues = useMemo(() => (matrix ? matrixIssues(matrix) : []), [matrix]);
  const choices = useMemo(() => (matrix ? sprintChoices(matrix, issues) : []), [matrix, issues]);
  const sprint = choices.find((choice) => choice.id === sprintId) || null;
  const model = useMemo(() => {
    if (!matrix || !sprint) return null;
    return buildMetrics({
      issues: issuesInSprint(issues, sprint.id),
      columns: matrix.columns,
      boardLocalId: matrix.sourceBoardLocalId ?? boardId,
      sprint,
      role,
      today: localTodayIso(),
    });
  }, [matrix, sprint, issues, boardId, role]);

  const listed = useMemo(() => {
    if (!model) return [];
    return model.tasks.filter((task) => taskInSlice(task, slice)).sort(compareTasks);
  }, [model, slice]);

  useEffect(() => {
    if (!selectedKey || !listRef.current) return;
    const row = listRef.current.querySelector(`[data-metric-key="${CSS.escape(selectedKey)}"]`);
    if (row instanceof HTMLElement) row.scrollIntoView({ block: 'nearest' });
  }, [selectedKey, listed]);

  function pickBoard(id: number) {
    if (id === boardId) return;
    setBoardId(id);
    setSlice({ kind: 'sprint' });
    setSelectedKey(null);
    const live = props.liveMatrix?.sourceBoardLocalId === id ? props.liveMatrix : null;
    setMatrix(live);
    setSprintId(null);
    if (live) setSprintId(preferredSprintId(live, sprintChoices(live, matrixIssues(live))));
  }

  function pickSprint(id: number) {
    setSprintId(id);
    setSlice({ kind: 'sprint' });
    setSelectedKey(null);
  }

  function pickRole(next: MetricsRole) {
    setRole(next);
    setSlice({ kind: 'sprint' });
    setSelectedKey(null);
  }

  function pickTask(task: MetricsTask) {
    setSelectedKey(task.key);
    setSlice({ kind: 'person', name: task.person });
  }

  async function refresh() {
    if (boardId == null || props.refreshingBoardId != null) return;
    try {
      await props.onRefresh(boardId);
      const next = await window.api.getLastBoard(boardId);
      setMatrix(next);
    } catch {
      /* The shell already shows the refresh error. */
    }
  }

  const refreshing = props.refreshingBoardId != null && props.refreshingBoardId === boardId;
  const days = model?.hasDates && model.start && model.end ? eachDay(model.start, model.end) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {props.boards.map((item) => {
            const active = item.id === boardId;
            return (
              <button
                key={item.id}
                type="button"
                className={`inline-flex h-7 shrink-0 items-center border border-l-[3px] py-1 pl-2 pr-3 text-sm ${
                  active ? 'border-black bg-black font-semibold text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                }`}
                style={{ borderLeftColor: item.color || (active ? '#000000' : '#cbd5e1') }}
                onClick={() => pickBoard(item.id)}
              >
                {(item.alias || '').trim() || item.name}
              </button>
            );
          })}
        </div>
        <select
          className="h-7 max-w-[240px] border border-slate-300 bg-white px-2 text-sm text-slate-800"
          value={sprintId ?? ''}
          disabled={!choices.length}
          onChange={(event) => pickSprint(Number(event.target.value))}
        >
          {!choices.length && <option value="">Спринт не выбран</option>}
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </select>
        {model?.spanLabel && (
          <span className="text-xs tabular-nums text-slate-500">
            {model.spanLabel}
            {model.dayLabel ? ` · ${model.dayLabel}` : ''}
          </span>
        )}
        {model && !model.hasDates && <span className="text-xs text-slate-500">у спринта нет дат</span>}
        <div className="flex items-center border border-slate-300">
          {ROLES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`h-7 px-2 text-xs ${role === item.id ? 'bg-black text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              onClick={() => pickRole(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex items-center border border-slate-300">
          <InstantTip text="Ширина плашек на ленте. Итог слева всегда показывает и очки, и задачи.">
            <span className="flex">
              <button
                type="button"
                className={`h-7 px-2 text-xs ${unit === 'points' ? 'bg-black text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                onClick={() => setUnit('points')}
              >
                Очки
              </button>
              <button
                type="button"
                className={`h-7 px-2 text-xs ${unit === 'tasks' ? 'bg-black text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                onClick={() => setUnit('tasks')}
              >
                Задачи
              </button>
            </span>
          </InstantTip>
        </div>
        <span className="ml-auto flex items-center gap-2">
          {matrix?.fetchedAt && (
            <span className="text-[11px] tabular-nums text-slate-400">{matrix.fetchedAt.replace('T', ' ').slice(0, 16)}</span>
          )}
          <InstantTip text={refreshing ? 'Обновление доски…' : 'Обновить эту доску'}>
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-40"
              disabled={boardId == null || props.refreshingBoardId != null}
              onClick={() => void refresh()}
            >
              <RefreshIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </InstantTip>
        </span>
      </div>

      {props.boards.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">Нет включённых досок.</p>
      ) : booting && !model ? (
        <p className="px-4 py-6 text-sm text-slate-500">Загрузка доски…</p>
      ) : !matrix ? (
        <div className="px-4 py-6">
          <p className="text-sm text-slate-600">Доска ещё не загружалась.</p>
          <button
            type="button"
            className="mt-3 h-8 border border-slate-300 px-3 text-sm text-slate-700 hover:bg-slate-100"
            onClick={() => void refresh()}
          >
            Обновить
          </button>
        </div>
      ) : !model ? (
        <p className="px-4 py-6 text-sm text-slate-500">На доске нет задач для метрик.</p>
      ) : (
        <>
          <div className="flex min-h-0 flex-1">
            <SprintRail
              model={model}
              slice={slice}
              onStage={(stage) => {
                setSlice({ kind: 'stage', stage });
                setSelectedKey(null);
              }}
            />
            <Ribbon
              model={model}
              days={days}
              unit={unit}
              slice={slice}
              selectedKey={selectedKey}
              onPerson={(name) => {
                setSlice({ kind: 'person', name });
                setSelectedKey(null);
              }}
              onPersonStage={(name, stage) => {
                setSlice({ kind: 'person-stage', name, stage });
                setSelectedKey(null);
              }}
              onTask={pickTask}
            />
            <PeopleRail
              model={model}
              slice={slice}
              onPerson={(name) => {
                setSlice({ kind: 'person', name });
                setSelectedKey(null);
              }}
              onPersonStage={(name, stage) => {
                setSlice({ kind: 'person-stage', name, stage });
                setSelectedKey(null);
              }}
            />
          </div>
          <TaskList
            listRef={listRef}
            title={sliceTitle(slice)}
            tasks={listed}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
          />
        </>
      )}
    </div>
  );
}

function SprintRail(props: {
  model: ReturnType<typeof buildMetrics>;
  slice: Slice;
  onStage: (stage: MetricsStage) => void;
}) {
  const { model } = props;
  const stage = props.slice.kind === 'stage' ? props.slice.stage : null;
  const importantTip = !model.priorityKnown
    ? 'Приоритет в задачах этой доски ещё не сохранён.'
    : `Приоритет выше среднего: ${model.importantDone} из ${model.importantLive} задач, ${formatPoints(model.importantPointsDone)} из ${formatPoints(model.importantPoints)} очков.`;
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-auto border-r border-slate-200 bg-slate-50 px-3 py-3">
      <NumberRow
        label="Очки"
        value={`${formatPoints(model.pointsDone)} / ${formatPoints(model.pointsEstimated)}`}
        tip="Сделано из задач, у которых есть оценка. Без оценки и отменённые сюда не входят."
      />
      <NumberRow
        label="Задачи"
        value={`${model.tasksDone} / ${model.tasksLive}`}
        tip="Сделано из живых задач. Отменённые не входят."
      />
      <NumberRow
        label="Важные"
        value={model.priorityKnown ? `${model.importantDone} / ${model.importantLive}` : 'приоритет не сохранён'}
        tip={importantTip}
        muted={!model.priorityKnown}
      />
      {model.unestimated > 0 && (
        <NumberRow label="Без оценки" value={String(model.unestimated)} tip="Эти задачи входят в число задач и не входят в очки." />
      )}
      {model.cancelled > 0 && (
        <NumberRow label="Отменено" value={String(model.cancelled)} tip="Отменённые не входят в живые задачи и не стоят на ленте." />
      )}
      {model.addedTasks > 0 && (
        <NumberRow
          label="Созданы после старта"
          value={`${formatPoints(model.addedPoints)} · ${model.addedTasks}`}
          tip="Дата создания позже дня старта спринта. День, когда задачу положили в спринт, в снимке доски нет."
        />
      )}
      <div className="flex flex-col gap-1">
        <SplitBar totals={model.bar} mode="points" height="h-3" active={stage} onStage={props.onStage} />
        <SplitBar totals={model.bar} mode="tasks" height="h-1.5" active={stage} onStage={props.onStage} />
      </div>
      <div className="flex flex-col gap-1">
        {model.notes.map((note) => (
          <InstantTip key={note.text} text={note.tip || ''} className="block">
            <p
              className={`text-xs leading-snug ${
                note.tone === 'warn' ? 'text-amber-800' : note.tone === 'ok' ? 'text-emerald-800' : 'text-slate-600'
              }`}
            >
              {note.text}
            </p>
          </InstantTip>
        ))}
      </div>
    </aside>
  );
}

function NumberRow(props: { label: string; value: string; tip: string; muted?: boolean }) {
  return (
    <InstantTip text={props.tip} className="block">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-slate-500">{props.label}</span>
        <span className={`text-sm tabular-nums ${props.muted ? 'text-slate-400' : 'font-semibold text-slate-900'}`}>{props.value}</span>
      </div>
    </InstantTip>
  );
}

function SplitBar(props: {
  totals: StageTotals;
  mode: 'points' | 'tasks';
  height: string;
  active: MetricsStage | null;
  onStage: (stage: MetricsStage) => void;
}) {
  const parts: Array<{ stage: MetricsStage; value: number; className: string }> = [
    {
      stage: 'done',
      value: props.mode === 'points' ? props.totals.donePoints : props.totals.doneTasks,
      className: 'bg-emerald-600',
    },
    {
      stage: 'active',
      value: props.mode === 'points' ? props.totals.activePoints : props.totals.activeTasks,
      className: 'bg-sky-600',
    },
    {
      stage: 'ahead',
      value: props.mode === 'points' ? props.totals.aheadPoints : props.totals.aheadTasks,
      className: 'bg-slate-300',
    },
  ];
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const unit = props.mode === 'points' ? 'очков' : 'задач';
  return (
    <div className={`flex w-full overflow-hidden bg-slate-200 ${props.height}`}>
      {total === 0
        ? null
        : parts.map((part) => {
            if (part.value <= 0) return null;
            const share = (part.value / total) * 100;
            return (
              <span
                key={part.stage}
                className={`block h-full min-w-0 overflow-hidden ${part.className} ${props.active === part.stage ? 'brightness-75' : ''}`}
                style={{ flex: `0 0 ${share}%` }}
              >
                <InstantTip
                  text={`${STAGE_LABEL[part.stage]}: ${formatPoints(part.value)} ${unit}`}
                  className="block h-full"
                >
                  <button type="button" aria-pressed={props.active === part.stage} className="block h-full w-full" onClick={() => props.onStage(part.stage)} />
                </InstantTip>
              </span>
            );
          })}
    </div>
  );
}

function Ribbon(props: {
  model: ReturnType<typeof buildMetrics>;
  days: string[];
  unit: MetricsUnit;
  slice: Slice;
  selectedKey: string | null;
  onPerson: (name: string) => void;
  onPersonStage: (name: string, stage: MetricsStage) => void;
  onTask: (task: MetricsTask) => void;
}) {
  const ribbonRef = useRef<HTMLDivElement>(null);
  const dayScroll = useRef(0);
  const { model, days } = props;
  function applyShift() {
    const root = ribbonRef.current;
    if (!root) return;
    const shift = `translateX(-${dayScroll.current}px)`;
    for (const node of root.querySelectorAll<HTMLElement>('[data-day-shift]')) node.style.transform = shift;
  }
  function shiftDays(event: UIEvent<HTMLDivElement>) {
    dayScroll.current = event.currentTarget.scrollLeft;
    applyShift();
  }
  useLayoutEffect(() => {
    applyShift();
  });
  if (!model.people.length) {
    return <div className="min-w-0 flex-1 px-4 py-6 text-sm text-slate-500">В спринте нет задач.</div>;
  }
  if (!model.hasDates) {
    return (
      <div className="min-w-0 flex-1 overflow-auto px-3 py-3">
        <p className="mb-3 text-xs text-slate-500">У спринта нет дат. Лента показывает нагрузку без календаря.</p>
        <div className="flex flex-col gap-3">
          {model.people.map((person) => {
            const own = model.tasks.filter((task) => task.person === person.name).sort(compareStage);
            return (
              <div key={person.name}>
                <PersonButton name={person.name} pressed={personPressed(props.slice, person.name)} onClick={() => props.onPerson(person.name)} />
                <div className="mt-1">
                  <SplitBar
                    totals={person}
                    mode={person.estimated > 0 ? 'points' : 'tasks'}
                    height="h-2"
                    active={personStage(props.slice, person.name)}
                    onStage={(stage) => props.onPersonStage(person.name, stage)}
                  />
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {own.map((task) => (
                    <TaskChip
                      key={task.key}
                      task={task}
                      unit={props.unit}
                      selected={task.key === props.selectedKey}
                      note={task.stage === 'ahead' ? 'Ещё не начато. По дням не разложено: даты спринта нет.' : 'Даты спринта нет.'}
                      onPick={() => props.onTask(task)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const trackWidth = days.length * METRICS_DAY_PX + METRICS_GRID_PAD;

  return (
    <div ref={ribbonRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 border-b border-slate-200 bg-white">
        <div className="flex w-64 shrink-0">
          <div className="w-40 px-2 py-1 text-[11px] text-slate-500">Люди</div>
          <div className="w-24 px-1 py-1 text-[11px] text-slate-500">Без даты</div>
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto" onScroll={shiftDays}>
          <div className="relative flex" style={{ width: trackWidth }}>
            {days.map((day, index) => {
              const due = model.tasks.filter((task) => task.deadline === day).map((task) => task.key);
              const today = day === model.today;
              const late = day < model.today && due.length > 0;
              return (
                <InstantTip
                  key={day}
                  text={due.length ? `${day}. Срок: ${due.join(', ')}` : day}
                  className="block shrink-0"
                >
                  <div
                    className={`relative flex h-8 items-end justify-center pb-1 text-[10px] tabular-nums ${
                      today ? 'font-semibold text-slate-900' : 'text-slate-400'
                    }`}
                    style={{ width: METRICS_DAY_PX, background: today ? '#f1f5f9' : undefined }}
                  >
                    {Number(day.slice(8, 10))}
                    {due.length > 0 && (
                      <span
                        className="absolute bottom-0 left-1/2 h-1.5 w-px -translate-x-1/2"
                        style={{ background: late ? '#dc2626' : '#64748b' }}
                      />
                    )}
                    {index === 0 ? <span className="sr-only">{day}</span> : null}
                  </div>
                </InstantTip>
              );
            })}
          </div>
        </div>
        <div className="w-44 shrink-0 border-l border-slate-200 px-2 py-1 text-[11px] text-slate-500">Ещё не начато</div>
      </div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {model.people.map((person) => (
          <PersonLane
            key={person.name}
            person={person}
            tasks={model.tasks.filter((task) => task.person === person.name)}
            days={days}
            today={model.today}
            unit={props.unit}
            trackWidth={trackWidth}
            pressed={personPressed(props.slice, person.name)}
            selectedKey={props.selectedKey}
            onPerson={() => props.onPerson(person.name)}
            onTask={props.onTask}
          />
        ))}
      </div>
    </div>
  );
}

function PersonLane(props: {
  person: PersonRow;
  tasks: MetricsTask[];
  days: string[];
  today: string;
  unit: MetricsUnit;
  trackWidth: number;
  pressed: boolean;
  selectedKey: string | null;
  onPerson: () => void;
  onTask: (task: MetricsTask) => void;
}) {
  const chips = calendarChips(props.tasks, props.days, props.today, props.unit);
  const lanes = chips.reduce((max, chip) => Math.max(max, chip.lane + 1), 1);
  const undated = props.tasks.filter((task) => task.stage !== 'ahead' && !isCalendarTask(task, props.days, props.today));
  const ahead = props.tasks.filter((task) => task.stage === 'ahead').sort(aheadRank);
  const rowH = Math.max(40, lanes * 26 + 8, undated.length * 24 + 8, ahead.length * 24 + 8);
  const byKey = new Map(props.tasks.map((task) => [task.key, task]));
  const todayIndex = props.days.indexOf(props.today);
  return (
    <div className="flex border-b border-slate-100">
      <div className="flex w-64 shrink-0 bg-white">
        <div className="flex w-40 items-start px-2 py-1">
          <PersonButton name={props.person.name} pressed={props.pressed} onClick={props.onPerson} />
        </div>
        <div className="flex w-24 flex-col gap-1 overflow-hidden border-l border-slate-100 px-1 py-1">
          {undated.map((task) => (
            <TaskChip
              key={task.key}
              task={task}
              unit={props.unit}
              selected={task.key === props.selectedKey}
              note={
                task.stage === 'done'
                  ? 'Дня текущего статуса нет, либо он вне окна спринта.'
                  : 'На ленте дней эту задачу поставить некуда.'
              }
              onPick={() => props.onTask(task)}
            />
          ))}
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="relative" data-day-shift="" style={{ width: props.trackWidth, height: rowH }}>
          {todayIndex >= 0 && (
            <span
              className="absolute inset-y-0 bg-slate-100"
              style={{ left: todayIndex * METRICS_DAY_PX, width: METRICS_DAY_PX }}
            />
          )}
          {chips.map((chip) => {
            const task = byKey.get(chip.key);
            if (!task) return null;
            return (
              <span key={chip.key}>
                {chip.trackLeft != null && chip.trackWidth != null && (
                  <span
                    className="absolute z-[1] h-0.5 bg-sky-300"
                    style={{ left: chip.trackLeft, width: chip.trackWidth, top: chip.lane * 26 + 14 }}
                  />
                )}
                <span className="absolute z-[2]" style={{ left: chip.left, top: chip.lane * 26 + 4, width: chip.width }}>
                  <TaskChip
                    task={task}
                    unit={props.unit}
                    fill
                    selected={task.key === props.selectedKey}
                    note={chip.placeNote}
                    onPick={() => props.onTask(task)}
                  />
                </span>
              </span>
            );
          })}
        </div>
      </div>
      <div className="flex w-44 shrink-0 flex-col gap-1 overflow-hidden border-l border-slate-100 bg-white px-1 py-1">
        {ahead.map((task) => (
          <TaskChip
            key={task.key}
            task={task}
            unit={props.unit}
            selected={task.key === props.selectedKey}
            note="Ещё не начато. По будущим дням не растягивается."
            onPick={() => props.onTask(task)}
          />
        ))}
      </div>
    </div>
  );
}

function PeopleRail(props: {
  model: ReturnType<typeof buildMetrics>;
  slice: Slice;
  onPerson: (name: string) => void;
  onPersonStage: (name: string, stage: MetricsStage) => void;
}) {
  return (
    <aside className="flex w-72 shrink-0 flex-col overflow-auto border-l border-slate-200 bg-slate-50 px-3 py-3">
      <p className="mb-2 text-[11px] leading-snug text-slate-500">{props.model.roleNote}</p>
      <p className="mb-3 text-[11px] leading-snug text-slate-500">
        Полоса — доля очков этого человека: зелёное сделано, синее в работе, серое ещё не начато. Если оценок нет, полоса считает задачи.
      </p>
      {GROUPS.map((group) => {
        const rows = props.model.people.filter((person) => person.group === group.id);
        if (!rows.length) return null;
        return (
          <section key={group.id} className="mb-4">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{group.label}</h2>
            <div className="flex flex-col gap-2">
              {rows.map((person) => (
                <div key={person.name}>
                  <PersonButton name={person.name} pressed={personPressed(props.slice, person.name)} onClick={() => props.onPerson(person.name)} />
                  <div className="mt-1">
                    <SplitBar
                      totals={person}
                      mode={person.estimated > 0 ? 'points' : 'tasks'}
                      height="h-3"
                      active={personStage(props.slice, person.name)}
                      onStage={(stage) => props.onPersonStage(person.name, stage)}
                    />
                  </div>
                  <p className="mt-1 text-[11px] tabular-nums text-slate-600">{personLine(person)}</p>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </aside>
  );
}

function personLine(person: PersonRow): string {
  const points =
    person.estimated > 0
      ? `${formatPoints(person.donePoints)}/${formatPoints(person.estimated)} очков`
      : '— очков';
  const base = `${points} · ${person.doneTasks}/${person.live} задач`;
  if (person.importantAhead <= 0) return base;
  const ahead =
    person.importantAheadPoints > 0
      ? `впереди важное ${formatPoints(person.importantAheadPoints)}`
      : `впереди важное ${person.importantAhead}`;
  return `${base} · ${ahead}`;
}

function TaskList(props: {
  listRef: RefObject<HTMLDivElement | null>;
  title: string;
  tasks: MetricsTask[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="flex h-[38%] min-h-36 max-h-80 shrink-0 flex-col border-t border-slate-200">
      <div className="flex shrink-0 items-baseline justify-between px-3 py-1.5">
        <span className="text-xs font-semibold text-slate-800">{props.title}</span>
        <span className="text-[11px] tabular-nums text-slate-400">{props.tasks.length}</span>
      </div>
      <div ref={props.listRef} className="min-h-0 flex-1 overflow-auto">
        {props.tasks.length === 0 ? (
          <p className="px-3 py-2 text-xs text-slate-500">В этом срезе нет задач.</p>
        ) : (
          <div className="min-w-[1080px]">
            <div className="sticky top-0 grid grid-cols-[96px_minmax(160px,1fr)_52px_104px_120px_56px_120px_120px_120px_88px] gap-2 bg-slate-50 px-3 py-1 text-[11px] text-slate-500">
              <span>Ключ</span>
              <span>Название</span>
              <span>Очки</span>
              <span>Приоритет</span>
              <span>Статус</span>
              <span>Дни</span>
              <span>Исполнитель</span>
              <span>Ревьюер</span>
              <span>Тестировщик</span>
              <span>Срок</span>
            </div>
            {props.tasks.map((task) => (
              <div
                key={task.key}
                data-metric-key={task.key}
                className={`grid cursor-pointer grid-cols-[96px_minmax(160px,1fr)_52px_104px_120px_56px_120px_120px_120px_88px] gap-2 px-3 py-1 text-xs ${
                  task.key === props.selectedKey ? 'bg-amber-50' : 'hover:bg-slate-50'
                }`}
                style={{ boxShadow: `inset 3px 0 0 ${STAGE_COLOR[task.stage]}` }}
                onClick={() => props.onSelect(task.key)}
              >
                <button
                  type="button"
                  className="truncate text-left font-medium text-sky-800 hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onSelect(task.key);
                    if (task.url) void window.api.openExternal(task.url);
                  }}
                >
                  {task.key}
                </button>
                <span className="truncate text-slate-800">{task.summary}</span>
                <span className="tabular-nums text-slate-700">{task.points == null ? '—' : formatPoints(task.points)}</span>
                <span className={`truncate ${task.important ? 'font-medium text-slate-900' : 'text-slate-600'}`}>
                  {task.priorityDisplay || '—'}
                </span>
                <span className="truncate text-slate-700">{task.status}</span>
                <span className="tabular-nums text-slate-600">{formatDays(task.days) || '—'}</span>
                <span className="truncate text-slate-700">{task.assignee}</span>
                <span className="truncate text-slate-700">{task.reviewer}</span>
                <span className="truncate text-slate-700">{task.qa}</span>
                <span className="tabular-nums text-slate-600">{task.deadline || '—'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TaskChip(props: {
  task: MetricsTask;
  unit: MetricsUnit;
  selected: boolean;
  note: string;
  onPick: () => void;
  fill?: boolean;
}) {
  const width = props.fill ? undefined : chipWidthPx(props.unit, props.task.points);
  const tone =
    props.task.stage === 'done'
      ? 'bg-emerald-600 text-white'
      : props.task.stage === 'active'
        ? 'bg-sky-600 text-white'
        : 'border border-slate-300 bg-white text-slate-700';
  const label = props.task.points == null ? '—' : formatPoints(props.task.points);
  return (
    <InstantTip text={taskTip(props.task, props.note)} className={props.fill ? 'block w-full' : 'block'}>
      <button
        type="button"
        className={`block h-5 truncate px-1 text-left text-[10px] font-medium ${tone} ${
          props.selected ? 'shadow-[0_0_0_2px_#0f172a]' : ''
        } ${props.fill ? 'w-full' : ''}`}
        style={{
          width,
          borderLeft: props.task.stripe ? `${props.task.stripeWidth}px solid ${props.task.stripe}` : undefined,
        }}
        onClick={props.onPick}
      >
        {label}
      </button>
    </InstantTip>
  );
}

function PersonButton(props: { name: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`max-w-full truncate text-left text-xs ${props.pressed ? 'font-semibold text-slate-900' : 'text-slate-700 hover:text-slate-900'}`}
      onClick={props.onClick}
    >
      {props.name}
    </button>
  );
}

function taskTip(task: MetricsTask, note: string): string {
  const points = task.points == null ? 'без оценки' : `${formatPoints(task.points)} очков`;
  const priority = task.priorityDisplay || 'приоритет не указан';
  const days = task.days == null ? '' : `, ${formatDays(task.days)} в статусе`;
  const deadline = task.deadline ? ` Срок ${task.deadline}.` : '';
  return `${task.key}. ${task.summary}. ${points}, ${priority}. ${task.status}${days}. ${task.assignee} / ${task.reviewer} / ${task.qa}.${deadline} ${note}`;
}

function taskInSlice(task: MetricsTask, slice: Slice): boolean {
  if (slice.kind === 'stage') return task.stage === slice.stage;
  if (slice.kind === 'person') return task.person === slice.name;
  if (slice.kind === 'person-stage') return task.person === slice.name && task.stage === slice.stage;
  return true;
}

function personPressed(slice: Slice, name: string): boolean {
  return (slice.kind === 'person' || slice.kind === 'person-stage') && slice.name === name;
}

function personStage(slice: Slice, name: string): MetricsStage | null {
  if (slice.kind === 'person-stage' && slice.name === name) return slice.stage;
  return null;
}

function sliceTitle(slice: Slice): string {
  if (slice.kind === 'stage') return STAGE_LABEL[slice.stage];
  if (slice.kind === 'person') return slice.name;
  if (slice.kind === 'person-stage') return `${slice.name} · ${STAGE_LABEL[slice.stage]}`;
  return 'Весь спринт';
}

function compareTasks(a: MetricsTask, b: MetricsTask): number {
  const ao = a.priorityOrder;
  const bo = b.priorityOrder;
  if (ao == null && bo != null) return 1;
  if (ao != null && bo == null) return -1;
  if (ao != null && bo != null && ao !== bo) return bo - ao;
  return a.key.localeCompare(b.key);
}

function compareStage(a: MetricsTask, b: MetricsTask): number {
  const order = { done: 0, active: 1, ahead: 2 };
  const byStage = order[a.stage] - order[b.stage];
  if (byStage) return byStage;
  return aheadRank(a, b);
}
