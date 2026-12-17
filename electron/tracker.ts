import type {
  TrackerBoard,
  TrackerBoardColumn,
  TrackerConnection,
  TrackerIssue,
  TrackerSprint,
  TrackerUser,
} from '../shared/types';
import { keepStatuses } from '../shared/boardColumns';
import { excludedTypeKeys } from '../shared/issueTypeFilter';
import { collectPersonMatchKeys } from '../shared/personDisplay';
import { priorityFields } from '../shared/priority';
import { trackRequestEnd, trackRequestStart } from './trackerActivity';
import { noteRunRequest } from './trackerRuns';
import {
  bindRequest,
  checkpoint,
  currentRun,
  isTrackerStopped,
  pauseableWait,
  releaseRequest,
  TrackerStopped,
} from './trackerGate';
import { pushApiLine } from './consoleFeed';

type RequestOptions = {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  retries?: number;
  /** Abort the attempt so a stuck Tracker call cannot hang the UI. */
  timeoutMs?: number;
  binary?: boolean;
  meta?: { totalPages?: number; nextCursor?: string | null; mime?: string };
};

const BOARD_LOOKUP_TIMEOUT_MS = 12_000;
const LIST_PAGE_SIZE = 100;

function normalizeKnownBoards(known: TrackerBoard[] | undefined): TrackerBoard[] {
  if (!Array.isArray(known)) return [];
  const out: TrackerBoard[] = [];
  for (const item of known) {
    if (!item || typeof item !== 'object') continue;
    const id = Number(item.id);
    if (!Number.isFinite(id)) continue;
    const name = String(item.name || '').trim() || `Доска ${id}`;
    const queueKey = item.queueKey?.trim() || null;
    out.push({ id, name, queueKey });
  }
  return out;
}

function looksLikeQueueKey(query: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{0,50}$/.test(query.trim());
}

/**
 * Id, or a case-insensitive piece of the board name or queue key.
 * A name like AI_BC used to be sent to Tracker as a queue: `_` is legal in a
 * queue key, so the lookup 404'd before any name comparison.
 */
function boardMatchesQuery(board: TrackerBoard, query: string): boolean {
  const raw = query.trim();
  const q = raw.toLowerCase();
  if (!q) return false;
  if (/^\d+$/.test(raw) && board.id === Number(raw)) return true;
  const name = (board.name || '').trim().toLowerCase();
  const queue = (board.queueKey || '').trim().toLowerCase();
  return name.includes(q) || queue.includes(q);
}

function sortBoards(list: TrackerBoard[]): TrackerBoard[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.id - b.id);
}

function queueAlreadyListed(boards: Iterable<TrackerBoard>, queueKey: string): boolean {
  const q = queueKey.trim().toLowerCase();
  if (!q) return false;
  for (const board of boards) {
    if (board.queueKey?.trim().toLowerCase() === q) return true;
  }
  return false;
}

type QueueFilter = {
  fieldValues?: Array<{
    id?: string;
    key?: string;
    value?: Array<{ fixed?: { key?: string } }>;
  }>;
};

type WorkflowType = { key: string; display: string };

type WorkflowBody = {
  steps?: Array<{ status?: { key?: string } | string }>;
};

function trackerDenied(message: string): boolean {
  return /\bTracker API (403|404)\b/.test(message);
}

/** Queue `workflows` is a map of workflow id to the issue types that use it. */
function workflowBindings(workflows: unknown): Array<{ id: string; types: WorkflowType[] }> {
  const bindings: Array<{ id: string; types: WorkflowType[] }> = [];
  const push = (id: string, types: unknown) => {
    if (!id || !Array.isArray(types)) return;
    const parsed: WorkflowType[] = [];
    for (const type of types) {
      if (!type || typeof type !== 'object') continue;
      const key = String((type as { key?: string }).key || '').trim();
      const display = String((type as { display?: string }).display || '').trim();
      if (key || display) parsed.push({ key, display });
    }
    if (parsed.length) bindings.push({ id, types: parsed });
  };
  if (Array.isArray(workflows)) {
    for (const item of workflows) {
      if (!item || typeof item !== 'object') continue;
      const row = item as { id?: string; issueTypes?: unknown; types?: unknown };
      push(String(row.id || ''), row.issueTypes ?? row.types);
    }
    return bindings;
  }
  if (!workflows || typeof workflows !== 'object') return bindings;
  for (const [id, types] of Object.entries(workflows)) push(id, types);
  return bindings;
}

function statusPage(payload: unknown): Array<{ key?: string; type?: string | null }> {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { values?: unknown }).values)
      ? (payload as { values: unknown[] }).values
      : [];
  return list.filter((item): item is { key?: string; type?: string | null } => Boolean(item) && typeof item === 'object');
}

export class TrackerClient {
  private statusTypes: Map<string, string> | null = null;
  private priorityOrders: Map<string, number> | null = null;
  private fields = new Map<string, { name: string; type: string }>();

  constructor(private connection: TrackerConnection) {}

  updateConnection(connection: TrackerConnection): void {
    this.connection = connection;
    this.statusTypes = null;
    this.priorityOrders = null;
    this.fields.clear();
  }

