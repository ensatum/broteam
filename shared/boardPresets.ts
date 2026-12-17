import { columnSections } from './columnGroups';
import type { BoardColumnConfig, ColumnDuty, ColumnGroup, ColumnOwnerRole } from './types';

type Slot = {
  names: string[];
  alias: string;
  duty: ColumnDuty;
  ownerRole: ColumnOwnerRole;
};

type TemplateSection =
  | { kind: 'column'; slot: Slot }
  | { kind: 'group'; name: string; collapsed: boolean; slots: Slot[] };

export type BoardTemplate = {
  id: string;
  name: string;
  sections: TemplateSection[];
};

export type BoardPalette = {
  id: string;
  name: string;
  steps: Array<{ group: string; columns: string[] }>;
};

function slot(
  names: string[],
  alias: string,
  duty: ColumnDuty = '',
  ownerRole: ColumnOwnerRole = '',
): Slot {
  return { names, alias, duty, ownerRole };
}

function group(name: string, collapsed: boolean, slots: Slot[]): TemplateSection {
  return { kind: 'group', name, collapsed, slots };
}

function lone(item: Slot): TemplateSection {
  return { kind: 'column', slot: item };
}

function step(groupColor: string, columns: string[]): BoardPalette['steps'][number] {
  return { group: groupColor, columns };
}

export const BOARD_TEMPLATES: BoardTemplate[] = [
  {
    id: 'ai',
    name: 'Поток AI',
    sections: [
      group('Start', true, [slot(['Новая'], 'New'), slot(['Будем делать'], 'Open', 'development')]),
      group('Hold', true, [
        slot(['Требуется информация'], 'Info'),
        slot(['ТЗ на согласовании'], 'TZ'),
        slot(['Макеты на согласовании'], 'Design'),
      ]),
      group('AI', true, [
        slot(['В работе'], 'AI-Active', 'ai'),
        slot(['Проверка безопасности'], 'AI-Security', 'ai'),
        slot(['ИИ-тестирование'], 'AI-Test', 'ai'),
        slot(['ИИ-ревью'], 'AI-Review', 'ai'),
      ]),
      group('DEV', true, [
        slot(['Готово к тестированию на стенде'], 'Можно тестить DEV', 'testing'),
        slot(['Тестируется на стенде'], 'Тесты DEV', 'testing', 'qa'),
      ]),
      group('Review', true, [
        slot(['Готово к ревью'], 'Review-Wait'),
        slot(['Ревью'], 'Review', 'review'),
        slot(['Готово к вливанию'], 'Release', 'development', 'developer'),
      ]),
      group('PROD', true, [
        slot(['Можно тестировать'], 'QA-Wait', 'testing'),
        slot(['Тестируется'], 'Test', 'testing', 'qa'),
      ]),
      group('Finish', true, [slot(['Закрыт'], 'Closed', 'final'), slot(['Отменено'], 'Cancel', 'final')]),
    ],
  },
  {
    id: 'scrum',
    name: 'Scrum',
    sections: [
      group('Start', false, [
        slot(['Новый'], 'Новый'),
        slot(['Готово к работе'], 'Готово к работе', 'development'),
      ]),
      lone(slot(['Требуется информация'], 'Требуется инфо')),
      lone(slot(['В работе'], 'В работе', 'development', 'developer')),
      group('DEV', true, [
        slot(['Можно тестировать DEV'], 'Можно тестить DEV', 'testing'),
        slot(['Тестируется DEV'], 'Тесты DEV', 'testing', 'qa'),
      ]),
      group('Review', false, [
        slot(['Готово к ревью'], 'Готово к ревью', 'review'),
        slot(['Ревью'], 'Ревью', 'review'),
        slot(['Готово к релизу'], 'Готово к релизу', 'development'),
      ]),
      group('PROD', false, [
        slot(['Можно тестировать PROD'], 'Можно тестить PROD', 'testing'),
        slot(['Тестируется PROD'], 'Тесты PROD', 'testing', 'qa'),
      ]),
      group('Finish', false, [
        slot(['Приемка'], 'Приёмка', 'final'),
        slot(['Закрыт'], 'Закрыт', 'final'),
        slot(['Отменено'], 'Отменено', 'final'),
      ]),
    ],
  },
  {
    id: 'legacy',
    name: 'Legacy',
    sections: [
      lone(slot(['Открыт'], 'Start', 'development')),
      group('Hold', true, [slot(['Требуется информация'], 'Info'), slot(['На доработку'], 'TODO')]),
      group('Develop', false, [
        slot(['В работе, Разработка'], 'Work', 'development', 'developer'),
        slot(['Ревью'], 'Review', 'review'),
        slot(['Готово к релизу'], 'Release'),
      ]),
      group('QA', true, [
        slot(['Тестирование на DEV'], 'QA-Dev', 'testing'),
        slot(['В тестирование'], 'QA-Prod', 'testing'),
        slot(['Тестируется'], 'Test', 'testing', 'qa'),
      ]),
      group('Finish', true, [slot(['Приемка'], 'Accept', 'final'), slot(['Закрыт'], 'Closed', 'final')]),
    ],
  },
];

