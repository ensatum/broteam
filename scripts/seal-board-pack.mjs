import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { looksLikePackKey, sealBoardPack } from '../shared/boardPack.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.versions.electron) {
  const electron = path.join(root, 'node_modules', '.bin', 'electron');
  const result = spawnSync(electron, [fileURLToPath(import.meta.url)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  process.exit(result.status ?? 1);
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

function userDataCandidates() {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    const base = path.join(home, 'Library', 'Application Support');
    return ['bro-team', 'BroTeam', 'BroTracker', 'tracker-standup'].map((name) => path.join(base, name));
  }
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return ['bro-team', 'BroTeam', 'BroTracker', 'tracker-standup'].map((name) => path.join(base, name));
  }
  const base = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return ['bro-team', 'BroTeam', 'BroTracker', 'tracker-standup'].map((name) => path.join(base, name));
}

function openDb() {
  for (const dir of userDataCandidates()) {
    const file = path.join(dir, 'data', 'standup.sqlite');
    if (fs.existsSync(file)) return new Database(file, { readonly: true, fileMustExist: true });
  }
  throw new Error('Не найдена база BroTeam с досками.');
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function readPack(db) {
  const boards = db
    .prepare(
      `SELECT id, tracker_board_id as trackerBoardId, name, alias, color, queue_key as queueKey,
              issue_type_filter as issueTypeFilter, enabled, sort_order as sortOrder,
              palette_id as paletteId, layout_id as layoutId, template_id as templateId
       FROM agile_boards ORDER BY sort_order ASC, id ASC`,
    )
    .all()
    .map((row) => ({
      ...row,
      alias: row.alias || '',
      color: row.color || '',
      issueTypeFilter: row.issueTypeFilter || '',
      enabled: Boolean(row.enabled),
      paletteId: row.paletteId || '',
      layoutId: row.layoutId || '',
      templateId: row.templateId || '',
    }));
  if (!boards.length) throw new Error('В базе нет подключённых досок.');
  const columns = db
    .prepare(
      `SELECT id, column_id as columnId, column_name as columnName, status_key as statusKey,
              status_display as statusDisplay, source_statuses as sourceStatuses, group_id as groupId,
              alias, color, enabled, sort_order as sortOrder, board_local_id as boardLocalId,
              duty, owner_role as ownerRole
       FROM board_columns ORDER BY sort_order ASC, id ASC`,
    )
    .all()
    .map((row) => ({
      ...row,
      sourceStatuses: parseJson(row.sourceStatuses, []),
      groupId: row.groupId == null ? null : Number(row.groupId),
      enabled: Boolean(row.enabled),
      duty: row.duty || '',
      ownerRole: row.ownerRole || '',
    }));
  const groups = db
    .prepare(
      `SELECT id, board_local_id as boardLocalId, name, color, sort_order as sortOrder, collapsed
       FROM column_groups ORDER BY sort_order ASC, id ASC`,
    )
    .all()
    .map((row) => ({ ...row, collapsed: Boolean(row.collapsed) }));
  const rawLibrary = db.prepare(`SELECT value FROM settings WHERE key = 'boardLibrary'`).get();
  const library = parseJson(rawLibrary?.value, { names: {}, hidden: [], structures: [], palettes: [], templates: [] });
  return { boards, columns, groups, library };
}

const secret = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!looksLikePackKey(secret)) {
  console.error('Ключ пакета досок: 32 символа A-Za-z0-9_-');
  process.exit(1);
}

const db = openDb();
try {
  const payload = readPack(db);
  const out = path.join(root, 'build', 'board-pack.bin');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, sealBoardPack(payload, secret));
  console.log(`Пакет досок запечатан: ${payload.boards.length}`);
} finally {
  db.close();
}
