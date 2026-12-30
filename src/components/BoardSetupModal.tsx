import { useState } from 'react';
import { boardTitle } from '../boardSetup';
import type { SavedBoard } from '@shared/types';

export function BoardSetupModal(props: {
  boards: SavedBoard[];
  configured: boolean;
  busy: boolean;
  error: string;
  onContinue: (value: string) => void;
  onRefuse: () => void;
}) {
  const [value, setValue] = useState('Согласен');
  const names = props.boards.map(boardTitle).filter(Boolean);
  return (
    <div className="fixed inset-0 z-[12000] flex items-center justify-center bg-slate-900/45 px-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-xl">
        <div className="text-base font-semibold text-slate-900">Актуализировать доски</div>
        <p className="mt-2 text-sm text-slate-600">У подключённых досок ещё нет шаблона.</p>
        {props.configured ? <p className="mt-1 text-sm text-slate-600">Колонки уже настроены.</p> : null}
        <p className="mt-2 text-sm text-slate-600">«Согласен» применит шаблон Status ко всем доскам.</p>
        {props.configured ? (
          <p className="mt-1 text-sm text-slate-600">
            При отказе текущие настройки каждой доски сохранятся отдельным шаблоном с названием доски
            {names.length ? `: ${names.join(', ')}` : ''}.
          </p>
        ) : null}
        <input
          className="mt-3 w-full rounded border border-slate-300 px-3 py-2 text-sm"
          value={value}
          disabled={props.busy}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') props.onContinue(value);
          }}
        />
        {props.error ? <p className="mt-2 text-xs text-red-600">{props.error}</p> : null}
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            className="rounded-md bg-slate-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            disabled={props.busy}
            onClick={() => props.onContinue(value)}
          >
            Продолжить
          </button>
          <button
            type="button"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50"
            disabled={props.busy}
            onClick={() => props.onRefuse()}
          >
            Отказаться
          </button>
        </div>
      </div>
    </div>
  );
}
