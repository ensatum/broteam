import { columnSections } from './columnGroups';
import { BOARD_PALETTES, paletteSwatches, type BoardPalette } from './boardPresets';
import type { BoardColumnConfig, ColumnDuty, ColumnGroup, ColumnOwnerRole } from './types';
import { normalizeColumnDuty, normalizeColumnOwnerRole } from './columnMeta';

export type StructureColumn = {
  key: string;
  alias: string;
  duty: ColumnDuty;
  ownerRole: ColumnOwnerRole;
};

export type LibraryStructure = {
  id: string;
  name: string;
  groups: Array<{ name: string; collapsed: boolean; columns: StructureColumn[] }>;
};

export function structureColumnKey(column: string | StructureColumn): string {
  return typeof column === 'string' ? column : column.key;
}

export type LibraryPalette = {
  id: string;
  name: string;
  colors: string[];
};

export type LibraryTemplate = {
  id: string;
  name: string;
  structureId: string;
  paletteId: string;
};

export type BoardLibrary = {
  names: Record<string, string>;
  hidden: string[];
  structures: LibraryStructure[];
  palettes: LibraryPalette[];
  templates: LibraryTemplate[];
};

export type CatalogEntry = {
  id: string;
  name: string;
  protected: boolean;
  bars: string[];
};

const STRUCTURES: Array<{ id: string; name: string }> = [
  { id: 'statuses', name: 'Status' },
  { id: 'flat', name: 'Simple' },
  { id: 'scrum', name: 'IT - Scrum' },
  { id: 'ai', name: 'IT - AI' },
  { id: 'legacy', name: 'IT - Legacy' },
];

const PALETTE_ORDER = ['statuses', 'light', 'forest', 'ink', 'paints', 'ai', 'legacy'];

const TEMPLATES: LibraryTemplate[] = [
  { id: 'status', name: 'Status', structureId: 'statuses', paletteId: 'statuses' },
  { id: 'simple', name: 'Simple', structureId: 'flat', paletteId: 'light' },
  { id: 'it-scrum', name: 'IT - Scrum', structureId: 'scrum', paletteId: 'paints' },
  { id: 'it-ai', name: 'IT - AI', structureId: 'ai', paletteId: 'ai' },
  { id: 'it-legacy', name: 'IT - Legacy', structureId: 'legacy', paletteId: 'legacy' },
];

export function emptyBoardLibrary(): BoardLibrary {
  return { names: {}, hidden: [], structures: [], palettes: [], templates: [] };
}

function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseBoardLibrary(value: unknown): BoardLibrary {
  const raw = value && typeof value === 'object' ? (value as Partial<BoardLibrary>) : {};
  const names: Record<string, string> = {};
  if (raw.names && typeof raw.names === 'object') {
    for (const [id, name] of Object.entries(raw.names)) {
      const next = cleanName(name);
      if (id && next && !isProtectedId(id)) names[id] = next;
    }
  }
  const hidden = Array.isArray(raw.hidden)
    ? [...new Set(raw.hidden.filter((id): id is string => typeof id === 'string' && id !== '' && !isProtectedId(id)))]
    : [];
  const structures = Array.isArray(raw.structures) ? raw.structures.flatMap(parseStructure) : [];
  const palettes = Array.isArray(raw.palettes) ? raw.palettes.flatMap(parsePalette) : [];
  const templates = Array.isArray(raw.templates) ? raw.templates.flatMap(parseTemplate) : [];
  return { names, hidden, structures, palettes, templates };
}

function parseStructure(value: unknown): LibraryStructure[] {
  if (!value || typeof value !== 'object') return [];
  const row = value as Partial<LibraryStructure>;
  const id = cleanName(row.id);
  const name = cleanName(row.name);
  if (!id || !name || isProtectedId(id) || !Array.isArray(row.groups)) return [];
  const groups = row.groups.flatMap((group) => {
    if (!group || typeof group !== 'object') return [];
    const columns = Array.isArray(group.columns)
      ? group.columns.flatMap((item) => {
          if (typeof item === 'string' && item) return [{ key: item, alias: '', duty: '' as const, ownerRole: '' as const }];
          if (!item || typeof item !== 'object') return [];
          const row = item as Partial<StructureColumn>;
          const key = cleanName(row.key);
          if (!key) return [];
          return [{
            key,
            alias: cleanName(row.alias),
            duty: normalizeColumnDuty(row.duty),
            ownerRole: normalizeColumnOwnerRole(row.ownerRole),
          }];
        })
      : [];
    if (!columns.length) return [];
    return [{ name: cleanName(group.name), collapsed: Boolean(group.collapsed), columns }];
  });
  return [{ id, name, groups }];
}

