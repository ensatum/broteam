import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CatalogEntry } from '@shared/boardLibrary';
import { typeIsExcluded } from '@shared/issueTypeFilter';
import { ChevronDownIcon, EditIcon, TrashIcon } from './Icons';

function useMenu(
  open: boolean,
  rootRef: { current: HTMLDivElement | null },
  menuRef: { current: HTMLDivElement | null },
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, rootRef, menuRef, close]);
}

function menuPosition(root: HTMLDivElement | null, width: number): { top: number; left: number } {
  const rect = root?.getBoundingClientRect();
  if (!rect) return { top: 0, left: 0 };
  const menuH = 440;
  const spaceBelow = window.innerHeight - rect.bottom;
  const top = spaceBelow < menuH && rect.top > menuH ? rect.top - menuH - 4 : rect.bottom + 4;
  return { top, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) };
}

function MenuButton(props: {
  disabled?: boolean;
  open: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex h-8 max-w-[12rem] items-center gap-1 rounded border border-slate-300 bg-white px-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      disabled={props.disabled}
      aria-expanded={props.open}
      onClick={props.onClick}
    >
      <span className="min-w-0 truncate">{props.label}</span>
      <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
    </button>
  );
}

function PaletteMarks(props: { colors: string[]; shown: boolean }) {
  if (!props.colors.length) return null;
  return (
    <span className={`flex shrink-0 items-center gap-0.5 ${props.shown ? '' : 'invisible group-hover:visible'}`}>
      {props.colors.map((color, index) => (
        <span key={`${color}-${index}`} className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

function CatalogColumn(props: {
  title: string;
  hint: string;
  entries: CatalogEntry[];
  selectedId: string;
  showBars: boolean;
  editingId: string;
  editingValue: string;
  onEditingValue: (value: string) => void;
  onStartEdit: (entry: CatalogEntry) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onPick: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="min-w-0 flex-1">
      <div className="px-2 pt-1.5">
        <div className="text-xs font-medium text-slate-800">{props.title}</div>
        <div className="text-[10px] leading-snug text-slate-400">{props.hint}</div>
      </div>
      <div className="py-1">
        {props.entries.map((entry) => {
          const selected = entry.id === props.selectedId;
          const editing = props.editingId === entry.id;
          return (
            <div key={entry.id} className={`group flex items-center gap-1 pr-1 ${selected ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
              {editing ? (
                <input
                  autoFocus
                  className="m-1 h-7 min-w-0 flex-1 rounded border border-slate-300 px-1.5 text-sm"
                  value={props.editingValue}
                  onChange={(event) => props.onEditingValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') props.onCommitEdit();
                    if (event.key === 'Escape') props.onCancelEdit();
                  }}
                  onBlur={props.onCommitEdit}
                />
              ) : (
                <button
                  type="button"
                  className={`min-w-0 flex-1 truncate px-2 py-1 text-left text-sm ${selected ? 'font-medium text-slate-900' : 'text-slate-800'}`}
                  onClick={() => props.onPick(entry.id)}
                >
                  {entry.name}
                </button>
              )}
              {props.showBars && <PaletteMarks colors={entry.bars} shown={selected} />}
              {props.showBars && entry.protected && !editing && <span className="w-11 shrink-0" aria-hidden />}
              {!entry.protected && !editing && (
                <>
                  <button
                    type="button"
                    title="Переименовать"
                    className="invisible inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-white group-hover:visible"
                    onClick={() => props.onStartEdit(entry)}
                  >
                    <EditIcon className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Удалить"
                    className="invisible inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-red-600 hover:bg-white group-hover:visible"
                    onClick={() => props.onDelete(entry.id)}
                  >
                    <TrashIcon className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PresetCluster(props: {
  disabled?: boolean;
  templateLabel: string;
  activeTemplateId: string;
  templates: Array<{ id: string; name: string; protected: boolean }>;
  structureId: string;
  paletteId: string;
  structures: CatalogEntry[];
  palettes: CatalogEntry[];
  saveOffer: { currentName: string } | null;
  onPickTemplate: (id: string) => void;
  onPickStructure: (id: string) => void;
  onPickPalette: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onSaveTemplate: (mode: 'update' | 'create', name: string) => void;
  onCancelTemplate: () => void;
}) {
  return (
    <CatalogMenu
      disabled={props.disabled}
      label={props.templateLabel}
      side="both"
      activeTemplateId={props.activeTemplateId}
      templates={props.templates}
      structureId={props.structureId}
      paletteId={props.paletteId}
      structures={props.structures}
      palettes={props.palettes}
      saveOffer={props.saveOffer}
      onPickTemplate={props.onPickTemplate}
      onPickStructure={props.onPickStructure}
      onPickPalette={props.onPickPalette}
      onRename={props.onRename}
      onDelete={props.onDelete}
      onSaveTemplate={props.onSaveTemplate}
      onCancelTemplate={props.onCancelTemplate}
    />
  );
}

function CatalogMenu(props: {
  disabled?: boolean;
  label: string;
  side: 'both' | 'structure' | 'palette';
  activeTemplateId?: string;
  templates?: Array<{ id: string; name: string; protected: boolean }>;
  structureId: string;
  paletteId: string;
  structures: CatalogEntry[];
  palettes: CatalogEntry[];
  saveOffer?: { currentName: string } | null;
  onPickTemplate?: (id: string) => void;
  onPickStructure: (id: string) => void;
  onPickPalette: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onSaveTemplate?: (mode: 'update' | 'create', name: string) => void;
  onCancelTemplate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [editingId, setEditingId] = useState('');
  const [editingValue, setEditingValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveMode, setSaveMode] = useState<'update' | 'create'>('create');
  const [saveName, setSaveName] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const width = props.side === 'both' ? 560 : props.side === 'palette' ? 300 : 240;
  useMenu(open, rootRef, menuRef, () => setOpen(false));
  useEffect(() => {
    if (!open) setConfirmDelete(false);
  }, [open]);
  useEffect(() => {
    setSaveMode(props.saveOffer?.currentName ? 'update' : 'create');
    setSaveName('');
  }, [props.saveOffer?.currentName, Boolean(props.saveOffer)]);
  const column = (side: 'structure' | 'palette') => (
    <CatalogColumn
      title={side === 'structure' ? 'Структура' : 'Палитра'}
      hint={
        side === 'structure'
          ? 'Компоновка и порядок колонок'
          : 'Цвета колонок и их маркеров'
      }
      entries={side === 'structure' ? props.structures : props.palettes}
      selectedId={side === 'structure' ? props.structureId : props.paletteId}
      showBars={side === 'palette'}
      editingId={editingId}
      editingValue={editingValue}
      onEditingValue={setEditingValue}
      onStartEdit={(entry) => {
        setEditingId(entry.id);
        setEditingValue(entry.name);
      }}
      onCommitEdit={() => {
        if (editingId) props.onRename(editingId, editingValue);
        setEditingId('');
      }}
      onCancelEdit={() => setEditingId('')}
      onPick={(id) => {
        if (side === 'structure') props.onPickStructure(id);
        else props.onPickPalette(id);
        if (props.side !== 'both') setOpen(false);
      }}
      onDelete={props.onDelete}
    />
  );
  return (
    <div ref={rootRef} className="relative">
      <MenuButton
        disabled={props.disabled}
        open={open}
        label={props.label}
        onClick={() => {
          setPos(menuPosition(rootRef.current, width));
          setOpen((value) => !value);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[10050] rounded-md border border-slate-200 bg-white shadow-lg"
            style={{ top: pos.top, left: pos.left, width }}
          >
            {props.side === 'both' && props.templates && props.templates.length > 0 && (
              <div className="border-b border-slate-200 px-2 py-2">
                <div className="text-xs font-medium text-slate-800">Шаблон</div>
                <div className="text-[10px] leading-snug text-slate-400">Комбинация структуры и палитры</div>
                <div className="mt-1.5 flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {props.templates.map((template) => {
                      const selected = template.id === props.activeTemplateId;
                      return (
                        <button
                          key={template.id}
                          type="button"
                          className={`max-w-[9rem] truncate rounded-full border px-2 py-0.5 text-xs ${
                            selected
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                          onClick={() => {
                            setConfirmDelete(false);
                            props.onPickTemplate?.(template.id);
                            setOpen(false);
                          }}
                        >
                          {template.name}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    title={
                      props.activeTemplateId &&
                      !props.templates.some((template) => template.id === props.activeTemplateId && template.protected)
                        ? `Удалить шаблон «${props.templates.find((template) => template.id === props.activeTemplateId)?.name || ''}»`
                        : undefined
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-red-600 hover:bg-red-50 disabled:opacity-30"
                    disabled={
                      !props.activeTemplateId ||
                      props.templates.some((template) => template.id === props.activeTemplateId && template.protected)
                    }
                    onClick={() => setConfirmDelete(true)}
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                {confirmDelete && props.activeTemplateId && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-700">
                    <span className="min-w-0 flex-1 truncate">
                      Удалить «{props.templates.find((template) => template.id === props.activeTemplateId)?.name}»?
                    </span>
                    <button
                      type="button"
                      className="shrink-0 font-medium text-red-600 hover:text-red-700"
                      onClick={() => {
                        props.onDelete(props.activeTemplateId || '');
                        setConfirmDelete(false);
                      }}
                    >
                      Удалить
                    </button>
                    <button
                      type="button"
                      className="shrink-0 text-slate-500 hover:text-slate-700"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="flex">
              {props.side !== 'palette' && column('structure')}
              {props.side === 'both' && <div className="w-px shrink-0 bg-slate-200" />}
              {props.side !== 'structure' && column('palette')}
            </div>
            {props.side === 'both' && props.saveOffer && (
              <div className="flex items-center gap-3 border-t border-slate-200 px-2 py-2">
                <div className="min-w-0 flex-1 space-y-1">
                  {props.saveOffer.currentName && (
                    <label className="flex items-center gap-2 text-xs text-slate-800">
                      <input
                        type="radio"
                        className="shrink-0"
                        checked={saveMode === 'update'}
                        onChange={() => setSaveMode('update')}
                      />
                      <span className="truncate">{props.saveOffer.currentName}</span>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-xs text-slate-800">
                    <input
                      type="radio"
                      className="shrink-0"
                      checked={saveMode === 'create'}
                      onChange={() => setSaveMode('create')}
                    />
                    <input
                      className="h-7 min-w-0 flex-1 rounded border border-slate-300 px-2 text-xs"
                      placeholder="новый шаблон"
                      value={saveName}
                      onFocus={() => setSaveMode('create')}
                      onChange={(event) => {
                        setSaveMode('create');
                        setSaveName(event.target.value);
                      }}
                    />
                  </label>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    className="h-7 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-700 hover:bg-slate-50"
                    onClick={() => props.onCancelTemplate?.()}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="h-7 rounded-md bg-slate-900 px-2.5 text-xs text-white hover:bg-slate-800 disabled:opacity-50"
                    disabled={props.disabled || (saveMode === 'create' && !saveName.trim())}
                    onClick={() => props.onSaveTemplate?.(saveMode, saveName.trim())}
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function IssueTypeMenu(props: {
  disabled?: boolean;
  types: Array<{ key: string; display: string }> | undefined;
  filter: string;
  onToggle: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useMenu(open, rootRef, menuRef, () => setOpen(false));
  const types = props.types;
  const selected = types ? types.filter((type) => !typeIsExcluded(props.filter, type.key)).length : 0;
  const label = types?.length ? (
    <>
      Типы задач <span className="text-slate-400">({selected}/{types.length})</span>
    </>
  ) : (
    'Типы задач'
  );
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        disabled={props.disabled}
        aria-expanded={open}
        onClick={() => {
          setPos(menuPosition(rootRef.current, 280));
          setOpen((value) => !value);
        }}
      >
        <span>{label}</span>
        <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[10050] w-72 rounded-md border border-slate-200 bg-white p-2 shadow-lg"
            style={{ top: pos.top, left: pos.left }}
          >
            {types == null ? (
              <p className="text-xs text-slate-500">Типы подгружаются при открытии доски.</p>
            ) : types.length ? (
              <div className="flex flex-col gap-1">
                {types.map((type) => (
                  <label key={type.key} className="flex items-center gap-1.5 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={!typeIsExcluded(props.filter, type.key)}
                      onChange={() => props.onToggle(type.key)}
                    />
                    {type.display}
                  </label>
                ))}
                <p className="pt-1 text-[10px] text-slate-400">Снятый тип убирает его статусы из колонок.</p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Типы задач прочитать не удалось. Колонки остаются как на доске.</p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
