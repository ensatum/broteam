import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { looksLikePackKey, openBoardPack } from '../shared/boardPack.mjs';
import { parseBoardLibrary, type BoardLibrary } from '../shared/boardLibrary';
import { normalizeColumnDuty, normalizeColumnOwnerRole } from '../shared/columnMeta';
import type { BoardColumnConfig, ColumnGroup, SavedBoard } from '../shared/types';
import {
  getActiveBoardLocalId,
  importColumnGroups,
  listColumnGroups,
  listColumns,
  listSavedBoards,
  readBoardLibrary,
  replaceColumns,
  replaceSavedBoards,
  setActiveBoardLocalId,
  writeBoardLibrary,
  writeBoardSetupDone,
} from './db';

export type BoardPack = {
  boards: SavedBoard[];
  columns: BoardColumnConfig[];
  groups: ColumnGroup[];
  library: BoardLibrary;
};

function packPath(): string | null {
  const candidates = [
    path.join(process.resourcesPath || '', 'board-pack.bin'),
    path.join(app.getAppPath(), 'build', 'board-pack.bin'),
  ];
  return candidates.find((file) => file && fs.existsSync(file)) || null;
}

export function boardPackPresent(): boolean {
  return packPath() != null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asBoard(value: unknown): SavedBoard | null {
  const row = asRecord(value);
  if (!row) return null;
  const trackerBoardId = Number(row.trackerBoardId);
  const name = asText(row.name);
  if (!Number.isFinite(trackerBoardId) || trackerBoardId <= 0 || !name) return null;
  return {
    id: Number(row.id) || 0,
    trackerBoardId,
    name,
    alias: asText(row.alias),
    color: asText(row.color),
    queueKey: asText(row.queueKey),
    issueTypeFilter: asText(row.issueTypeFilter),
    enabled: row.enabled !== false,
    sortOrder: Number(row.sortOrder) || 0,
    paletteId: asText(row.paletteId),
    layoutId: asText(row.layoutId),
    templateId: asText(row.templateId),
  };
}

function asColumn(value: unknown): BoardColumnConfig | null {
  const row = asRecord(value);
  if (!row) return null;
  const statusKey = asText(row.statusKey);
  const boardLocalId = Number(row.boardLocalId);
  if (!statusKey || !Number.isFinite(boardLocalId)) return null;
  const sourceStatuses = Array.isArray(row.sourceStatuses)
    ? row.sourceStatuses.flatMap((item) => {
        const status = asRecord(item);
        const key = asText(status?.key);
        return key ? [{ key, display: asText(status?.display) || key }] : [];
      })
    : [];
  return {
    id: Number(row.id) || 0,
    columnId: asText(row.columnId) || statusKey,
    columnName: asText(row.columnName) || statusKey,
    statusKey,
    statusDisplay: asText(row.statusDisplay) || statusKey,
    sourceStatuses,
    groupId: row.groupId == null ? null : Number(row.groupId),
    alias: asText(row.alias),
    color: asText(row.color),
    enabled: row.enabled !== false,
    sortOrder: Number(row.sortOrder) || 0,
    boardLocalId,
    duty: normalizeColumnDuty(asText(row.duty)),
    ownerRole: normalizeColumnOwnerRole(asText(row.ownerRole)),
  };
}

function asGroup(value: unknown): ColumnGroup | null {
  const row = asRecord(value);
  if (!row) return null;
  const id = Number(row.id);
  const boardLocalId = Number(row.boardLocalId);
  if (!Number.isFinite(id) || !Number.isFinite(boardLocalId)) return null;
  return {
    id,
    boardLocalId,
    name: asText(row.name) || 'Группа',
    color: asText(row.color) || '#64748b',
    sortOrder: Number(row.sortOrder) || 0,
    collapsed: Boolean(row.collapsed),
  };
}

export function peekBoardPack(secret: string): { boards: Array<{ name: string; alias: string }> } | null {
  const pack = readPack(secret);
  if (!pack) return null;
  return {
    boards: pack.boards.map((board) => ({ name: board.name, alias: board.alias || '' })),
  };
}

function readPack(secret: string): BoardPack | null {
  if (!looksLikePackKey(secret)) return null;
  const file = packPath();
  if (!file) return null;
  try {
    const opened = openBoardPack(fs.readFileSync(file), secret);
    if (!opened) return null;
    const boards = opened.boards.flatMap((item) => {
      const board = asBoard(item);
      return board ? [board] : [];
    });
    if (!boards.length) return null;
    return {
      boards,
      columns: (Array.isArray(opened.columns) ? opened.columns : []).flatMap((item) => {
        const column = asColumn(item);
        return column ? [column] : [];
      }),
      groups: (Array.isArray(opened.groups) ? opened.groups : []).flatMap((item) => {
        const group = asGroup(item);
        return group ? [group] : [];
      }),
      library: parseBoardLibrary(opened.library),
    };
  } catch {
    return null;
  }
}

function mergeLibrary(current: BoardLibrary, incoming: BoardLibrary): BoardLibrary {
  const next = parseBoardLibrary(current);
  for (const item of incoming.structures) {
    const index = next.structures.findIndex((row) => row.id === item.id);
    if (index >= 0) next.structures[index] = item;
    else next.structures.push(item);
  }
  for (const item of incoming.palettes) {
    const index = next.palettes.findIndex((row) => row.id === item.id);
    if (index >= 0) next.palettes[index] = item;
    else next.palettes.push(item);
  }
  for (const item of incoming.templates) {
    const index = next.templates.findIndex((row) => row.id === item.id);
    if (index >= 0) next.templates[index] = item;
    else next.templates.push(item);
  }
  next.names = { ...next.names, ...incoming.names };
  next.hidden = [...new Set([...next.hidden, ...incoming.hidden])];
  return parseBoardLibrary(next);
}

export function applyBoardPack(secret: string): boolean {
  const pack = readPack(secret);
  if (!pack) return false;
  const current = listSavedBoards();
  const byTracker = new Map(current.map((board) => [board.trackerBoardId, board]));
  const merged: Array<Omit<SavedBoard, 'id'> & { id?: number }> = current.map((board) => ({ ...board }));
  for (const board of pack.boards) {
    const existing = byTracker.get(board.trackerBoardId);
    const row = {
      trackerBoardId: board.trackerBoardId,
      name: board.name,
      alias: board.alias || '',
      color: board.color || '',
      queueKey: board.queueKey || '',
      issueTypeFilter: board.issueTypeFilter || '',
      enabled: board.enabled !== false,
      sortOrder: board.sortOrder ?? merged.length,
      paletteId: board.paletteId || '',
      layoutId: board.layoutId || '',
      templateId: board.templateId || '',
    };
    if (existing) {
      const index = merged.findIndex((item) => item.id === existing.id);
      merged[index] = { ...row, id: existing.id, sortOrder: existing.sortOrder };
    } else {
      merged.push(row);
    }
  }
  const saved = replaceSavedBoards(merged);
  const localByTracker = new Map(saved.map((board) => [board.trackerBoardId, board.id]));
  const affected = new Set(
    pack.boards.flatMap((board) => {
      const id = localByTracker.get(board.trackerBoardId);
      return id == null ? [] : [id];
    }),
  );
  const packBoardToLocal = new Map(
    pack.boards.flatMap((board) => {
      const id = localByTracker.get(board.trackerBoardId);
      return id == null ? [] : [[board.id, id] as const];
    }),
  );
  let nextGroupId = Math.max(0, ...listColumnGroups().map((group) => group.id), ...pack.groups.map((group) => group.id)) + 1;
  const groupMap = new Map<number, number>();
  const nextGroups = listColumnGroups().filter((group) => !affected.has(group.boardLocalId));
  for (const group of pack.groups) {
    const boardLocalId = packBoardToLocal.get(group.boardLocalId);
    if (boardLocalId == null) continue;
    const id = nextGroupId;
    nextGroupId += 1;
    groupMap.set(group.id, id);
    nextGroups.push({ ...group, id, boardLocalId });
  }
  const nextColumns = listColumns().filter((column) => !affected.has(column.boardLocalId));
  for (const column of pack.columns) {
    const boardLocalId = packBoardToLocal.get(column.boardLocalId);
    if (boardLocalId == null) continue;
    nextColumns.push({
      ...column,
      boardLocalId,
      groupId: column.groupId == null ? null : groupMap.get(column.groupId) ?? null,
    });
  }
  replaceColumns(nextColumns);
  importColumnGroups(nextGroups);
  writeBoardLibrary(mergeLibrary(readBoardLibrary(), pack.library));
  const active = getActiveBoardLocalId();
  if (active == null && saved[0]) setActiveBoardLocalId(saved[0].id);
  writeBoardSetupDone();
  return true;
}
