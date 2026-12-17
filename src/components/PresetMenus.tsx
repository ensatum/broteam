import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BOARD_PALETTES, BOARD_TEMPLATES, paletteSwatches, type BoardPalette, type BoardTemplate } from '@shared/boardPresets';
import { ChevronDownIcon } from './Icons';

export type LayoutPick =
  | { kind: 'template'; template: BoardTemplate }
  | { kind: 'flat' }
  | { kind: 'statuses' };

const LAYOUTS: Array<{ id: string; name: string; pick: LayoutPick }> = [
  ...BOARD_TEMPLATES.map((template) => ({
    id: template.id,
    name: template.name,
    pick: { kind: 'template' as const, template },
  })),
  { id: 'flat', name: 'По порядку', pick: { kind: 'flat' } },
  { id: 'statuses', name: 'По статусам', pick: { kind: 'statuses' } },
];

function useMenu(open: boolean, rootRef: { current: HTMLDivElement | null }, menuRef: { current: HTMLDivElement | null }, close: () => void) {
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
  const menuH = 320;
  const spaceBelow = window.innerHeight - rect.bottom;
  const top = spaceBelow < menuH && rect.top > menuH ? rect.top - menuH - 4 : rect.bottom + 4;
  return { top, left: Math.min(rect.left, window.innerWidth - width - 8) };
}

function MenuButton(props: {
  disabled?: boolean;
  open: boolean;
  label: string;
  quiet?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={
        props.quiet
          ? 'inline-flex h-6 max-w-[9rem] items-center gap-1 rounded-md border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50'
          : 'inline-flex h-8 items-center gap-1 rounded border border-slate-300 px-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'
      }
      disabled={props.disabled}
      aria-expanded={props.open}
      onClick={props.onClick}
    >
      <span className="min-w-0 truncate">{props.label}</span>
      <ChevronDownIcon className={props.quiet ? 'h-3 w-3 shrink-0 text-slate-500' : 'h-3.5 w-3.5 shrink-0 text-slate-500'} />
    </button>
  );
}

export function LayoutMenu(props: { disabled?: boolean; selectedId: string; onPick: (pick: LayoutPick) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = LAYOUTS.find((layout) => layout.id === props.selectedId);
  useMenu(open, rootRef, menuRef, () => setOpen(false));
  return (
    <div ref={rootRef} className="relative">
      <MenuButton
        disabled={props.disabled}
        open={open}
        label={current?.name || 'Компоновка'}
        onClick={() => {
          setPos(menuPosition(rootRef.current, 180));
          setOpen((value) => !value);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[10050] w-44 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
            style={{ top: pos.top, left: pos.left }}
          >
            {LAYOUTS.map((layout) => {
              const selected = layout.id === props.selectedId;
              return (
                <button
                  key={layout.id}
                  type="button"
                  className={`block w-full px-2 py-1 text-left text-sm ${
                    selected ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-800 hover:bg-slate-50'
                  }`}
                  onClick={() => {
                    props.onPick(layout.pick);
                    setOpen(false);
                  }}
                >
                  {layout.name}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function PaletteMenu(props: {
  disabled?: boolean;
  selectedId: string;
  buttonLabel: string;
  quiet?: boolean;
  onPick: (palette: BoardPalette) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useMenu(open, rootRef, menuRef, () => setOpen(false));
  return (
    <div ref={rootRef} className="relative">
      <MenuButton
        disabled={props.disabled}
        open={open}
        label={props.buttonLabel}
        quiet={props.quiet}
        onClick={() => {
          setPos(menuPosition(rootRef.current, 240));
          setOpen((value) => !value);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[10050] w-56 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
            style={{ top: pos.top, left: pos.left }}
          >
            {BOARD_PALETTES.map((palette) => {
              const selected = palette.id === props.selectedId;
              return (
                <button
                  key={palette.id}
                  type="button"
                  className="group flex w-full items-center gap-2 px-2 py-1 text-left text-sm text-slate-800 hover:bg-slate-50"
                  onClick={() => {
                    props.onPick(palette);
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{palette.name}</span>
                  <span className={`flex shrink-0 items-center gap-0.5 ${selected ? '' : 'invisible group-hover:visible'}`}>
                    {paletteSwatches(palette).map((color, index) => (
                      <span
                        key={`${palette.id}-${index}`}
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
