import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  renderMarkdown,
  renderTrackerFrames,
  trackerFilesInMarkdown,
  type MarkdownFileView,
  type TrackerFileRef,
} from '../markdown';
import { MinusIcon, PlusIcon, XIcon } from './Icons';
import { InstantTip } from './InstantTip';

type LoadedFile = { mime: string; href: string };

function mergeFiles(text: string, attachments: TrackerFileRef[] | undefined): TrackerFileRef[] {
  const names = new Map<string, string>();
  for (const file of attachments || []) {
    if (/^\d+$/.test(file.id)) names.set(file.id, file.name.trim() || `file-${file.id}`);
  }
  const inline = trackerFilesInMarkdown(text);
  const seen = new Set<string>();
  const out: TrackerFileRef[] = [];
  for (const file of inline) {
    if (seen.has(file.id)) continue;
    seen.add(file.id);
    out.push({ id: file.id, name: names.get(file.id) || file.name });
  }
  for (const file of attachments || []) {
    if (!/^\d+$/.test(file.id) || seen.has(file.id)) continue;
    seen.add(file.id);
    out.push({ id: file.id, name: names.get(file.id) || file.name });
  }
  return out;
}

export function TrackerMarkdown(props: { issueKey: string; text: string; attachments?: TrackerFileRef[] }) {
  const [loaded, setLoaded] = useState<Map<string, LoadedFile>>(() => new Map());
  const [loading, setLoading] = useState<Set<string>>(() => new Set());
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  const loadedRef = useRef(loaded);
  const loadingRef = useRef(loading);
  const run = useRef(0);
  loadedRef.current = loaded;
  loadingRef.current = loading;

  const files = useMemo(() => mergeFiles(props.text, props.attachments), [props.text, props.attachments]);
  const inlineIds = useMemo(() => new Set(trackerFilesInMarkdown(props.text).map((file) => file.id)), [props.text]);
  const extras = useMemo(() => files.filter((file) => !inlineIds.has(file.id)), [files, inlineIds]);
  const view = useMemo<MarkdownFileView>(
    () => ({ loaded, loading, failed }),
    [loaded, loading, failed],
  );
  const html = useMemo(() => renderMarkdown(props.text, view), [props.text, view]);
  const extraHtml = useMemo(() => (extras.length ? renderTrackerFrames(extras, view) : ''), [extras, view]);

  useEffect(() => {
    setLoaded(new Map());
    setLoading(new Set());
    setFailed(new Set());
    setExtrasOpen(false);
    loadedRef.current = new Map();
    loadingRef.current = new Set();
    return () => {
      run.current += 1;
    };
  }, [props.issueKey, props.text]);

  function markLoading(id: string, on: boolean) {
    setLoading((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      loadingRef.current = next;
      return next;
    });
  }

  async function loadOne(id: string, token: number) {
    if (!/^\d+$/.test(id) || loadedRef.current.has(id) || loadingRef.current.has(id)) return;
    const name = files.find((file) => file.id === id)?.name || `file-${id}`;
    markLoading(id, true);
    setFailed((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    try {
      const file = await window.api.loadTrackerFile(props.issueKey, id, name);
      if (run.current !== token) return;
      setLoaded((prev) => {
        const next = new Map(prev);
        next.set(id, { mime: file.mime, href: file.dataUrl });
        loadedRef.current = next;
        return next;
      });
    } catch {
      if (run.current !== token) return;
      setFailed((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    } finally {
      if (run.current === token) markLoading(id, false);
    }
  }

  async function loadAll() {
    const token = run.current;
    if (extras.length) setExtrasOpen(true);
    for (const file of files) {
      if (run.current !== token) return;
      await loadOne(file.id, token);
    }
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const image = (event.target as HTMLElement | null)?.closest?.('img.yfm-image');
    if (image instanceof HTMLImageElement && image.src) {
      event.preventDefault();
      event.stopPropagation();
      setPreview({ src: image.src, alt: image.alt });
      return;
    }
    const node = (event.target as HTMLElement | null)?.closest?.('[data-load-file]');
    if (!(node instanceof HTMLElement)) return;
    const id = node.dataset.loadFile || '';
    if (!/^\d+$/.test(id)) return;
    event.preventDefault();
    event.stopPropagation();
    void loadOne(id, run.current);
  }

  const pending = files.some((file) => !loaded.has(file.id));
  const busy = loading.size > 0;
  const done = files.filter((file) => loaded.has(file.id) || failed.has(file.id)).length;

  return (
    <div onClick={onClick}>
      <div className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
      {extraHtml ? (
        <div className="markdown-body">
          <details className="yfm-cut" open={extrasOpen} onToggle={(event) => setExtrasOpen(event.currentTarget.open)}>
            <summary>Вложения · {extras.length}</summary>
            <div dangerouslySetInnerHTML={{ __html: extraHtml }} />
          </details>
        </div>
      ) : null}
      {files.length > 0 && pending ? (
        <button
          type="button"
          className="mt-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-sky-700 hover:bg-slate-50 disabled:text-slate-400"
          disabled={busy}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void loadAll();
          }}
        >
          {busy ? `Загрузка ${done} из ${files.length}…` : 'Загрузить все вложения'}
        </button>
      ) : null}
      {preview ? (
        <ImagePreview src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}

const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;

function stepZoom(zoom: number, direction: 1 | -1): number {
  const next = direction > 0 ? zoom * ZOOM_STEP : zoom / ZOOM_STEP;
  if (next >= ZOOM_MAX) return ZOOM_MAX;
  if (next <= ZOOM_MIN) return ZOOM_MIN;
  return next;
}

function ImagePreview(props: { src: string; alt: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(ZOOM_MIN);
  const rootRef = useRef<HTMLDivElement>(null);
  const bucket = useRef(0);
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      let down = event.deltaY > 0;
      if (event.deltaMode === 0) {
        bucket.current += event.deltaY;
        if (Math.abs(bucket.current) < 80) return;
        down = bucket.current > 0;
        bucket.current = 0;
      }
      setZoom((value) => stepZoom(value, down ? -1 : 1));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  return createPortal(
    <div
      ref={rootRef}
      className="fixed inset-0 z-[10070] flex items-center justify-center overflow-hidden bg-slate-900/75"
      onClick={() => props.onClose()}
    >
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1">
        <PreviewButton label="Уменьшить" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((value) => stepZoom(value, -1))}>
          <MinusIcon className="h-4 w-4" />
        </PreviewButton>
        <PreviewButton label="Увеличить" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((value) => stepZoom(value, 1))}>
          <PlusIcon className="h-4 w-4" />
        </PreviewButton>
        <PreviewButton label="Закрыть" onClick={() => props.onClose()}>
          <XIcon className="h-4 w-4" />
        </PreviewButton>
      </div>
      <img
        src={props.src}
        alt={props.alt}
        className="max-h-[calc(100vh-5rem)] max-w-[calc(100vw-4rem)] object-contain"
        style={{ transform: `scale(${zoom})` }}
        onClick={(event) => event.stopPropagation()}
      />
    </div>,
    document.body,
  );
}

function PreviewButton(props: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <InstantTip text={props.label}>
      <button
        type="button"
        disabled={props.disabled}
        className="inline-flex h-8 w-8 items-center justify-center rounded bg-white/90 text-slate-800 hover:bg-white disabled:opacity-40"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          props.onClick();
        }}
      >
        {props.children}
      </button>
    </InstantTip>
  );
}
