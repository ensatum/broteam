export const FILTER_BADGE_GRAY = '#64748b';

export function BoardFilterBadge(props: {
  label: string;
  count?: number;
  color: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`inline-flex h-5 max-w-full items-center rounded-none border border-l-[3px] bg-white px-1.5 text-[10px] font-medium leading-none ${
        props.selected ? 'border-slate-600 text-black' : 'border-slate-300 text-slate-400'
      }`}
      style={{ borderLeftColor: props.color }}
      onClick={props.onToggle}
    >
      <span className="truncate">{props.label}</span>
      {props.count != null && <span className="ml-1 shrink-0 tabular-nums">{props.count}</span>}
    </button>
  );
}

export function StatusFilterBadge(props: {
  label: string;
  count: number;
  color: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`inline-flex h-5 max-w-full items-center gap-1 rounded border bg-white px-1.5 text-[10px] font-medium leading-none ${
        props.selected ? 'border-slate-600 text-black' : 'border-slate-300 text-slate-400'
      }`}
      onClick={props.onToggle}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: props.color }} />
      <span className="truncate">{props.label}</span>
      <span className="shrink-0 tabular-nums">{props.count}</span>
    </button>
  );
}
