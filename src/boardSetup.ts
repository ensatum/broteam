import { applyPalette, applyStatusGroups } from '@shared/boardPresets';
import { commitNaming, paletteById, type BoardLibrary } from '@shared/boardLibrary';
import type { BoardColumnConfig, ColumnGroup, SavedBoard } from '@shared/types';

const AGREE = new Set(['согласен', 'agree', 'agreed', 'i agree']);

export function isAgreeText(value: string): boolean {
  return AGREE.has(value.trim().toLowerCase().replace(/\s+/g, ' '));
}

export function boardTitle(board: SavedBoard): string {
  return (board.alias || '').trim() || board.name;
}

export function looksLikePackKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(value);
}

export function boardsHaveTemplate(boards: SavedBoard[]): boolean {
  return boards.some((board) => Boolean((board.templateId || '').trim()));
}

export async function applyStatusTemplate(
  boards: SavedBoard[],
  columns: BoardColumnConfig[],
  library: BoardLibrary,
): Promise<{ boards: SavedBoard[]; columns: BoardColumnConfig[]; groups: ColumnGroup[] }> {
  const types = await window.api.listStatusTypes();
  const palette = paletteById(library, 'statuses');
  let nextColumns = columns;
  let nextGroups = await window.api.listColumnGroups();
  const nextBoards = boards.map((board) => ({ ...board }));
  let tempId = -1;
  for (const board of nextBoards) {
    const mine = nextColumns.filter((column) => column.boardLocalId === board.id);
    if (!mine.length) continue;
    const laid = applyStatusGroups(mine, board.id, types, () => {
      const id = tempId;
      tempId -= 1;
      return id;
    });
    const painted = palette ? applyPalette(laid.columns, laid.groups, palette, types) : laid;
    nextColumns = [
      ...nextColumns.filter((column) => column.boardLocalId !== board.id),
      ...painted.columns.map((column) => ({ ...column, groupId: null })),
    ];
    await window.api.replaceColumns(nextColumns);
    const grouped = await window.api.saveColumnGroups(
      board.id,
      painted.groups.map((group, index) => ({
        name: group.name,
        color: group.color,
        sortOrder: index,
        collapsed: group.collapsed,
        statusKeys: painted.columns.filter((column) => column.groupId === group.id).map((column) => column.statusKey),
      })),
      painted.columns.map((column) => column.statusKey),
    );
    nextColumns = grouped.columns;
    nextGroups = grouped.groups;
    board.layoutId = 'statuses';
    board.paletteId = 'statuses';
    board.templateId = 'status';
  }
  const savedBoards = await window.api.replaceSavedBoards(nextBoards);
  await window.api.finishBoardSetup();
  return { boards: savedBoards, columns: nextColumns, groups: nextGroups };
}

export async function keepBoardTemplates(
  boards: SavedBoard[],
  columns: BoardColumnConfig[],
  groups: ColumnGroup[],
  library: BoardLibrary,
): Promise<{ boards: SavedBoard[]; library: BoardLibrary }> {
  const configured = columns.length > 0;
  if (!configured) {
    await window.api.finishBoardSetup();
    return { boards, library };
  }
  const committed = commitNaming(
    library,
    boards.map((board) => ({
      mode: 'create' as const,
      name: boardTitle(board),
      templateId: '',
      layoutId: '',
      paletteId: '',
      columns: columns.filter((column) => column.boardLocalId === board.id),
      groups: groups.filter((group) => group.boardLocalId === board.id),
    })),
  );
  const stored = await window.api.saveBoardLibrary(committed.library);
  const nextBoards = boards.map((board, index) => {
    const assigned = committed.assigned[index];
    return assigned
      ? { ...board, templateId: assigned.templateId, layoutId: assigned.layoutId, paletteId: assigned.paletteId }
      : board;
  });
  const saved = await window.api.replaceSavedBoards(nextBoards);
  await window.api.finishBoardSetup();
  return { boards: saved, library: stored };
}