  private async fieldMeta(id: string): Promise<{ name: string; type: string }> {
    const cached = this.fields.get(id);
    if (cached) return cached;
    const field = await this.request<{ name?: string; schema?: { type?: string } }>(
      `/v2/fields/${encodeURIComponent(id)}`,
    );
    const meta = { name: (field.name || '').trim() || id, type: (field.schema?.type || '').trim() };
    this.fields.set(id, meta);
    return meta;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `OAuth ${this.connection.token}`,
      'Content-Type': 'application/json',
    };
    if (this.connection.cloudOrgId) {
      headers['X-Cloud-Org-Id'] = this.connection.cloudOrgId;
    }
    if (this.connection.orgId) {
      headers['X-Org-ID'] = this.connection.orgId;
    }
    return headers;
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const base = this.connection.apiUrl.replace(/\/$/, '');
    const url = new URL(`${base}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const retries = options.retries ?? 2;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      await checkpoint();
      trackRequestStart();
      noteRunRequest(currentRun());
      const controller = new AbortController();
      bindRequest(controller);
      const started = Date.now();
      const method = options.method ?? 'GET';
      let recorded = false;
      const mark = (status: number) => {
        if (recorded) return;
        recorded = true;
        pushApiLine({
          method,
          path: safePath(url),
          status,
          ms: Date.now() - started,
          detail: safeDetail(options.body),
        });
      };
      const signal = options.timeoutMs
        ? AbortSignal.any([controller.signal, AbortSignal.timeout(options.timeoutMs)])
        : controller.signal;
      try {
        const response = await fetch(url, {
          method,
          headers: this.headers(),
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal,
        });
        mark(response.status);
        if (response.ok) {
          if (options.meta) {
            const pages = Number(response.headers.get('x-total-pages'));
            if (Number.isFinite(pages) && pages > 0) options.meta.totalPages = pages;
            options.meta.nextCursor = nextLinkId(response.headers.get('link'));
            const mime = response.headers.get('content-type');
            if (mime) options.meta.mime = mime;
          }
          if (response.status === 204) return undefined as T;
          if (options.binary) return (await response.arrayBuffer()) as T;
          return (await response.json()) as T;
        }
        const text = await response.text();
        lastError = new Error(`Tracker API ${response.status}: ${text || response.statusText}`);
        const retryable = [429, 502, 503, 504].includes(response.status);
        if (!retryable || attempt === retries) throw lastError;
        if (response.status === 429) {
          const header = Number(response.headers.get('retry-after'));
          const waitMs = Number.isFinite(header) && header > 0 ? header * 1000 : 1500 * (attempt + 1);
          await pauseableWait(waitMs);
          continue;
        }
      } catch (err) {
        mark(0);
        if (isTrackerStopped(err) || (err instanceof Error && err.name === 'AbortError')) {
          throw new TrackerStopped();
        }
        const timedOut = err instanceof Error && err.name === 'TimeoutError';
        if (timedOut) {
          throw new Error('Tracker не ответил вовремя. Повторите поиск.');
        }
        if (err instanceof Error && err.message.startsWith('Tracker API')) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === retries) throw lastError;
      } finally {
        releaseRequest(controller);
        trackRequestEnd();
      }
      await pauseableWait(400 * (attempt + 1));
    }
    throw lastError ?? new Error('Tracker API request failed');
  }

  async myself(): Promise<{ login: string; display: string; uid: number }> {
    const data = await this.request<{
      login: string;
      display: string;
      uid: number;
    }>('/v2/myself');
    return data;
  }

  async searchUsers(query: string): Promise<TrackerUser[]> {
    const q = query.trim();
    if (!q) return [];

    // Exact login lookup
    try {
      const one = await this.request<{
        uid: number;
        login: string;
        display: string;
        email?: string | null;
        dismissed?: boolean;
      }>(`/v2/users/${encodeURIComponent(q)}`);
      if (one?.login) {
        return [
          {
            uid: one.uid,
            login: one.login,
            display: one.display,
            email: one.email,
            dismissed: Boolean(one.dismissed),
          },
        ];
      }
    } catch {
      // fall through to list+filter
    }

    const collected: TrackerUser[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const batch = await this.request<
        Array<{
          uid: number;
          login: string;
          display: string;
          email?: string | null;
          dismissed?: boolean;
        }>
      >('/v2/users', { query: { perPage: 100, page } });
      if (!batch.length) break;
      collected.push(
        ...batch.map((u) => ({
          uid: u.uid,
          login: u.login,
          display: u.display,
          email: u.email,
          dismissed: Boolean(u.dismissed),
        })),
      );
      if (batch.length < 100) break;
    }

    const needle = q.toLowerCase();
    const filtered = collected.filter(
      (u) =>
        u.login?.toLowerCase().includes(needle) ||
        u.display?.toLowerCase().includes(needle) ||
        u.email?.toLowerCase().includes(needle),
    );
    const unique = new Map<number, TrackerUser>();
    for (const u of filtered) {
      if (!unique.has(u.uid)) unique.set(u.uid, u);
    }
    return [...unique.values()]
      .sort((a, b) => Number(a.dismissed) - Number(b.dismissed))
      .slice(0, 40);
  }

  async getBoard(boardId: number): Promise<TrackerBoard> {
    const board = await this.request<{
      id: number;
      name?: string;
      display?: string;
      queues?: Array<{ key?: string; display?: string }>;
    }>(`/v2/boards/${boardId}`, { retries: 1, timeoutMs: BOARD_LOOKUP_TIMEOUT_MS });
    return {
      id: board.id,
      name: board.name || board.display || `Доска ${board.id}`,
      queueKey: board.queues?.[0]?.key || null,
    };
  }

  /**
   * Boards already kept locally (selected board or previous search hits).
   * A repeat lookup must not call Tracker again: listing boards and sampling
   * a queue that is already known often 504s or never returns.
   */
  private knownBoardHits(query: string, known: TrackerBoard[] | undefined): TrackerBoard[] {
    const hits = normalizeKnownBoards(known).filter((board) => boardMatchesQuery(board, query));
    return sortBoards(hits);
  }

  /**
   * Exact board id, or exact queue key.
   * A queue or board already present in `known` is returned without calling Tracker.
   */
  async searchBoards(
    query: string,
    queue?: string,
    known?: TrackerBoard[],
  ): Promise<TrackerBoard[]> {
    const q = query.trim();
    if (!q) return [];

    const already = this.knownBoardHits(q, known);
    if (already.length) return already;

    if (/^\d+$/.test(q)) {
      return [await this.getBoard(Number(q))];
    }

    const typedQueue = (looksLikeQueueKey(q) ? q : queue?.trim() || '').trim();
    const queueKey = typedQueue.toUpperCase();
    if (!queueKey || !looksLikeQueueKey(queueKey)) return [];
    if (queueAlreadyListed(normalizeKnownBoards(known), queueKey)) {
      return this.knownBoardHits(queueKey, known);
    }

    const found = await this.queueExists(queueKey);
    if (!found) throw new Error(`Очередь ${queueKey} не найдена`);

    const byId = new Map<number, TrackerBoard>();
    await this.collectBoardsFromQueue(byId, queueKey);
    return sortBoards([...byId.values()]);
  }

  private async queueExists(queueKey: string): Promise<boolean> {
    try {
      await this.request(`/v2/queues/${encodeURIComponent(queueKey)}`, {
        retries: 0,
        timeoutMs: BOARD_LOOKUP_TIMEOUT_MS,
      });
      return true;
    } catch (err) {
      if (err instanceof Error && /\b404\b/.test(err.message)) return false;
      throw err;
    }
  }

  /**
   * Boards seen on recent issues of a queue.
   * Skips the issue sample when that queue is already present on a known board.
   */
  async listBoards(queue?: string, known?: TrackerBoard[]): Promise<TrackerBoard[]> {
    const knownBoards = normalizeKnownBoards(known);
    const queueKey = queue?.trim() || '';
    if (!queueKey) return sortBoards(knownBoards);

    const listed = knownBoards.filter(
      (board) => board.queueKey?.trim().toLowerCase() === queueKey.toLowerCase(),
    );
    if (listed.length) return sortBoards(listed);

    const byId = new Map<number, TrackerBoard>();
    try {
      await this.collectBoardsFromQueue(byId, queueKey);
    } catch {
      return [];
    }
    return sortBoards([...byId.values()]);
  }

  /**
   * One page of queue issues, used only when this queue is not already listed.
   * Boards already in `byId` are not fetched again.
   */
  private async collectBoardsFromQueue(
    byId: Map<number, TrackerBoard>,
    queueKey: string,
    nameNeedle?: string,
  ): Promise<void> {
    if (queueAlreadyListed(byId.values(), queueKey)) return;
    const safeQueue = queueKey.replace(/"/g, '');
    const issues = await this.request<
      Array<{ boards?: Array<{ id?: number; name?: string | null }> }>
    >('/v2/issues/_search', {
      method: 'POST',
      query: { page: 1, perPage: 30 },
      body: { query: `"Queue": "${safeQueue}"` },
      retries: 0,
      timeoutMs: BOARD_LOOKUP_TIMEOUT_MS,
    });
    let detailFetches = 0;
    for (const issue of issues) {
      for (const board of issue.boards || []) {
        if (!board.id) continue;
        const existing = byId.get(board.id);
        if (existing) {
          if (!existing.queueKey) existing.queueKey = queueKey;
          if (!existing.name && board.name) existing.name = board.name;
          continue;
        }
        const name = board.name?.trim() || '';
        if (nameNeedle && name && !name.toLowerCase().includes(nameNeedle)) continue;
        if (name) {
          byId.set(board.id, { id: board.id, name, queueKey });
          continue;
        }
        if (detailFetches >= 5) {
          byId.set(board.id, { id: board.id, name: `Доска ${board.id}`, queueKey });
          continue;
        }
        detailFetches += 1;
        try {
          if (byId.has(board.id)) continue;
          const full = await this.getBoard(board.id);
          if (byId.has(full.id)) {
            const prev = byId.get(full.id)!;
            if (!prev.queueKey) prev.queueKey = full.queueKey || queueKey;
            continue;
          }
          byId.set(full.id, { ...full, queueKey: full.queueKey || queueKey });
        } catch {
          if (!byId.has(board.id)) {
            byId.set(board.id, { id: board.id, name: `Доска ${board.id}`, queueKey });
          }
        }
      }
    }
    const stamped = [...byId.values()].filter((board) => board.queueKey === queueKey).slice(0, 8);
    for (const board of stamped) {
      try {
        const full = await this.getBoard(board.id);
        if (full.queueKey) {
          byId.set(board.id, {
            ...board,
            name: board.name || full.name,
            queueKey: full.queueKey,
          });
        }
      } catch {
        // Keep the queue that surfaced this board.
      }
    }
  }

  async listStatusTypes(): Promise<Record<string, string>> {
    const types = await this.loadStatusTypes();
    return Object.fromEntries(types);
  }

  private async loadStatusTypes(): Promise<Map<string, string>> {
    if (this.statusTypes) return this.statusTypes;
    const types = new Map<string, string>();
    for (let page = 1; page <= 20; page += 1) {
      const query = { perPage: 100, page };
      const payload = await this.request<unknown>('/v3/statuses', { query, retries: 1 }).catch(() =>
        this.request<unknown>('/v2/statuses', { query }),
      );
      const list = statusPage(payload);
      let added = 0;
      for (const status of list) {
        if (!status.key || !status.type) continue;
        if (!types.has(status.key)) added += 1;
        types.set(status.key, status.type);
      }
      if (list.length < 100 || added === 0) break;
    }
    this.statusTypes = types;
    return types;
  }

  private async loadPriorityOrders(): Promise<Map<string, number>> {
    if (this.priorityOrders) return this.priorityOrders;
    const list = await this.request<Array<{ key?: string; order?: number }>>('/v2/priorities');
    const orders = new Map<string, number>();
    for (const row of list) {
      const key = (row.key || '').trim();
      if (key && Number.isFinite(row.order)) orders.set(key, Number(row.order));
    }
    this.priorityOrders = orders;
    return orders;
  }

  async getBoardColumns(
    boardId: number,
    queueKey?: string,
    excludedTypes?: string[],
  ): Promise<{ columns: TrackerBoardColumn[]; issueTypes: Array<{ key: string; display: string }> }> {
    type RemoteColumn = {
      id: string | number;
      display?: string;
      name?: string;
      statuses?: Array<{ key?: string; display?: string }>;
    };
    const [columns, info] = await Promise.all([
      this.request<RemoteColumn[]>(`/v3/boards/${boardId}/columns`).catch(() =>
        this.request<RemoteColumn[]>(`/v2/boards/${boardId}/columns`),
      ),
      this.boardTypeStatuses(boardId, queueKey, excludedTypes),
    ]);
    const mapped = columns.map((c) => ({
      id: String(c.id),
      name: c.name || c.display || String(c.id),
      statuses: (c.statuses || []).flatMap((status) => {
        const key = status.key?.trim() || '';
        if (!key) return [];
        return [{ key, display: status.display || key }];
      }),
    }));
    return {
      columns: info.allowed ? keepStatuses(mapped, info.allowed) : mapped,
      issueTypes: info.types,
    };
  }

  async listBoardIssueTypes(
    boardId: number,
    queueKey?: string,
  ): Promise<Array<{ key: string; display: string }>> {
    const info = await this.boardTypeStatuses(boardId, queueKey, []);
    return info.types;
  }

  /** Saved queue plus every queue named in the board filter. */
  private async boardQueueKeys(boardId: number, queueKey?: string): Promise<string[]> {
    const keys = new Set<string>();
    const add = (value: unknown) => {
      if (typeof value !== 'string') return;
      const key = value.trim();
      if (key) keys.add(key);
    };
    add(queueKey);
    try {
      const board = await this.request<{
        queues?: Array<{ key?: string }>;
        autoFilterSettings?: {
          addFilterSettings?: { liveFilter?: QueueFilter };
          addActionSettings?: { liveFilter?: QueueFilter };
        };
      }>(`/v2/boards/${boardId}`, { retries: 1, timeoutMs: BOARD_LOOKUP_TIMEOUT_MS });
      for (const queue of board.queues || []) add(queue.key);
      const filters = [
        board.autoFilterSettings?.addFilterSettings?.liveFilter,
        board.autoFilterSettings?.addActionSettings?.liveFilter,
      ];
      for (const filter of filters) {
        for (const field of filter?.fieldValues || []) {
          if (field.key !== 'queue' && field.id !== 'queue') continue;
          for (const value of field.value || []) add(value.fixed?.key);
        }
      }
    } catch (error) {
      if (keys.size) return [...keys];
      throw error;
    }
    if (!keys.size) throw new Error('У доски не указана очередь, фильтр типов применить нельзя.');
    return [...keys];
  }

  /**
   * Issue types of the board's queues and the statuses of the types still checked.
   * `allowed` is null when workflows could not be read: columns stay unfiltered.
   */
  private async boardTypeStatuses(
    boardId: number,
    queueKey: string | undefined,
    excludedTypes: string[] | undefined,
  ): Promise<{ types: Array<{ key: string; display: string }>; allowed: Set<string> | null }> {
    let queueKeys: string[] = [];
    try {
      queueKeys = await this.boardQueueKeys(boardId, queueKey);
    } catch {
      return { types: [], allowed: null };
    }
    const loaded = await Promise.allSettled(
      queueKeys.map((key) =>
        this.request<{ workflows?: unknown }>(`/v3/queues/${encodeURIComponent(key)}`, {
          query: { expand: 'workflows' },
          retries: 1,
          timeoutMs: BOARD_LOOKUP_TIMEOUT_MS,
        }),
      ),
    );
    const bindings: Array<{ id: string; types: WorkflowType[] }> = [];
    for (const result of loaded) {
      if (result.status === 'fulfilled') {
        bindings.push(...workflowBindings(result.value.workflows));
        continue;
      }
      const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
      if (trackerDenied(message)) continue;
      throw result.reason;
    }
    const types = new Map<string, { key: string; display: string }>();
    const workflowIds = new Set<string>();
    for (const workflow of bindings) {
      workflowIds.add(workflow.id);
      for (const type of workflow.types) {
        if (!type.key || types.has(type.key)) continue;
        types.set(type.key, { key: type.key, display: type.display || type.key });
      }
    }
    const issueTypes = [...types.values()].sort((a, b) => a.display.localeCompare(b.display, 'ru'));
    if (!workflowIds.size) return { types: issueTypes, allowed: null };

    const excluded = new Set(excludedTypeKeys(excludedTypes).map((key) => key.toLowerCase()));
    const selected = issueTypes.filter((type) => !excluded.has(type.key.toLowerCase()));
    if (issueTypes.length && !selected.length) {
      throw new Error('Отметьте хотя бы один тип задачи.');
    }
    const selectedKeys = new Set(selected.map((type) => type.key));
    const wanted = new Set(
      bindings.filter((workflow) => workflow.types.some((type) => selectedKeys.has(type.key))).map((workflow) => workflow.id),
    );
    const bodies = await Promise.allSettled(
      [...wanted].map((id) =>
        this.request<WorkflowBody>(`/v3/workflows/${encodeURIComponent(id)}`, {
          retries: 1,
          timeoutMs: BOARD_LOOKUP_TIMEOUT_MS,
        }),
      ),
    );
    const allowed = new Set<string>();
    let read = false;
    for (const result of bodies) {
      if (result.status !== 'fulfilled') {
        const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
        if (trackerDenied(message)) continue;
        throw result.reason;
      }
      read = true;
      for (const step of result.value.steps || []) {
        const status = step.status;
        const key = typeof status === 'string' ? status : status?.key || '';
        if (key.trim()) allowed.add(key.trim());
      }
    }
    if (!read) return { types: issueTypes, allowed: null };
    return { types: issueTypes, allowed };
  }

  async getBoardSprints(boardId: number): Promise<TrackerSprint[]> {
    const sprints = await this.request<
      Array<{
        id: number;
        name?: string;
        display?: string;
        status?: string;
        archived?: boolean;
        startDate?: string | null;
        endDate?: string | null;
      }>
    >(`/v2/boards/${boardId}/sprints`);
    return sprints.map((s) => ({
      id: s.id,
      name: s.name || s.display || `Sprint ${s.id}`,
      status: s.status || (s.archived ? 'archived' : ''),
      archived: Boolean(s.archived || s.status === 'archived'),
      startDate: s.startDate,
      endDate: s.endDate,
    }));
  }

  async findIssues(query: string): Promise<TrackerIssue[]> {
    const issues: TrackerIssue[] = [];
    let page = 1;
    const now = Date.now();
    const [statusTypes, orders] = await Promise.all([
      this.loadStatusTypes().catch(() => new Map<string, string>()),
      this.loadPriorityOrders().catch(() => new Map<string, number>()),
    ]);
    while (page <= 50) {
      const batch = await this.request<RawTrackerIssue[]>('/v2/issues/_search', {
        method: 'POST',
        query: { page, perPage: 100 },
        body: { query },
      });
      for (const issue of batch) {
        issues.push(mapTrackerIssue(issue, now, statusTypes, orders));
      }
      if (batch.length < 100) break;
      page += 1;
    }
    return issues;
  }

  async getIssue(issueId: string): Promise<TrackerIssue> {
    const issue = await this.request<RawTrackerIssue>(`/v2/issues/${issueId}`);
    const [statusTypes, orders] = await Promise.all([
      this.loadStatusTypes().catch(() => new Map<string, string>()),
      this.loadPriorityOrders().catch(() => new Map<string, number>()),
    ]);
    return mapTrackerIssue(issue, Date.now(), statusTypes, orders);
  }

  async setIssueRole(
    issueId: string,
    role: 'assignee' | 'reviewer' | 'qa',
    login: string | null,
  ): Promise<TrackerIssue> {
    const field = role === 'assignee' ? 'assignee' : role === 'reviewer' ? 'kodRevu' : 'qaEngineer';
    await this.request(`/v2/issues/${encodeURIComponent(issueId)}`, {
      method: 'PATCH',
      body: { [field]: login },
    });
    return this.getIssue(issueId);
  }

  async setStoryPoints(issueId: string, points: number | null): Promise<TrackerIssue> {
    await this.request(`/v2/issues/${issueId}`, {
      method: 'PATCH',
      body: { storyPoints: points },
    });
    return this.getIssue(issueId);
  }

  async getIssueStory(issueId: string): Promise<{
    description: string;
    commentText: string;
    commentUrl: string;
    commentAuthor: string;
    commentAt: string;
    commentAttachments: Array<{ id: string; name: string }>;
  }> {
    const issue = await this.request<{ description?: string }>(`/v2/issues/${issueId}`);
    const comments = await this.listIssueComments(issueId);
    const last = newestComment(comments);
    const commentId = last?.longId || (last?.id != null ? String(last.id) : '');
    const base = `https://tracker.yandex.ru/${issueId}`;
    return {
      description: issue.description || '',
      commentText: last?.text || '',
      commentUrl: commentId ? `${base}#${commentId}` : base,
      commentAuthor: last?.createdBy?.display || '',
      commentAt: last?.createdAt || '',
      commentAttachments: commentFiles(last),
    };
  }

