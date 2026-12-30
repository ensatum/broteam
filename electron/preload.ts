import { contextBridge, ipcRenderer } from 'electron';
import type {
  BoardColumnConfig,
  BoardConfig,
  ColumnGroup,
  BoardMatrix,
  SavedBoard,
  Developer,
  SnapshotPayload,
  TrackerBoard,
  TrackerBoardColumn,
  GithubSource,
  TrackerConnection,
  TrackerSprint,
  TrackerUser,
  TrackerIssue,
  IssueNoteRecord,
  LocalDraft,
  DeveloperTodo,
} from '../shared/types';
import type { AppUpdateProgress } from '../shared/appUpdate';
import type { SummaryBuildRequest, SummaryColumnTime, SummaryReport, SummaryRow, SummarySlice } from '../shared/summary';
import type { StoryPointColors, StoryPointCopy } from '../shared/storyPoints';

export type BackupSections = {
  settings: boolean;
  tasks: boolean;
  summary: boolean;
  drafts: boolean;
};

export type ElectronApi = {
  getGithub: () => Promise<GithubSource>;
  saveGithub: (source: GithubSource) => Promise<GithubSource>;
  testGithub: (source: GithubSource) => Promise<boolean>;
  getConnection: () => Promise<TrackerConnection>;
  saveConnection: (connection: TrackerConnection) => Promise<TrackerConnection>;
  testConnection: (
    connection?: TrackerConnection,
  ) => Promise<{ login: string; display: string; uid: number }>;
  getBoard: () => Promise<BoardConfig>;
  saveBoard: (board: BoardConfig) => Promise<BoardConfig>;
  listDevelopers: () => Promise<Developer[]>;
  getBoardRowPrefs: () => Promise<Record<string, { hidden: number[]; shown: number[] }>>;
  saveBoardRowPrefs: (
    prefs: Record<string, { hidden: number[]; shown: number[] }>,
  ) => Promise<Record<string, { hidden: number[]; shown: number[] }>>;
  getRightTool: () => Promise<'summary' | 'drafts' | 'off' | null>;
  getBoardLibrary: () => Promise<import('../shared/boardLibrary').BoardLibrary>;
  saveBoardLibrary: (value: import('../shared/boardLibrary').BoardLibrary) => Promise<import('../shared/boardLibrary').BoardLibrary>;
  getBoardSetupDone: () => Promise<boolean>;
  finishBoardSetup: () => Promise<boolean>;
  boardPackPresent: () => Promise<boolean>;
  peekBoardPack: (secret: string) => Promise<{ boards: Array<{ name: string; alias: string }> } | null>;
  applyBoardPack: (secret: string) => Promise<boolean>;
  getStoryPointPalette: () => Promise<{ colors: StoryPointColors; copy: StoryPointCopy }>;
  saveStoryPointPalette: (value: {
    colors: StoryPointColors;
    copy: StoryPointCopy;
  }) => Promise<{ colors: StoryPointColors; copy: StoryPointCopy }>;
  getCloseToTray: () => Promise<boolean>;
  setCloseToTray: (value: boolean) => Promise<boolean>;
  saveRightTool: (tool: 'summary' | 'drafts' | 'off') => Promise<'summary' | 'drafts' | 'off'>;
  replaceDevelopers: (
    developers: Array<Omit<Developer, 'id'> & { id?: number }>,
  ) => Promise<Developer[]>;
  listSavedBoards: () => Promise<SavedBoard[]>;
  replaceSavedBoards: (
    boards: Array<Omit<SavedBoard, 'id'> & { id?: number }>,
  ) => Promise<SavedBoard[]>;
  getActiveBoard: () => Promise<number | null>;
  setActiveBoard: (id: number) => Promise<number | null>;
  listIssueNoteLinks: () => Promise<Record<string, number[]>>;
  setIssueNoteLinks: (issueKey: string, participantIds: number[]) => Promise<number[]>;
  listColumns: () => Promise<BoardColumnConfig[]>;
  listColumnGroups: () => Promise<ColumnGroup[]>;
  saveColumnGroups: (
    boardLocalId: number,
    drafts: Array<{
      id?: number;
      name: string;
      color: string;
      sortOrder: number;
      collapsed: boolean;
      statusKeys: string[];
    }>,
    columnOrder?: string[],
  ) => Promise<{ groups: ColumnGroup[]; columns: BoardColumnConfig[] }>;
  replaceColumns: (
    columns: Array<Omit<BoardColumnConfig, 'id'> & { id?: number }>,
  ) => Promise<BoardColumnConfig[]>;
  searchUsers: (query: string) => Promise<TrackerUser[]>;
  listBoards: (queue?: string, known?: TrackerBoard[]) => Promise<TrackerBoard[]>;
  searchBoards: (query: string, queue?: string, known?: TrackerBoard[]) => Promise<TrackerBoard[]>;
  getBoardColumns: (
    boardId: number,
    queueKey?: string,
    excludedTypes?: string[],
  ) => Promise<{ columns: TrackerBoardColumn[]; issueTypes: Array<{ key: string; display: string }> }>;
  listBoardIssueTypes: (
    boardId: number,
    queueKey?: string,
  ) => Promise<Array<{ key: string; display: string }>>;
  listStatusTypes: () => Promise<Record<string, string>>;
  getBoardSprints: (boardId: number) => Promise<TrackerSprint[]>;
  getTransitions: (
    issueKey: string,
  ) => Promise<Array<{ id: string; display: string; toKey?: string; toDisplay?: string; screenId?: string }>>;
  transitionFields: (screenId: string) => Promise<Array<{ id: string; name: string; type: string }>>;
  getIssueStory: (issueKey: string) => Promise<{
    description: string;
    commentText: string;
    commentUrl: string;
    commentAuthor: string;
    commentAt: string;
    commentAttachments: Array<{ id: string; name: string }>;
  }>;
  loadTrackerFile: (issueKey: string, fileId: string, name: string) => Promise<{ mime: string; dataUrl: string }>;
  addIssueComment: (issueKey: string, text: string) => Promise<{
    description: string;
    commentText: string;
    commentUrl: string;
    commentAuthor: string;
    commentAt: string;
    commentAttachments: Array<{ id: string; name: string }>;
  }>;
  refreshIssue: (issueKey: string) => Promise<BoardMatrix>;
  setIssueRole: (issueKey: string, role: 'assignee' | 'reviewer' | 'qa', login: string | null) => Promise<BoardMatrix>;
  setStoryPoints: (issueKey: string, points: number | null) => Promise<BoardMatrix>;
  executeTransition: (
    issueKey: string,
    transitionId: string,
    values?: Record<string, string>,
  ) => Promise<BoardMatrix>;
  refreshBoard: (boardLocalId?: number) => Promise<BoardMatrix>;
  getLastBoard: (boardLocalId?: number) => Promise<BoardMatrix | null>;
  readLog: () => Promise<string>;
  revealLog: () => Promise<void>;
  saveLastBoard: (matrix: BoardMatrix) => Promise<boolean>;
  listIssueNotes: () => Promise<IssueNoteRecord[]>;
  setIssueNote: (issueKey: string, note: string) => Promise<string>;
  setDeveloperNote: (developerId: number, note: string) => Promise<boolean>;
  toggleIssueBookmark: (issueKey: string) => Promise<boolean>;
  listDeveloperTodos: (developerId?: number) => Promise<DeveloperTodo[]>;
  createDeveloperTodo: (
    developerId: number,
    title: string,
    body: string,
  ) => Promise<DeveloperTodo>;
  updateDeveloperTodo: (
    id: number,
    patch: { title?: string; body?: string; developerId?: number },
  ) => Promise<DeveloperTodo | null>;
  deleteDeveloperTodo: (id: number) => Promise<boolean>;
  assignDraftToDeveloper: (draftId: number, developerId: number) => Promise<DeveloperTodo>;
  listDrafts: () => Promise<LocalDraft[]>;
  createDraft: (title: string, body: string) => Promise<LocalDraft>;
  updateDraft: (id: number, title: string, body: string) => Promise<LocalDraft | null>;
  setDraftPeople: (id: number, peopleIds: number[]) => Promise<LocalDraft | null>;
  setDraftFavorite: (id: number, favorite: boolean) => Promise<LocalDraft | null>;
  setDraftDone: (id: number, done: boolean) => Promise<LocalDraft | null>;
  setDraftNote: (id: number, note: string) => Promise<LocalDraft | null>;
  deleteDraft: (id: number) => Promise<boolean>;
  exportBackup: (
    sections: BackupSections,
  ) => Promise<{ ok: true; path: string } | { ok: false; reason: 'cancelled' }>;
  importBackup: (
    sections: BackupSections,
  ) => Promise<
    | { ok: true; applied: string[]; path: string }
    | { ok: false; reason: 'cancelled' }
  >;
  inspectBackup: () => Promise<
    | { ok: true; path: string; found: BackupSections }
    | { ok: false; reason: 'cancelled' }
  >;
  importBackupPath: (
    filePath: string,
    sections: BackupSections,
  ) => Promise<{ ok: true; applied: string[]; path: string }>;
  listSnapshots: () => Promise<Array<{ id: number; date: string; createdAt: string }>>;
  getSnapshot: (
    id: number,
  ) => Promise<{
    id: number;
    date: string;
    createdAt: string;
    payload: SnapshotPayload;
  } | null>;
  snapshotExists: (date: string) => Promise<boolean>;
  createSnapshot: (
    date: string,
    replaceExisting: boolean,
  ) => Promise<
    | { ok: true; snapshot: { id: number; date: string; createdAt: string } }
    | { ok: false; reason: 'exists' }
  >;
  deleteSnapshot: (id: number) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  notify: (body: string) => Promise<boolean>;
  notifyShellReady: () => void;
  getAppInfo: () => Promise<{ name: string; version: string; headerVersion: string }>;
  updateAppFromRepo: () => Promise<{ updated: boolean; restarted: boolean; message: string }>;
  onAppUpdateProgress: (listener: (progress: AppUpdateProgress) => void) => () => void;
  onTrayShow: (listener: () => void) => () => void;
  sessionLog: (level: 'info' | 'error', message: string, extra?: unknown) => void;
  resetTrackerActivity: () => Promise<{ total: number; inflight: number; sinceRefresh: number; dayTotal: number }>;
  resetApiCounters: () => Promise<{ total: number; inflight: number; sinceRefresh: number; dayTotal: number }>;
  beginBoardRefresh: () => Promise<{ total: number; inflight: number; sinceRefresh: number; dayTotal: number }>;
  trackerUsage: () => Promise<{ total: number; inflight: number; sinceRefresh: number; dayTotal: number }>;
  storageStats: () => Promise<{ database: number; settings: number; logs: number }>;
  onTrackerActivity: (
    listener: (state: { total: number; inflight: number; sinceRefresh: number; dayTotal: number }) => void,
  ) => () => void;
  onTrackerGate: (listener: (state: { paused: boolean }) => void) => () => void;
  pauseTracker: () => Promise<{ paused: boolean }>;
  resumeTracker: () => Promise<{ paused: boolean }>;
  abortTracker: () => Promise<{ paused: boolean }>;
  listTrackerRuns: () => Promise<
    Array<{ id: number; title: string; done: number; total: number; requests: number }>
  >;
  cancelTrackerRun: (id: number) => Promise<
    Array<{ id: number; title: string; done: number; total: number; requests: number }>
  >;
  onTrackerRuns: (
    listener: (runs: Array<{ id: number; title: string; done: number; total: number; requests: number }>) => void,
  ) => () => void;
  clearWorkData: () => Promise<{ database: number; settings: number; logs: number }>;
  onWorkCleared: (listener: () => void) => () => void;
  listIssueChanges: () => Promise<
    Array<{ issueKey: string; boardLocalId: number; text: string; at: string; seen: boolean }>
  >;
  dismissIssueChanges: (
    boardLocalId: number,
    issueKeys: string[],
  ) => Promise<
    Array<{ issueKey: string; boardLocalId: number; text: string; at: string; seen: boolean }>
  >;
  getSummaryNotes: (
    boardLocalId: number,
    participantId: number,
  ) => Promise<{ report: string; issues: Record<string, string> }>;
  setSummaryReportNote: (boardLocalId: number, participantId: number, body: string) => Promise<boolean>;
  setSummaryIssueNote: (
    boardLocalId: number,
    participantId: number,
    issueKey: string,
    body: string,
  ) => Promise<boolean>;
  listSummaryCache: (boardLocalId: number) => Promise<{ people: number[]; shared: boolean }>;
  openSummary: (request: SummaryBuildRequest) => Promise<SummarySlice | null>;
  buildSummary: (request: SummaryBuildRequest) => Promise<SummaryReport | null>;
  refreshSummaryIssue: (
    request: SummaryBuildRequest,
    issueKey: string,
    boardLocalId: number,
  ) => Promise<SummaryRow | null>;
  loadSummaryHours: (
    request: SummaryBuildRequest,
    issueKey: string,
    boardLocalId: number,
  ) => Promise<SummaryColumnTime[]>;
  onSummaryProgress: (
    listener: (progress: {
      row: SummaryRow | null;
      index: number;
      total: number;
      requests: number;
      epoch?: number;
    }) => void,
  ) => () => void;
  getConsole: () => Promise<{
    api: Array<{ at: string; method: string; path: string; status: number; ms: number; detail: string }>;
    log: Array<{ at: string; level: string; message: string }>;
  }>;
  onConsoleApi: (
    listener: (line: { at: string; method: string; path: string; status: number; ms: number; detail: string }) => void,
  ) => () => void;
  onConsoleLog: (listener: (line: { at: string; level: string; message: string }) => void) => () => void;
  exportSummary: (
    format: 'xlsx' | 'docx',
    report: SummaryReport & { reportNote?: string; issueNotes?: Record<string, string> },
  ) => Promise<{ ok: true; path: string } | { ok: false; reason: 'cancelled' }>;
};

