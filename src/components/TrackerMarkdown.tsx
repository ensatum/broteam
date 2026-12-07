import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  renderMarkdown,
  renderTrackerFrames,
  trackerFilesInMarkdown,
  type MarkdownFileView,
  type TrackerFileRef,
} from '../markdown';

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
    </div>
  );
}