function parsePalette(value: unknown): LibraryPalette[] {
  if (!value || typeof value !== 'object') return [];
  const row = value as Partial<LibraryPalette>;
  const id = cleanName(row.id);
  const name = cleanName(row.name);
  if (!id || !name || isProtectedId(id) || !Array.isArray(row.colors)) return [];
  const colors = row.colors.filter((color): color is string => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color));
  if (!colors.length) return [];
  return [{ id, name, colors }];
}

function parseTemplate(value: unknown): LibraryTemplate[] {
  if (!value || typeof value !== 'object') return [];
  const row = value as Partial<LibraryTemplate>;
  const id = cleanName(row.id);
  const name = cleanName(row.name);
  const structureId = cleanName(row.structureId);
  const paletteId = cleanName(row.paletteId);
  if (!id || !name || !structureId || !paletteId || isProtectedId(id)) return [];
  return [{ id, name, structureId, paletteId }];
}

const PROTECTED_IDS = new Set<string>([
  ...STRUCTURES.map((item) => item.id),
  ...PALETTE_ORDER,
  ...TEMPLATES.map((item) => item.id),
]);

export function isProtectedId(id: string): boolean {
  return PROTECTED_IDS.has(id);
}

function labelOf(library: BoardLibrary, id: string, fallback: string): string {
  return library.names[id] || fallback;
}

function barsOf(colors: string[]): string[] {
  if (!colors.length) return [];
  const bars: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    const at = colors.length === 1 ? 0 : Math.round((index * (colors.length - 1)) / 6);
    bars.push(colors[at]);
  }
  return bars;
}

export function structureCatalog(library: BoardLibrary): CatalogEntry[] {
  const hidden = new Set(library.hidden);
  const rows: CatalogEntry[] = [];
  for (const item of STRUCTURES) {
    if (hidden.has(item.id)) continue;
    const snap = library.structures.find((row) => row.id === item.id);
    rows.push({
      id: item.id,
      name: labelOf(library, item.id, snap?.name || item.name),
      protected: true,
      bars: [],
    });
  }
  for (const snap of library.structures) {
    if (STRUCTURES.some((item) => item.id === snap.id) || hidden.has(snap.id)) continue;
    rows.push({ id: snap.id, name: labelOf(library, snap.id, snap.name), protected: false, bars: [] });
  }
  return rows;
}

export function paletteCatalog(library: BoardLibrary): CatalogEntry[] {
  const hidden = new Set(library.hidden);
  const rows: CatalogEntry[] = [];
  for (const id of PALETTE_ORDER) {
    if (hidden.has(id)) continue;
    const builtin = BOARD_PALETTES.find((item) => item.id === id);
    if (!builtin) continue;
    const snap = library.palettes.find((row) => row.id === id);
    rows.push({
      id,
      name: labelOf(library, id, snap?.name || builtin.name),
      protected: true,
      bars: paletteSwatches(builtin),
    });
  }
  for (const snap of library.palettes) {
    if (PALETTE_ORDER.includes(snap.id) || hidden.has(snap.id)) continue;
    rows.push({ id: snap.id, name: labelOf(library, snap.id, snap.name), protected: false, bars: barsOf(snap.colors) });
  }
  return rows;
}

export function paletteById(library: BoardLibrary, id: string): BoardPalette | null {
  if (!id || library.hidden.includes(id)) return null;
  if (!isProtectedId(id)) {
    const snap = library.palettes.find((item) => item.id === id);
    if (snap) {
      return { id: snap.id, name: snap.name, steps: snap.colors.map((color) => ({ group: color, columns: [] })) };
    }
  }
  return BOARD_PALETTES.find((item) => item.id === id) || null;
}

export function structureSnapshot(columns: BoardColumnConfig[], groups: ColumnGroup[]): LibraryStructure['groups'] {
  const sections = columnSections(columns, groups);
  const packed: LibraryStructure['groups'] = [];
  for (const section of sections) {
    if (section.kind === 'column') {
      const last = packed[packed.length - 1];
      const packedColumn = {
        key: section.column.statusKey,
        alias: section.column.alias || '',
        duty: section.column.duty,
        ownerRole: section.column.ownerRole,
      };
      if (last && !last.name) last.columns.push(packedColumn);
      else packed.push({ name: '', collapsed: false, columns: [packedColumn] });
      continue;
    }
    packed.push({
      name: section.group.name,
      collapsed: section.group.collapsed,
      columns: section.columns.map((column) => ({
        key: column.statusKey,
        alias: column.alias || '',
        duty: column.duty,
        ownerRole: column.ownerRole,
      })),
    });
  }
  return packed;
}