const api: ElectronApi = {
  getGithub: () => ipcRenderer.invoke('settings:getGithub'),
  saveGithub: (source) => ipcRenderer.invoke('settings:saveGithub', source),
  testGithub: (source) => ipcRenderer.invoke('settings:testGithub', source),
  getConnection: () => ipcRenderer.invoke('settings:getConnection'),
  saveConnection: (connection) => ipcRenderer.invoke('settings:saveConnection', connection),
  testConnection: (connection) => ipcRenderer.invoke('settings:testConnection', connection),
  getBoard: () => ipcRenderer.invoke('settings:getBoard'),
  saveBoard: (board) => ipcRenderer.invoke('settings:saveBoard', board),
  listDevelopers: () => ipcRenderer.invoke('developers:list'),
  getBoardRowPrefs: () => ipcRenderer.invoke('boardRows:get'),
  saveBoardRowPrefs: (prefs) => ipcRenderer.invoke('boardRows:save', prefs),
  getRightTool: () => ipcRenderer.invoke('rightTool:get'),
  getBoardLibrary: () => ipcRenderer.invoke('settings:getBoardLibrary'),
  saveBoardLibrary: (value) => ipcRenderer.invoke('settings:saveBoardLibrary', value),
  getBoardSetupDone: () => ipcRenderer.invoke('settings:getBoardSetupDone'),
  finishBoardSetup: () => ipcRenderer.invoke('settings:finishBoardSetup'),
  boardPackPresent: () => ipcRenderer.invoke('boardPack:present'),
  peekBoardPack: (secret) => ipcRenderer.invoke('boardPack:peek', secret),
  applyBoardPack: (secret) => ipcRenderer.invoke('boardPack:apply', secret),
  getStoryPointPalette: () => ipcRenderer.invoke('settings:getStoryPointPalette'),
  saveStoryPointPalette: (value) => ipcRenderer.invoke('settings:saveStoryPointPalette', value),
  getCloseToTray: () => ipcRenderer.invoke('app:getCloseToTray'),
  setCloseToTray: (value) => ipcRenderer.invoke('app:setCloseToTray', value),
  saveRightTool: (tool) => ipcRenderer.invoke('rightTool:save', tool),
  replaceDevelopers: (developers) => ipcRenderer.invoke('developers:replace', developers),
  listSavedBoards: () => ipcRenderer.invoke('boards:list'),
  replaceSavedBoards: (boards) => ipcRenderer.invoke('boards:replace', boards),
  getActiveBoard: () => ipcRenderer.invoke('boards:getActive'),
  setActiveBoard: (id) => ipcRenderer.invoke('boards:setActive', id),
  listIssueNoteLinks: () => ipcRenderer.invoke('notes:listLinks'),
  setIssueNoteLinks: (issueKey, participantIds) =>
    ipcRenderer.invoke('notes:setLinks', issueKey, participantIds),
  listColumns: () => ipcRenderer.invoke('columns:list'),
  listColumnGroups: () => ipcRenderer.invoke('columns:listGroups'),
  saveColumnGroups: (boardLocalId, drafts, columnOrder) =>
    ipcRenderer.invoke('columns:saveGroups', boardLocalId, drafts, columnOrder),
  replaceColumns: (columns) => ipcRenderer.invoke('columns:replace', columns),
  searchUsers: (query) => ipcRenderer.invoke('tracker:searchUsers', query),
  listBoards: (queue, known) => ipcRenderer.invoke('tracker:listBoards', queue, known),
  searchBoards: (query, queue, known) =>
    ipcRenderer.invoke('tracker:searchBoards', query, queue, known),
  getBoardColumns: (boardId, queueKey, excludedTypes) =>
    ipcRenderer.invoke('tracker:getBoardColumns', boardId, queueKey, excludedTypes),
  listBoardIssueTypes: (boardId, queueKey) =>
    ipcRenderer.invoke('tracker:boardIssueTypes', boardId, queueKey),
  listStatusTypes: () => ipcRenderer.invoke('tracker:statusTypes'),
  getBoardSprints: (boardId) => ipcRenderer.invoke('tracker:getBoardSprints', boardId),
  getTransitions: (issueKey) => ipcRenderer.invoke('tracker:getTransitions', issueKey),
  transitionFields: (screenId) => ipcRenderer.invoke('tracker:transitionFields', screenId),
  getIssueStory: (issueKey) => ipcRenderer.invoke('tracker:issueStory', issueKey),
  loadTrackerFile: (issueKey, fileId, name) => ipcRenderer.invoke('tracker:file', issueKey, fileId, name),
  addIssueComment: (issueKey, text) => ipcRenderer.invoke('tracker:addIssueComment', issueKey, text),
    refreshIssue: (issueKey) => ipcRenderer.invoke('tracker:refreshIssue', issueKey),
    setIssueRole: (issueKey, role, login) => ipcRenderer.invoke('tracker:setIssueRole', issueKey, role, login),
    setStoryPoints: (issueKey, points) => ipcRenderer.invoke('tracker:setStoryPoints', issueKey, points),
  executeTransition: (issueKey, transitionId, values) =>
    ipcRenderer.invoke('tracker:executeTransition', issueKey, transitionId, values),
  refreshBoard: (boardLocalId) => ipcRenderer.invoke('board:refresh', boardLocalId),
  getLastBoard: (boardLocalId) => ipcRenderer.invoke('board:getLast', boardLocalId),
  readLog: () => ipcRenderer.invoke('log:read'),
  revealLog: () => ipcRenderer.invoke('log:reveal'),
  saveLastBoard: (matrix) => ipcRenderer.invoke('board:saveLast', matrix),
  listIssueNotes: () => ipcRenderer.invoke('notes:list'),
  setIssueNote: (issueKey, note) => ipcRenderer.invoke('notes:setIssue', issueKey, note),
  setDeveloperNote: (developerId, note) =>
    ipcRenderer.invoke('notes:setDeveloper', developerId, note),
  toggleIssueBookmark: (issueKey) => ipcRenderer.invoke('bookmarks:toggle', issueKey),
  listDeveloperTodos: (developerId) => ipcRenderer.invoke('todos:list', developerId),
  createDeveloperTodo: (developerId, title, body) =>
    ipcRenderer.invoke('todos:create', developerId, title, body),
  updateDeveloperTodo: (id, patch) => ipcRenderer.invoke('todos:update', id, patch),
  deleteDeveloperTodo: (id) => ipcRenderer.invoke('todos:delete', id),
  assignDraftToDeveloper: (draftId, developerId) =>
    ipcRenderer.invoke('drafts:assign', draftId, developerId),
  listDrafts: () => ipcRenderer.invoke('drafts:list'),
  createDraft: (title, body) => ipcRenderer.invoke('drafts:create', title, body),
  updateDraft: (id, title, body) => ipcRenderer.invoke('drafts:update', id, title, body),
  setDraftPeople: (id, peopleIds) => ipcRenderer.invoke('drafts:people', id, peopleIds),
  setDraftFavorite: (id, favorite) => ipcRenderer.invoke('drafts:favorite', id, favorite),
  setDraftDone: (id, done) => ipcRenderer.invoke('drafts:done', id, done),
  setDraftNote: (id, note) => ipcRenderer.invoke('drafts:note', id, note),
  deleteDraft: (id) => ipcRenderer.invoke('drafts:delete', id),
  exportBackup: (sections) => ipcRenderer.invoke('backup:export', sections),
  importBackup: (sections) => ipcRenderer.invoke('backup:import', sections),
  inspectBackup: () => ipcRenderer.invoke('backup:inspect'),
  importBackupPath: (filePath, sections) => ipcRenderer.invoke('backup:importPath', filePath, sections),
  listSnapshots: () => ipcRenderer.invoke('snapshots:list'),
  getSnapshot: (id) => ipcRenderer.invoke('snapshots:get', id),
  snapshotExists: (date) => ipcRenderer.invoke('snapshots:exists', date),
  createSnapshot: (date, replaceExisting) =>
    ipcRenderer.invoke('snapshots:create', date, replaceExisting),
  deleteSnapshot: (id) => ipcRenderer.invoke('snapshots:delete', id),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  notify: (body) => ipcRenderer.invoke('app:notify', body),
  notifyShellReady: () => ipcRenderer.send('app:shellReady'),
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  updateAppFromRepo: () => ipcRenderer.invoke('app:updateFromRepo'),
  onAppUpdateProgress: (listener) => {
    const wrapped = (_event: unknown, progress: AppUpdateProgress) => listener(progress);
    ipcRenderer.on('app:updateProgress', wrapped);
    return () => ipcRenderer.removeListener('app:updateProgress', wrapped);
  },
  onTrayShow: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on('tray:show', wrapped);
    return () => ipcRenderer.removeListener('tray:show', wrapped);
  },
  sessionLog: (level, message, extra) => ipcRenderer.send('log:write', level, message, extra),
  resetTrackerActivity: () => ipcRenderer.invoke('tracker:resetActivity'),
  resetApiCounters: () => ipcRenderer.invoke('tracker:resetCounters'),
  beginBoardRefresh: () => ipcRenderer.invoke('tracker:beginBoardRefresh'),
  trackerUsage: () => ipcRenderer.invoke('tracker:usage'),
  storageStats: () => ipcRenderer.invoke('app:storageStats'),
  onTrackerActivity: (listener) => {
    const wrapped = (
      _event: unknown,
      state: { total: number; inflight: number; sinceRefresh: number; dayTotal: number },
    ) => listener(state);
    ipcRenderer.on('tracker:activity', wrapped);
    return () => ipcRenderer.removeListener('tracker:activity', wrapped);
  },
  onTrackerGate: (listener) => {
    const wrapped = (_event: unknown, state: { paused: boolean }) => listener(state);
    ipcRenderer.on('tracker:gate', wrapped);
    return () => ipcRenderer.removeListener('tracker:gate', wrapped);
  },
  pauseTracker: () => ipcRenderer.invoke('tracker:pause'),
  resumeTracker: () => ipcRenderer.invoke('tracker:resume'),
  abortTracker: () => ipcRenderer.invoke('tracker:abort'),
  listTrackerRuns: () => ipcRenderer.invoke('tracker:runs'),
  cancelTrackerRun: (id) => ipcRenderer.invoke('tracker:cancelRun', id),
  onTrackerRuns: (listener) => {
    const wrapped = (
      _event: unknown,
      runs: Array<{ id: number; title: string; done: number; total: number; requests: number }>,
    ) => listener(runs);
    ipcRenderer.on('tracker:runs', wrapped);
    return () => ipcRenderer.removeListener('tracker:runs', wrapped);
  },
  clearWorkData: () => ipcRenderer.invoke('data:clearWork'),
  onWorkCleared: (listener) => {
    const wrapped = () => listener();
    ipcRenderer.on('data:cleared', wrapped);
    return () => ipcRenderer.removeListener('data:cleared', wrapped);
  },
  listIssueChanges: () => ipcRenderer.invoke('changes:list'),
  dismissIssueChanges: (boardLocalId, issueKeys) =>
    ipcRenderer.invoke('changes:dismiss', boardLocalId, issueKeys),
  getSummaryNotes: (boardLocalId, participantId) =>
    ipcRenderer.invoke('summary:notes', boardLocalId, participantId),
  setSummaryReportNote: (boardLocalId, participantId, body) =>
    ipcRenderer.invoke('summary:setReportNote', boardLocalId, participantId, body),
  setSummaryIssueNote: (boardLocalId, participantId, issueKey, body) =>
    ipcRenderer.invoke('summary:setIssueNote', boardLocalId, participantId, issueKey, body),
  listSummaryCache: (boardLocalId) => ipcRenderer.invoke('summary:cached', boardLocalId),
  openSummary: (request) => ipcRenderer.invoke('summary:open', request),
  buildSummary: (request) => ipcRenderer.invoke('summary:build', request),
  refreshSummaryIssue: (request, issueKey, boardLocalId) =>
    ipcRenderer.invoke('summary:refreshIssue', request, issueKey, boardLocalId),
  loadSummaryHours: (request, issueKey, boardLocalId) =>
    ipcRenderer.invoke('summary:loadHours', request, issueKey, boardLocalId),
  onSummaryProgress: (listener) => {
    const wrapped = (
      _event: unknown,
      progress: { row: SummaryRow | null; index: number; total: number; requests: number; epoch?: number },
    ) => listener(progress);
    ipcRenderer.on('summary:progress', wrapped);
    return () => ipcRenderer.removeListener('summary:progress', wrapped);
  },
  getConsole: () => ipcRenderer.invoke('console:history'),
  onConsoleApi: (listener) => {
    const wrapped = (
      _event: unknown,
      line: { at: string; method: string; path: string; status: number; ms: number; detail: string },
    ) => listener(line);
    ipcRenderer.on('console:api', wrapped);
    return () => ipcRenderer.removeListener('console:api', wrapped);
  },
  onConsoleLog: (listener) => {
    const wrapped = (_event: unknown, line: { at: string; level: string; message: string }) => listener(line);
    ipcRenderer.on('console:log', wrapped);
    return () => ipcRenderer.removeListener('console:log', wrapped);
  },
  exportSummary: (format, report) => ipcRenderer.invoke('summary:export', format, report),
};

contextBridge.exposeInMainWorld('api', api);
