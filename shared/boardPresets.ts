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
    name: 'AI',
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
    name: 'SCRUM',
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
    id: 'paints',
    name: 'Краски',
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
      step('#c4b48a', ['#e0d6c4', '#d0c4ae', '#c4b48a']),
      step('#c49580', ['#e0d0c4', '#d0b4a4', '#c49580']),
      step('#126832', ['#157a36', '#126832', '#0e582a']),
      step('#0b645e', ['#0d746e', '#0b645e', '#09544e']),
      step('#274fba', ['#2f5cd0', '#274fba', '#2144a0']),
      step('#6a3aa6', ['#7a45b8', '#6a3aa6', '#5c328f']),
      step('#8aa0b4', ['#c5d2de', '#b3c4d4', '#9aafc2']),
    ],
  },
  {
    id: 'ink',
    name: 'Чернила',
    steps: [
      step('#b8bec8', ['#d8dce2', '#c8ced6', '#b8bec8']),
      step('#b4aaa2', ['#d6cec8', '#c4bab4', '#b4aaa2']),
      step('#145634', ['#1a6840', '#145634', '#10482c']),
      step('#0a4e60', ['#0e5c70', '#0a4e60', '#084252']),
      step('#1e3274', ['#2a4494', '#1e3274', '#18285e']),
      step('#5a3058', ['#6e3c6c', '#5a3058', '#4a2848']),
      step('#7f97ad', ['#d5e0ea', '#b7c8d6', '#8fa6ba']),
    ],
  },
  {
    id: 'forest',
    name: 'Лес',
    steps: [
      step('#b7c4b0', ['#dce4d6', '#c8d4c0', '#b7c4b0']),
      step('#c4b48a', ['#e6dcc4', '#d4c6a4', '#c4b48a']),
      step('#146230', ['#1a7438', '#146230', '#105228']),
      step('#0c544a', ['#127466', '#0c544a', '#0a463e']),
      step('#74421e', ['#8a4e24', '#74421e', '#623818']),
      step('#682c4a', ['#7a3458', '#682c4a', '#56243e']),
      step('#8aa0b0', ['#d0dbe4', '#b7c6d2', '#96adbc']),
    ],
  },
  {
    id: 'statuses',
    name: 'Статусы',
    steps: [
      step('#b0b6bc', ['#d5d8dc', '#b0b6bc', '#9aa1a8']),
      step('#2a62d0', ['#3470dc', '#2a62d0', '#2154b4']),
      step('#d06a00', ['#e07810', '#d06a00', '#b45c00']),
      step('#2f8f42', ['#389e4c', '#2f8f42', '#267838']),
      step('#9a3d48', ['#b1505b', '#9a3d48', '#7d303a']),
    ],
  },
];

export const DEFAULT_PALETTE_ID = 'paints';

const STATUS_ORDER = ['new', 'inProgress', 'paused', 'done', 'cancelled'] as const;

const STATUS_INDEX: Record<(typeof STATUS_ORDER)[number], number> = {
  new: 0,
  inProgress: 1,
  paused: 2,
  done: 3,
  cancelled: 4,
};

const STATUS_GROUP: Record<(typeof STATUS_ORDER)[number], { name: string; collapsed: boolean }> = {
  new: { name: 'Начальный', collapsed: true },
  inProgress: { name: 'В процессе', collapsed: false },
  paused: { name: 'На паузе', collapsed: false },
  done: { name: 'Завершен', collapsed: true },
  cancelled: { name: 'Отменен', collapsed: true },
};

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

export function paletteSwatches(palette: BoardPalette): string[] {
  const size = palette.steps.length;
  const count = Math.min(5, size);
  const colors: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const tone = palette.steps[sample(index, count, size)];
    const shades = tone.columns.length ? tone.columns : [tone.group];
    colors.push(shades[Math.floor((shades.length - 1) / 2)] || tone.group);
  }
  return colors;
}

export function applyFlatOrder(boardColumns: BoardColumnConfig[]): {
  columns: BoardColumnConfig[];
  groups: ColumnGroup[];
} {
  const columns = [...boardColumns]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((column, index) => ({ ...column, groupId: null, sortOrder: index }));
  return { columns, groups: [] };
}