export function colorsOf(columns: BoardColumnConfig[], groups: ColumnGroup[]): string[] {
  const colors: string[] = [];
  for (const section of columnSections(columns, groups)) {
    if (section.kind === 'column') colors.push(section.column.color);
    else {
      colors.push(section.group.color);
      for (const column of section.columns) colors.push(column.color);
    }
  }
  return colors.filter((color) => /^#[0-9a-fA-F]{6}$/.test(color));
}

export function appearanceKey(columns: BoardColumnConfig[], groups: ColumnGroup[]): string {
  return JSON.stringify(
    columnSections(columns, groups).map((section) =>
      section.kind === 'column'
        ? ['c', section.column.statusKey, section.column.color]
        : [
            'g',
            section.group.name,
            section.group.color,
            section.columns.map((column) => [column.statusKey, column.color]),
          ],
    ),
  );
}

export function knownTemplates(library: BoardLibrary): LibraryTemplate[] {
  const hidden = new Set(library.hidden);
  const overrides = new Map(library.templates.map((item) => [item.id, item]));
  const rows = TEMPLATES.flatMap((item) => {
    const over = overrides.get(item.id);
    const row = over || item;
    if (hidden.has(row.id) || hidden.has(row.structureId) || hidden.has(row.paletteId)) return [];
    return [{ ...row, name: labelOf(library, row.id, row.name) }];
  });
  for (const item of library.templates) {
    if (hidden.has(item.id) || hidden.has(item.structureId) || hidden.has(item.paletteId)) continue;
    if (rows.some((row) => row.id === item.id)) continue;
    rows.push({ ...item, name: labelOf(library, item.id, item.name) });
  }
  return rows;
}

export function templateById(library: BoardLibrary, id: string): LibraryTemplate | null {
  if (!id || library.hidden.includes(id)) return null;
  return knownTemplates(library).find((item) => item.id === id) || null;
}

export function templateCaption(library: BoardLibrary, templateId: string, layoutId: string, paletteId: string): string {
  const template = templateById(library, templateId);
  const name = template?.name || '???';
  if (template && TEMPLATES.some((item) => item.id === template.id)) return name;
  const structure = structureCatalog(library).find((item) => item.id === layoutId)?.name || '';
  const palette = paletteCatalog(library).find((item) => item.id === paletteId)?.name || '';
  if (structure === name && palette === name) return name;
  const detail = [structure, palette].filter(Boolean).join(', ');
  return detail ? `${name} (${detail})` : name;
}

export function templateChoice(
  library: BoardLibrary,
  templateId: string,
  layoutId: string,
  paletteId: string,
  dirty: boolean,
): LibraryTemplate | null {
  const rows = knownTemplates(library).filter((item) => item.structureId === layoutId && item.paletteId === paletteId);
  if (!rows.length) return null;
  const stored = rows.find((item) => item.id === templateId);
  if (stored) return dirty ? null : stored;
  return rows[0];
}

export function storedStructure(library: BoardLibrary, id: string): LibraryStructure | null {
  if (!id || isProtectedId(id) || library.hidden.includes(id)) return null;
  return library.structures.find((item) => item.id === id) || null;
}

function nextId(prefix: string, index: number): string {
  return `${prefix}${Date.now().toString(36)}${index}`;
}

export function commitNaming(
  library: BoardLibrary,
  rows: Array<{
    mode: 'update' | 'create';
    name: string;
    templateId: string;
    layoutId: string;
    paletteId: string;
    link?: boolean;
    columns: BoardColumnConfig[];
    groups: ColumnGroup[];
  }>,
): { library: BoardLibrary; assigned: Array<{ templateId: string; layoutId: string; paletteId: string }> } {
  const next = parseBoardLibrary(library);
  const assigned: Array<{ templateId: string; layoutId: string; paletteId: string }> = [];
  rows.forEach((row, index) => {
    const groups = structureSnapshot(row.columns, row.groups);
    const colors = colorsOf(row.columns, row.groups);
    const current = templateById(next, row.templateId);
    const structureKnown = Boolean(row.layoutId) && (isProtectedId(row.layoutId) || next.structures.some((item) => item.id === row.layoutId));
    const paletteKnown = Boolean(paletteById(next, row.paletteId));
    if (row.mode === 'update' && current && isProtectedId(current.id)) {
      assigned.push({ templateId: current.id, layoutId: current.structureId, paletteId: current.paletteId });
      return;
    }
    const update = row.mode === 'update' && current && !isProtectedId(current.id);
    if (update && current && row.link && structureKnown && paletteKnown) {
      writeTemplate(next, current.id, current.name, row.layoutId, row.paletteId);
      assigned.push({ templateId: current.id, layoutId: row.layoutId, paletteId: row.paletteId });
      return;
    }
    if (update && current) {
      const structureId = isProtectedId(current.structureId) ? nextId('s', index) : current.structureId;
      const paletteId = isProtectedId(current.paletteId) ? nextId('p', index) : current.paletteId;
      writeStructure(next, structureId, current.name, groups);
      writePalette(next, paletteId, current.name, colors);
      writeTemplate(next, current.id, current.name, structureId, paletteId);
      assigned.push({ templateId: current.id, layoutId: structureId, paletteId });
      return;
    }
    const name = row.name.trim() || 'Шаблон';
    const templateId = nextId('t', index);
    if (structureKnown && paletteKnown) {
      writeTemplate(next, templateId, name, row.layoutId, row.paletteId);
      assigned.push({ templateId, layoutId: row.layoutId, paletteId: row.paletteId });
      return;
    }
    const structureId = nextId('s', index);
    const paletteId = nextId('p', index);
    writeStructure(next, structureId, name, groups);
    writePalette(next, paletteId, name, colors);
    writeTemplate(next, templateId, name, structureId, paletteId);
    assigned.push({ templateId, layoutId: structureId, paletteId });
  });
  return { library: next, assigned };
}

function writeStructure(library: BoardLibrary, id: string, name: string, groups: LibraryStructure['groups']): void {
  if (isProtectedId(id)) return;
  const row = { id, name, groups };
  const index = library.structures.findIndex((item) => item.id === id);
  if (index >= 0) library.structures[index] = row;
  else library.structures.push(row);
  library.names[id] = name;
}

function writePalette(library: BoardLibrary, id: string, name: string, colors: string[]): void {
  if (isProtectedId(id) || !colors.length) return;
  const row = { id, name, colors };
  const index = library.palettes.findIndex((item) => item.id === id);
  if (index >= 0) library.palettes[index] = row;
  else library.palettes.push(row);
  library.names[id] = name;
}

function writeTemplate(library: BoardLibrary, id: string, name: string, structureId: string, paletteId: string): void {
  if (isProtectedId(id)) return;
  const builtin = TEMPLATES.find((item) => item.id === id);
  if (builtin) {
    library.names[id] = name;
    const index = library.templates.findIndex((item) => item.id === id);
    const row = { id, name, structureId, paletteId };
    if (index >= 0) library.templates[index] = row;
    else library.templates.push(row);
    return;
  }
  const row = { id, name, structureId, paletteId };
  const index = library.templates.findIndex((item) => item.id === id);
  if (index >= 0) library.templates[index] = row;
  else library.templates.push(row);
  library.names[id] = name;
}

export function renameCatalogItem(library: BoardLibrary, id: string, name: string): BoardLibrary {
  const nextName = name.trim();
  if (!nextName || isProtectedId(id)) return library;
  const next = parseBoardLibrary(library);
  next.names[id] = nextName;
  for (const row of next.structures) if (row.id === id) row.name = nextName;
  for (const row of next.palettes) if (row.id === id) row.name = nextName;
  for (const row of next.templates) if (row.id === id) row.name = nextName;
  return next;
}

export function deleteCatalogItem(library: BoardLibrary, id: string): BoardLibrary {
  if (isProtectedId(id)) return library;
  const next = parseBoardLibrary(library);
  if (!next.hidden.includes(id)) next.hidden.push(id);
  next.structures = next.structures.filter((item) => item.id !== id);
  next.palettes = next.palettes.filter((item) => item.id !== id);
  next.templates = next.templates.filter((item) => item.id !== id && item.structureId !== id && item.paletteId !== id);
  for (const item of TEMPLATES) {
    if (item.structureId === id || item.paletteId === id || item.id === id) {
      if (!next.hidden.includes(item.id)) next.hidden.push(item.id);
    }
  }
  delete next.names[id];
  return next;
}