export const BOARD_PALETTES: BoardPalette[] = [
  {
    id: 'ai',
    name: 'Поток AI',
    steps: [
      step('#ccb233', ['#e6e6c7', '#e0cb71']),
      step('#ff9257', ['#ff9257', '#dc2626', '#e76e6e']),
      step('#1dbf2a', ['#8fe595']),
      step('#0ac5d6', ['#0ac5d6', '#a2e6ec']),
      step('#2e3fff', ['#2e3fff', '#abb1fc', '#ba1c41']),
      step('#bc23e7', ['#9e53f3', '#d699fa']),
      step('#d4d4d4', ['#d4d4d4', '#ebcbcb']),
    ],
  },
  {
    id: 'scrum',
    name: 'Scrum',
    steps: [
      step('#ccb233', ['#e6e6c7', '#e0cb71']),
      step('#ff9257', ['#ff9257']),
      step('#1dbf2a', ['#1dbf2a']),
      step('#0ac5d6', ['#0ac5d6', '#a2e6ec']),
      step('#2e3fff', ['#2e3fff', '#abb1fc', '#ba1c41']),
      step('#bc23e7', ['#b223e7', '#d699fa']),
      step('#d4d4d4', ['#daecd4', '#d4d4d4', '#ebcbcb']),
    ],
  },
  {
    id: 'legacy',
    name: 'Legacy',
    steps: [
      step('#e0cb71', ['#e0cb71']),
      step('#ff9257', ['#ff9257', '#dc2626']),
      step('#2e7bff', ['#1dbf2a', '#2e3fff', '#ba1c41']),
      step('#bc23e7', ['#0ac5d6', '#b223e7', '#d699fa']),
      step('#d4d4d4', ['#daecd4', '#d4d4d4']),
    ],
  },
  {
    id: 'light',
    name: 'Светлая',
    steps: [
      step('#c6ae86', ['#f4ecdf', '#e7d7b8', '#d4c09a']),
      step('#c9927a', ['#f6e6dc', '#f0d4c4', '#ddb49f']),
      step('#7d9a82', ['#e5efe6', '#d3e2d4', '#b7cdb8']),
      step('#6a9b96', ['#e3f0ee', '#d0e4e1', '#b4d0cc']),
      step('#6d82a8', ['#e4ebf4', '#d4deec', '#b7c6de']),
      step('#7c739e', ['#ebe8f2', '#ddd8ea', '#c4bdd4']),
      step('#9a9a9a', ['#f2f2f2', '#e6e6e6', '#d0d0d0']),
    ],
  },
  {
    id: 'ink',
    name: 'Чернила',
    steps: [
      step('#b7c0ce', ['#f4f6f8', '#e7ebf0', '#d5dbe3']),
      step('#a3aebd', ['#eef1f5', '#e0e5ec', '#c9d1db']),
      step('#8f9aab', ['#e8edf2', '#d8dfe8', '#c0c9d4']),
      step('#7b8799', ['#e2e7ee', '#d0d7e1', '#b6c0cc']),
      step('#6a7688', ['#dce2e9', '#c8d0db', '#aeb8c6']),
      step('#5c6778', ['#d5dbe3', '#c0c8d3', '#a4aebc']),
      step('#9a9a9a', ['#f2f2f2', '#e6e6e6', '#d0d0d0']),
    ],
  },
  {
    id: 'forest',
    name: 'Лес',
    steps: [
      step('#8aa384', ['#eef3ec', '#dce6da', '#c5d4c2']),
      step('#8aa384', ['#eef3ec', '#dce6da', '#c5d4c2']),
      step('#5f8f7a', ['#e5f0eb', '#d3e4dc', '#b7d0c4']),
      step('#5f8f7a', ['#e5f0eb', '#d3e4dc', '#b7d0c4']),
      step('#a08b6e', ['#f3eee6', '#e7e0d4', '#d4c8b4']),
      step('#a08b6e', ['#f3eee6', '#e7e0d4', '#d4c8b4']),
      step('#9b9b96', ['#f3f3f1', '#e8e8e6', '#d2d2ce']),
    ],
  },
];