export function applyStatusGroups(
  boardColumns: BoardColumnConfig[],
  boardId: number,
  statusTypes: Record<string, string>,
  allocateGroupId: () => number,
): { columns: BoardColumnConfig[]; groups: ColumnGroup[] } {
  const buckets = new Map<string, BoardColumnConfig[]>();
  const loose: BoardColumnConfig[] = [];
  const ordered = [...boardColumns].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  for (const column of ordered) {
    const type = statusTypeOf(column, statusTypes);
    if (!type) {
      loose.push(column);
      continue;
    }
    const list = buckets.get(type) || [];
    list.push(column);
    buckets.set(type, list);
  }
  const groups: ColumnGroup[] = [];
  const next: BoardColumnConfig[] = [];
  for (const type of STATUS_ORDER) {
    const members = buckets.get(type);
    if (!members?.length) continue;
    const meta = STATUS_GROUP[type];
    const id = allocateGroupId();
    groups.push({
      id,
      boardLocalId: boardId,
      name: meta.name,
      color: '#64748b',
      sortOrder: groups.length,
      collapsed: meta.collapsed,
    });
    for (const column of members) next.push({ ...column, groupId: id });
  }
  for (const column of loose) next.push({ ...column, groupId: null });
  return {
    columns: next.map((column, index) => ({ ...column, sortOrder: index })),
    groups,
  };
}

function statusTypeOf(column: BoardColumnConfig, statusTypes: Record<string, string>): (typeof STATUS_ORDER)[number] | null {
  const counts = new Map<string, number>();
  for (const status of column.sourceStatuses) {
    const type = statusTypes[status.key];
    if (!type || !STATUS_ORDER.includes(type as (typeof STATUS_ORDER)[number])) continue;
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  let best: (typeof STATUS_ORDER)[number] | null = null;
  let bestCount = 0;
  for (const type of STATUS_ORDER) {
    const count = counts.get(type) || 0;
    if (count > bestCount) {
      best = type;
      bestCount = count;
    }
  }
  return best;
}

export function applyPalette(
  boardColumns: BoardColumnConfig[],
  boardGroups: ColumnGroup[],
  palette: BoardPalette,
  statusTypes?: Record<string, string>,
): { columns: BoardColumnConfig[]; groups: ColumnGroup[] } {
  if (palette.id !== 'statuses' || !statusTypes) return applyBoardPalette(boardColumns, boardGroups, palette);
  const members = new Map<number | null, BoardColumnConfig[]>();
  for (const column of boardColumns) {
    const list = members.get(column.groupId) || [];
    list.push(column);
    members.set(column.groupId, list);
  }
  const columnColor = new Map<string, string>();
  const groupColor = new Map<number, string>();
  for (const [groupId, columns] of members) {
    const typed = columns.map((column) => ({ column, type: statusTypeOf(column, statusTypes) }));
    const totals = new Map<string, number>();
    for (const item of typed) {
      if (!item.type) continue;
      totals.set(item.type, (totals.get(item.type) || 0) + 1);
    }
    const seen = new Map<string, number>();
    let majority: (typeof STATUS_ORDER)[number] | null = null;
    let majorityCount = 0;
    for (const type of STATUS_ORDER) {
      const count = totals.get(type) || 0;
      if (count > majorityCount) {
        majority = type;
        majorityCount = count;
      }
    }
    for (const item of typed) {
      if (!item.type) continue;
      const index = seen.get(item.type) || 0;
      seen.set(item.type, index + 1);
      columnColor.set(item.column.statusKey, statusShade(palette, item.type, index, totals.get(item.type) || 1));
    }
    if (groupId != null && majority) {
      const tone = palette.steps[STATUS_INDEX[majority]];
      if (tone) groupColor.set(groupId, tone.group);
    }
  }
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

function statusShade(
  palette: BoardPalette,
  type: (typeof STATUS_ORDER)[number],
  index: number,
  count: number,
): string {
  const tone = palette.steps[STATUS_INDEX[type]];
  const shades = tone?.columns.length ? tone.columns : [tone?.group || '#64748b'];
  return shades[sample(index, count, shades.length)] || shades[0];
}