  /** One comment file. Bytes stay out of the story request. */
  async loadAttachment(issueKey: string, fileId: string, name: string): Promise<{ mime: string; dataUrl: string }> {
    if (!/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(issueKey) || !/^\d+$/.test(fileId)) {
      throw new Error('Некорректное вложение');
    }
    const safeName = encodeURIComponent((name || 'file').replace(/[/\\]/g, '_').slice(0, 180) || 'file');
    const meta: { mime?: string } = {};
    const bytes = await this.request<ArrayBuffer>(
      `/v2/issues/${encodeURIComponent(issueKey)}/attachments/${fileId}/${safeName}`,
      { binary: true, retries: 1, meta },
    );
    if (!bytes) throw new Error('Пустое вложение');
    if (bytes.byteLength > 12 * 1024 * 1024) throw new Error('Вложение слишком большое');
    const mime = fileMime(meta.mime || '', name);
    return { mime, dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` };
  }

  async addIssueComment(issueId: string, text: string): Promise<{
    description: string;
    commentText: string;
    commentUrl: string;
    commentAuthor: string;
    commentAt: string;
    commentAttachments: Array<{ id: string; name: string }>;
  }> {
    await this.request(`/v2/issues/${encodeURIComponent(issueId)}/comments`, {
      method: 'POST',
      body: { text },
    });
    return this.getIssueStory(issueId);
  }

  /**
   * Oldest page first. The comments method ignores `page` and continues after `id`.
   * A full page still carries `Link: rel="next"`; the page after the last one is empty.
   */
  async listIssueComments(issueId: string): Promise<TrackerComment[]> {
    const path = `/v3/issues/${encodeURIComponent(issueId)}/comments`;
    const perPage = LIST_PAGE_SIZE;
    const items: TrackerComment[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 40; page += 1) {
      const meta: { nextCursor?: string | null } = {};
      const batch =
        (await this.request<TrackerComment[]>(path, {
          query: { perPage, id: cursor },
          retries: 5,
          meta,
        })) || [];
      if (batch.length === 0) break;
      items.push(...batch);
      const tail = batch.length === perPage ? batch[batch.length - 1]?.id : undefined;
      const next = meta.nextCursor || (tail != null ? String(tail) : '');
      if (!next || seen.has(next)) break;
      seen.add(next);
      cursor = next;
      await pauseableWait(120);
    }
    return items;
  }

  async getTransitions(issueId: string): Promise<
    Array<{ id: string; display: string; toKey?: string; toDisplay?: string; screenId?: string }>
  > {
    const data = await this.request<
      Array<{
        id: string;
        display: string;
        to?: { key?: string; display?: string };
        screen?: { id?: string | number };
      }>
    >(`/v2/issues/${issueId}/transitions`);
    return data.map((t) => ({
      id: t.id,
      display: t.display,
      toKey: t.to?.key,
      toDisplay: t.to?.display,
      screenId: t.screen?.id != null ? String(t.screen.id) : undefined,
    }));
  }

  async transitionFields(screenId: string): Promise<Array<{ id: string; name: string; type: string }>> {
    const screen = await this.request<{
      elements?: Array<{ required?: boolean; field?: { id?: string; display?: string } }>;
    }>(`/v2/screens/${encodeURIComponent(screenId)}`);
    const fields: Array<{ id: string; name: string; type: string }> = [];
    for (const element of screen.elements || []) {
      const id = (element.field?.id || '').trim();
      if (!element.required || !id) continue;
      const meta = await this.fieldMeta(id);
      fields.push({
        id,
        name: (element.field?.display || '').trim() || meta.name || id,
        type: meta.type,
      });
    }
    return fields;
  }

  async executeTransition(
    issueId: string,
    transitionId: string,
    values?: Record<string, string>,
  ): Promise<void> {
    const body: Record<string, string> = {};
    for (const [key, value] of Object.entries(values || {})) {
      const trimmed = value.trim();
      if (trimmed) body[key] = trimmed;
    }
    await this.request(`/v2/issues/${issueId}/transitions/${transitionId}/_execute`, {
      method: 'POST',
      body,
    });
  }

  async listStatusTypeMap(): Promise<Map<string, string>> {
    return this.loadStatusTypes();
  }

  async getChangelog(issueKey: string): Promise<TrackerChangelogEvent[]> {
    return this.readChangelog(issueKey, { cap: 30 });
  }

  /** Changes at or after `sinceMs`. Older pages are not requested. */
  async getChangelogSince(issueKey: string, sinceMs: number): Promise<TrackerChangelogEvent[]> {
    if (!Number.isFinite(sinceMs)) return this.getChangelog(issueKey);
    const events = await this.readChangelog(issueKey, { afterId: changelogIdBefore(sinceMs), cap: 40 });
    return events.filter((event) => {
      const at = Date.parse(event.updatedAt || '');
      return !Number.isFinite(at) || at >= sinceMs;
    });
  }

  /**
   * Every change of one field, oldest page first.
   * A missing or rejected field is an empty history, not a failed summary.
   */
  async getFieldChangelog(issueKey: string, field: string): Promise<TrackerChangelogEvent[]> {
    try {
      return await this.readChangelog(issueKey, { field, cap: 20 });
    } catch (error) {
      if (isTrackerStopped(error)) throw error;
      const message = error instanceof Error ? error.message : '';
      if (/^Tracker API (400|404|422)\b/.test(message)) return [];
      throw error;
    }
  }

  /**
   * Changelog ignores `page` and continues after `id`.
   * A full page carries `Link: rel="next"`; the page after the last one is short.
   */
  private async readChangelog(
    issueKey: string,
    options: { afterId?: string; field?: string; cap: number },
  ): Promise<TrackerChangelogEvent[]> {
    const path = changelogPath(issueKey);
    const items: TrackerChangelogEvent[] = [];
    const seen = new Set<string>();
    let cursor = options.afterId || '';
    for (let page = 0; page < options.cap; page += 1) {
      const meta: { nextCursor?: string | null } = {};
      const batch =
        (await this.request<TrackerChangelogEvent[]>(path, {
          query: { perPage: LIST_PAGE_SIZE, id: cursor || undefined, field: options.field },
          retries: 5,
          meta,
        })) || [];
      if (batch.length === 0) break;
      items.push(...batch);
      const tail = batch.length === LIST_PAGE_SIZE ? batch[batch.length - 1]?.id : undefined;
      const next = meta.nextCursor || (tail != null ? String(tail) : '');
      if (!next || seen.has(next)) break;
      seen.add(next);
      cursor = next;
      await pauseableWait(120);
    }
    return uniqueChangelog(items);
  }
}

export type TrackerComment = {
  id?: string | number;
  longId?: string;
  text?: string;
  createdAt?: string;
  type?: string;
  createdBy?: {
    id?: string | number;
    display?: string;
    login?: string;
    passportUid?: string | number;
  };
  attachments?: Array<{ id?: string | number; display?: string; name?: string }>;
};

function commentFiles(comment: TrackerComment | null): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();
  for (const item of comment?.attachments || []) {
    const id = String(item?.id ?? '').trim();
    if (!/^\d+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: (item.display || item.name || '').trim() || `file-${id}` });
  }
  return out;
}

function fileMime(header: string, name: string): string {
  const clean = header.split(';')[0].trim().toLowerCase();
  if (clean && clean !== 'application/octet-stream') return clean;
  const ext = (name.toLowerCase().split('.').pop() || '').trim();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return clean || 'application/octet-stream';
}

function newestComment(comments: TrackerComment[]): TrackerComment | null {
  let last: TrackerComment | null = null;
  let lastAt = Number.NEGATIVE_INFINITY;
  for (const item of comments) {
    if (isReactionComment(item.text, item.type)) continue;
    const at = Date.parse(item.createdAt || '');
    if (!last || (Number.isFinite(at) && at >= lastAt)) {
      last = item;
      lastAt = Number.isFinite(at) ? at : lastAt;
    }
  }
  return last;
}

function nextLinkId(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(',')) {
    const urlMatch = part.match(/<([^>]+)>/);
    const relMatch = part.match(/;\s*rel="?([^";]+)"?/i);
    if (!urlMatch || !relMatch || relMatch[1].toLowerCase() !== 'next') continue;
    try {
      const id = new URL(urlMatch[1], 'https://api.tracker.yandex.net').searchParams.get('id');
      if (id) return id;
    } catch {
      continue;
    }
  }
  return null;
}

function changelogPath(issueKey: string): string {
  return `/v2/issues/${encodeURIComponent(issueKey)}/changelog`;
}

function uniqueChangelog(events: TrackerChangelogEvent[]): TrackerChangelogEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    const key = `${event.id || ''}|${event.updatedAt || ''}|${event.type || ''}|${event.comments?.added?.length || 0}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Changelog id is an ObjectId. One just before `sinceMs` skips every older page. */
function changelogIdBefore(sinceMs: number): string {
  const seconds = Math.floor(sinceMs / 1000) - 1;
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  return `${seconds.toString(16).padStart(8, '0')}ffffffffffffffff`;
}

export type TrackerChangelogEvent = {
  id?: string;
  updatedAt?: string;
  updatedBy?: {
    id?: string | number;
    display?: string;
    login?: string;
    passportUid?: string | number;
    cloudUid?: string;
  } | null;
  type?: string;
  fields?: Array<{
    field?: { id?: string; display?: string } | string;
    from?: unknown;
    to?: unknown;
  }>;
  comments?: {
    added?: Array<{
      id?: string;
      display?: string;
      createdBy?: TrackerComment['createdBy'];
    }>;
  };
};

type RawTrackerIssue = {
  key: string;
  summary: string;
  status?: { key?: string; display?: string };
  assignee?: { id?: string | number; display?: string };
  statusStartTime?: string | null;
  createdAt?: string | null;
  createdBy?: { display?: string | null } | null;
  updatedAt?: string | null;
  updatedBy?: {
    id?: string | number | null;
    display?: string | null;
    login?: string | null;
    cloudUid?: string | null;
    passportUid?: string | number | null;
  } | null;
  deadline?: string | null;
  lastCommentUpdatedAt?: string | null;
  kodRevu?: {
    id?: string | number;
    display?: string;
    login?: string;
    cloudUid?: string;
    passportUid?: string | number;
  } | null;
  qaEngineer?: {
    id?: string | number;
    display?: string;
    login?: string;
    cloudUid?: string;
    passportUid?: string | number;
  } | null;
  sprint?: Array<{ id?: string | number; display?: string }> | null;
  boards?: Array<{ id?: number | string; name?: string | null }> | null;
  storyPoints?: number | null;
  epic?: { key?: string; display?: string } | null;
  priority?: { key?: string; display?: string } | null;
};

export function isReactionComment(text: string | null | undefined, type?: string | null): boolean {
  const kind = (type || '').toLowerCase();
  if (kind.includes('reaction') || kind.includes('emoji')) return true;
  const raw = (text || '').trim();
  if (!raw) return false;
  const core = raw.replace(/\p{Extended_Pictographic}|\p{Emoji_Component}|\uFE0F|\u200D|\s/gu, '');
  return core.length === 0;
}

function mapTrackerIssue(
  issue: RawTrackerIssue,
  now: number,
  statusTypes?: Map<string, string>,
  orders?: Map<string, number>,
): TrackerIssue {
  const rawId = issue.assignee?.id != null ? String(issue.assignee.id) : null;
  const looksLikeUid = rawId != null && /^\d+$/.test(rawId);
  const statusStartTime = issue.statusStartTime || null;
  let daysInStatus: number | null = null;
  if (statusStartTime) {
    const t = Date.parse(statusStartTime);
    if (!Number.isNaN(t)) {
      daysInStatus = Math.max(0, Math.floor((now - t) / (24 * 60 * 60 * 1000)));
    }
  }
  const sprint = issue.sprint?.[0];
  const sprintIdRaw = sprint?.id;
  const sprintId =
    sprintIdRaw != null && String(sprintIdRaw) !== '' ? Number(sprintIdRaw) : null;
  const boardIds = (issue.boards || [])
    .map((b) => Number(b.id))
    .filter((id) => Number.isFinite(id));
  return {
    key: issue.key,
    summary: issue.summary,
    statusKey: issue.status?.key || '',
    statusDisplay: issue.status?.display || '',
    statusType: statusTypes?.get(issue.status?.key || '') || undefined,
    assigneeLogin: looksLikeUid ? null : rawId,
    assigneeUid: looksLikeUid ? rawId : null,
    assigneeDisplay: issue.assignee?.display || null,
    url: `https://tracker.yandex.ru/${issue.key}`,
    reviewerDisplay: issue.kodRevu?.display || null,
    qaDisplay: issue.qaEngineer?.display || null,
    reviewerUid: issue.kodRevu?.id != null ? String(issue.kodRevu.id) : null,
    qaUid: issue.qaEngineer?.id != null ? String(issue.qaEngineer.id) : null,
    reviewerMatchKeys: collectPersonMatchKeys(issue.kodRevu),
    qaMatchKeys: collectPersonMatchKeys(issue.qaEngineer),
    statusStartTime,
    daysInStatus,
    createdAt: issue.createdAt || null,
    authorDisplay: issue.createdBy?.display || null,
    updatedAt: issue.updatedAt || null,
    updatedByDisplay: issue.updatedBy?.display || null,
    updatedByMatchKeys: collectPersonMatchKeys(issue.updatedBy),
    deadline: issue.deadline || null,
    lastCommentUpdatedAt: issue.lastCommentUpdatedAt || null,
    sprintId: Number.isFinite(sprintId) ? sprintId : null,
    sprintName: sprint?.display || null,
    boardIds,
    storyPoints: storyPointsOf(issue.storyPoints),
    ...epicOf(issue.epic),
    ...priorityFields(issue.priority, orders),
  };
}

function epicOf(epic?: { key?: string; display?: string } | null): {
  epicKey: string | null;
  epicDisplay: string | null;
} {
  const key = (epic?.key || '').trim();
  if (!key) return { epicKey: null, epicDisplay: null };
  return { epicKey: key, epicDisplay: (epic?.display || '').trim() || null };
}

function storyPointsOf(value: unknown): number | null {
  if (value == null || value === '') return null;
  const points = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(points) ? points : null;
}

export function buildIssuesQuery(params: {
  boardId?: number | null;
  queueKey?: string | null;
  sprintIds: number[];
  logins: string[];
  /**
   * Sprint boards are matched by their sprints.
   * Boards that cannot have sprints (Tracker 400) are matched by board membership.
   */
  membership?: 'sprint' | 'board';
  /** Default true — pass false to keep issues that already have a resolution. */
  unresolvedOnly?: boolean;
  /** Match issues that are not in any sprint. */
  emptySprint?: boolean;
}): string {
  const parts: string[] = [];
  const queueKey = (params.queueKey || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (queueKey) parts.push(`Queue: ${queueKey}`);
  if (params.boardId != null) {
    if (params.membership === 'board') parts.push(`Boards: ${params.boardId}`);
    else parts.push(`"Sprints By Board": ${params.boardId}`);
  }
  if (params.emptySprint) parts.push('"Sprint": empty()');
  else if (params.sprintIds.length) {
    parts.push(`"Sprint": ${params.sprintIds.join(',')}`);
  }
  if (params.logins.length) {
    const assignees = params.logins.map((l) => `"${l}"`).join(',');
    parts.push(`"Assignee": ${assignees}`);
  }
  if (params.unresolvedOnly !== false) {
    parts.push('"Resolution": unresolved()');
  }
  return parts.join(' AND ');
}

function safePath(url: URL): string {
  const params = new URLSearchParams(url.search);
  for (const key of [...params.keys()]) {
    if (/token|password|secret|authorization|oauth|key/i.test(key)) params.set(key, '•••');
  }
  const search = params.toString();
  return search ? `${url.pathname}?${search}` : url.pathname;
}

function safeDetail(body: unknown): string {
  if (!body || typeof body !== 'object' || !('query' in body)) return '';
  const query = (body as { query?: unknown }).query;
  if (typeof query !== 'string') return '';
  return query.replace(/oauth|token|password|secret/gi, '•••').slice(0, 220);
}