function norm(value: string): string {
  return value.trim().toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ');
}

function sample(index: number, count: number, size: number): number {
  if (size <= 1) return 0;
  if (count <= 1) return Math.floor((size - 1) / 2);
  return Math.round((index * (size - 1)) / (count - 1));
}

function takeMatch(columns: BoardColumnConfig[], used: Set<string>, item: Slot): BoardColumnConfig | null {
  const names = new Set(item.names.map(norm));
  const found = columns.find((column) => {
    if (used.has(column.statusKey)) return false;
    return [column.statusDisplay, column.columnName].some((label) => names.has(norm(label)));
  });
  if (!found) return null;
  used.add(found.statusKey);
  return found;
}

function paintSlot(column: BoardColumnConfig, item: Slot, groupId: number | null): BoardColumnConfig {
  return { ...column, alias: item.alias, duty: item.duty, ownerRole: item.ownerRole, groupId };
}

export function applyBoardTemplate(
  boardColumns: BoardColumnConfig[],
  boardId: number,
  template: BoardTemplate,
  allocateGroupId: () => number,
): { columns: BoardColumnConfig[]; groups: ColumnGroup[] } {
  const used = new Set<string>();
  const nextColumns: BoardColumnConfig[] = [];
  const groups: ColumnGroup[] = [];
  for (const section of template.sections) {
    if (section.kind === 'column') {
      const column = takeMatch(boardColumns, used, section.slot);
      if (column) nextColumns.push(paintSlot(column, section.slot, null));
      continue;
    }
    const matched: Array<{ column: BoardColumnConfig; item: Slot }> = [];
    for (const item of section.slots) {
      const column = takeMatch(boardColumns, used, item);
      if (column) matched.push({ column, item });
    }
    if (!matched.length) continue;
    const id = allocateGroupId();
    groups.push({
      id,
      boardLocalId: boardId,
      name: section.name,
      color: '#64748b',
      sortOrder: groups.length,
      collapsed: section.collapsed,
    });
    for (const { column, item } of matched) nextColumns.push(paintSlot(column, item, id));
  }
  for (const column of boardColumns) {
    if (!used.has(column.statusKey)) nextColumns.push({ ...column, groupId: null });
  }
  return {
    columns: nextColumns.map((column, index) => ({ ...column, sortOrder: index })),
    groups,
  };
}

export function applyBoardPalette(
  boardColumns: BoardColumnConfig[],
  boardGroups: ColumnGroup[],
  palette: BoardPalette,
): { columns: BoardColumnConfig[]; groups: ColumnGroup[] } {
  const sections = columnSections(boardColumns, boardGroups);
  if (!sections.length || !palette.steps.length) return { columns: boardColumns, groups: boardGroups };
  const columnColor = new Map<string, string>();
  const groupColor = new Map<number, string>();
  sections.forEach((section, index) => {
    const tone = palette.steps[sample(index, sections.length, palette.steps.length)];
    const shades = tone.columns.length ? tone.columns : [tone.group];
    if (section.kind === 'column') {
      columnColor.set(section.column.statusKey, shades[sample(0, 1, shades.length)]);
      return;
    }
    groupColor.set(section.group.id, tone.group);
    section.columns.forEach((column, columnIndex) => {
      columnColor.set(column.statusKey, shades[sample(columnIndex, section.columns.length, shades.length)]);
    });
  });
  return {
    columns: boardColumns.map((column) => {
      const color = columnColor.get(column.statusKey);
      return color ? { ...column, color } : column;
    }),
    groups: boardGroups.map((group) => {
      const color = groupColor.get(group.id);
      return color ? { ...group, color } : group;
    }),
  };
}
