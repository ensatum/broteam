function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: '\u00a0',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  mdash: '\u2014',
  ndash: '\u2013',
  laquo: '\u00ab',
  raquo: '\u00bb',
  hellip: '\u2026',
};

/** Tracker stores Yandex markup, which keeps a few HTML entities as text. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:([a-z]+)|#(\d+)|#x([0-9a-f]+));/gi, (all, name: string, dec: string, hex: string) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return all;
    if (code < 32 && code !== 9 && code !== 10) return all;
    return String.fromCodePoint(code);
  });
}

function unescapeMarkdown(text: string): string {
  return text.replace(/\\([\\`*_{}\[\]()#+\-.!|>$])/g, '$1');
}

const COLOR_NAMES = new Set(['red', 'green', 'blue', 'yellow', 'gray', 'grey', 'orange', 'violet', 'cyan', 'magenta']);

export type MarkdownFileView = {
  loaded?: ReadonlyMap<string, { mime: string; href: string }>;
  loading?: ReadonlySet<string>;
  failed?: ReadonlySet<string>;
};

export type TrackerFileRef = { id: string; name: string };

const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+=\d*x\d*)?\)/g;

export function trackerFilesInMarkdown(source: string): TrackerFileRef[] {
  const out: TrackerFileRef[] = [];
  const seen = new Set<string>();
  for (const match of source.matchAll(IMAGE_RE)) {
    const id = trackerAttachmentId(match[2]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: match[1].trim() || `file-${id}` });
  }
  return out;
}

function trackerAttachmentId(url: string): string | null {
  const match = /\/attachments\/(\d+)\b/.exec(url);
  return match ? match[1] : null;
}

export function renderTrackerFrames(files: TrackerFileRef[], view?: MarkdownFileView): string {
  return files.map((file) => fileFrame(file.name, `/ajax/v2/attachments/${file.id}`, view)).join('');
}

function fileFrame(name: string, url: string, files: MarkdownFileView | undefined): string {
  const id = trackerAttachmentId(url);
  const safeName = escapeHtml(name.trim() || 'image');
  if (!id) {
    return `<img class="yfm-image" alt="${safeName}" src="${escapeHtml(url)}">`;
  }
  const loaded = files?.loaded?.get(id);
  if (loaded?.mime.startsWith('image/')) {
    return `<img class="yfm-image" alt="${safeName}" src="${escapeHtml(loaded.href)}">`;
  }
  if (loaded) {
    return `<a class="yfm-file-link" href="${escapeHtml(loaded.href)}" download="${safeName}">${safeName}</a>`;
  }
  const label = files?.loading?.has(id) ? 'Загрузка…' : files?.failed?.has(id) ? 'Повторить' : 'Загрузить';
  const disabled = files?.loading?.has(id) ? ' disabled' : '';
  return `<span class="yfm-file"><span class="yfm-file-name">${safeName}</span><button type="button" class="yfm-file-btn" data-load-file="${id}"${disabled}>${label}</button></span>`;
}

let keepSeq = 0;

function inline(text: string, files?: MarkdownFileView): string {
  const kept = new Map<string, string>();
  const keep = (html: string) => {
    const id = `k${keepSeq += 1}`;
    kept.set(id, html);
    return `\u0000${id}\u0000`;
  };
  let src = text.replace(IMAGE_RE, (_all, alt: string, url: string) => keep(fileFrame(alt, url, files)));
  src = replaceColors(src, files, keep);
  src = src.replace(/<u>([^<]*)<\/u>/gi, (_all, inner: string) => keep(`<u>${escapeHtml(inner)}</u>`));
  src = unescapeMarkdown(src);
  let html = escapeHtml(src);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\+\+([^+]+)\+\+/g, '<u>$1</u>');
  html = html.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  html = html.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  html = html.replace(
    /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
  );
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  html = restore(html, kept);
  return html.replace(/\n/g, '<br/>');
}

function restore(html: string, kept: Map<string, string>): string {
  let prev = '';
  let next = html;
  while (next !== prev) {
    prev = next;
    next = next.replace(/\u0000(k\d+)\u0000/g, (all, id: string) => kept.get(id) ?? all);
  }
  return next;
}

function replaceColors(src: string, files: MarkdownFileView | undefined, keep: (html: string) => string): string {
  const re = /\{([a-z]+)\}\(/gi;
  let out = '';
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const match = re.exec(src);
    if (!match) {
      out += src.slice(i);
      break;
    }
    const rawName = match[1].toLowerCase();
    const name = rawName === 'grey' ? 'gray' : rawName;
    if (!COLOR_NAMES.has(rawName)) {
      out += src.slice(i, match.index + 1);
      i = match.index + 1;
      continue;
    }
    let j = match.index + match[0].length;
    let depth = 1;
    let inner = '';
    let closed = false;
    while (j < src.length) {
      const ch = src[j];
      if (ch === '\\' && j + 1 < src.length) {
        inner += src[j] + src[j + 1];
        j += 2;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          j += 1;
          closed = true;
          break;
        }
      }
      inner += ch;
      j += 1;
    }
    if (!closed) {
      out += src.slice(i);
      break;
    }
    out += src.slice(i, match.index);
    out += keep(`<span class="yfm-color-${name}">${inline(inner, files)}</span>`);
    i = j;
  }
  return out;
}

type ListItem = { indent: number; ordered: boolean; text: string; cont: string[] };

function indentWidth(prefix: string): number {
  let width = 0;
  for (const ch of prefix) width += ch === '\t' ? 2 : 1;
  return width;
}

function leadingWidth(line: string): number {
  return indentWidth(/^([ \t]*)/.exec(line)?.[1] || '');
}

function listMarker(line: string): { indent: number; ordered: boolean; text: string } | null {
  const match = /^([ \t]*)([-*]|\d+\.)[ \t]+(.*)$/.exec(line);
  if (!match) return null;
  return { indent: indentWidth(match[1]), ordered: /\d/.test(match[2]), text: match[3] };
}

function dedent(lines: string[]): string {
  let min = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    min = Math.min(min, leadingWidth(line));
  }
  if (!Number.isFinite(min) || min === 0) return lines.join('\n');
  return lines
    .map((line) => {
      if (!line.trim()) return '';
      let left = min;
      let i = 0;
      while (i < line.length && left > 0) {
        const step = line[i] === '\t' ? 2 : 1;
        if (step > left) break;
        left -= step;
        i += 1;
      }
      return line.slice(i);
    })
    .join('\n');
}

function renderList(items: ListItem[], files?: MarkdownFileView): string {
  const index = { i: 0 };
  const chunks: string[] = [];
  while (index.i < items.length) chunks.push(renderListLevel(items, index, items[index.i].indent, files));
  return chunks.join('');
}

function itemHtml(item: ListItem, files?: MarkdownFileView): string {
  if (item.cont.length === 0) return inline(item.text, files);
  return renderMarkdown(`${item.text}\n${dedent(item.cont)}`, files);
}

function renderListLevel(items: ListItem[], index: { i: number }, base: number, files?: MarkdownFileView): string {
  const ordered = items[index.i].ordered;
  const tag = ordered ? 'ol' : 'ul';
  const buf: string[] = [];
  while (index.i < items.length) {
    const item = items[index.i];
    if (item.indent !== base || item.ordered !== ordered) break;
    index.i += 1;
    let nested = '';
    if (index.i < items.length && items[index.i].indent > item.indent) {
      nested = renderListLevel(items, index, items[index.i].indent, files);
    }
    buf.push(`<li>${itemHtml(item, files)}${nested}</li>`);
  }
  return `<${tag}>${buf.join('')}</${tag}>`;
}

const NOTE_OPEN = /^\{%\s*note(?:\s+(info|tip|warning|alert))?(?:\s+"([^"]*)"|\s+'([^']*)')?\s*%}\s*$/i;
const CUT_OPEN = /^\{%\s*cut(?:\s+"([^"]*)"|\s+'([^']*)')?\s*%}\s*$/i;
const BLOCK_OPEN = /^\{%\s*block\b([^%]*)%}\s*$/i;
const NOTE_CLOSE = /^\{%\s*endnote\s*%}\s*$/i;
const CUT_CLOSE = /^\{%\s*endcut\s*%}\s*$/i;
const BLOCK_CLOSE = /^\{%\s*endblock\s*%}\s*$/i;
const HEADING = /^(#{1,6})\s+(.*)$/;
const HR = /^(?:-{3,}|\*{3,}|_{3,})$/;

function splitCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitCells(line);
  return cells.length > 1 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

function isTableHead(lines: string[], index: number): boolean {
  return Boolean(lines[index]?.includes('|') && lines[index + 1] && isTableSeparator(lines[index + 1]));
}

function renderTable(lines: string[], index: { i: number }, files?: MarkdownFileView): string {
  const header = splitCells(lines[index.i]);
  index.i += 2;
  const rows: string[][] = [];
  while (index.i < lines.length && lines[index.i].includes('|') && lines[index.i].trim()) {
    if (isTableSeparator(lines[index.i])) {
      index.i += 1;
      continue;
    }
    rows.push(splitCells(lines[index.i]));
    index.i += 1;
  }
  const cells = (values: string[], tag: 'th' | 'td') =>
    header.map((_, cell) => `<${tag}>${inline(values[cell] || '', files)}</${tag}>`).join('');
  const head = `<thead><tr>${cells(header, 'th')}</tr></thead>`;
  const body = rows.map((row) => `<tr>${cells(row, 'td')}</tr>`).join('');
  return `<table>${head}<tbody>${body}</tbody></table>`;
}

function takeBlock(lines: string[], start: number, close: RegExp, open?: RegExp): { body: string; next: number } {
  const buf: string[] = [];
  let depth = 1;
  let i = start;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (open?.test(trimmed)) depth += 1;
    else if (close.test(trimmed)) {
      depth -= 1;
      if (depth === 0) return { body: buf.join('\n'), next: i + 1 };
    }
    buf.push(lines[i]);
    i += 1;
  }
  return { body: buf.join('\n'), next: i };
}

function blockClass(raw: string): string {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(/([a-z]+)\s*=\s*([a-z0-9-]+)/gi)) attrs[match[1].toLowerCase()] = match[2].toLowerCase();
  const classes = ['yfm-block'];
  const pad = attrs.padding;
  if (pad === 's' || pad === 'm' || pad === 'l') classes.push(`yfm-block-pad-${pad}`);
  const border = attrs.border;
  if (border === 'dashed' || border === 'solid') classes.push(`yfm-block-border-${border}`);
  const size = attrs.bordersize;
  if (size === 's' || size === 'm' || size === 'l') classes.push(`yfm-block-size-${size}`);
  const color = attrs.bordercolor;
  if (color === 'info' || color === 'tip' || color === 'warning' || color === 'alert') classes.push(`yfm-block-${color}`);
  return classes.join(' ');
}

const NOTE_TONE: Record<string, string> = {
  info: 'yfm-note-info',
  tip: 'yfm-note-tip',
  warning: 'yfm-note-warning',
  alert: 'yfm-note-alert',
};

function nextContent(lines: string[], index: number): number {
  let i = index;
  while (i < lines.length && !lines[i].trim()) i += 1;
  return i;
}

function isStructural(line: string): boolean {
  const trimmed = line.trim();
  return (
    line.startsWith('```') ||
    line.startsWith('> ') ||
    HEADING.test(line) ||
    HR.test(trimmed) ||
    Boolean(listMarker(line)) ||
    NOTE_OPEN.test(trimmed) ||
    CUT_OPEN.test(trimmed) ||
    BLOCK_OPEN.test(trimmed) ||
    NOTE_CLOSE.test(trimmed) ||
    CUT_CLOSE.test(trimmed) ||
    BLOCK_CLOSE.test(trimmed)
  );
}

/** Markdown plus the Yandex blocks Tracker stores in descriptions and comments. */
export function renderMarkdown(source: string, files?: MarkdownFileView): string {
  const lines = decodeEntities(source).replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const note = NOTE_OPEN.exec(trimmed);
    if (note) {
      const block = takeBlock(lines, i + 1, NOTE_CLOSE, NOTE_OPEN);
      const tone = NOTE_TONE[(note[1] || 'info').toLowerCase()] || NOTE_TONE.info;
      const title = note[2] || note[3] || '';
      const heading = title ? `<div class="yfm-note-title">${inline(title, files)}</div>` : '';
      out.push(`<aside class="yfm-note ${tone}">${heading}${renderMarkdown(block.body, files)}</aside>`);
      i = block.next;
      continue;
    }
    const frame = BLOCK_OPEN.exec(trimmed);
    if (frame) {
      const block = takeBlock(lines, i + 1, BLOCK_CLOSE, BLOCK_OPEN);
      out.push(`<div class="${blockClass(frame[1] || '')}">${renderMarkdown(block.body, files)}</div>`);
      i = block.next;
      continue;
    }
    const cut = CUT_OPEN.exec(trimmed);
    if (cut) {
      const block = takeBlock(lines, i + 1, CUT_CLOSE, CUT_OPEN);
      const title = cut[1] || cut[2] || 'Подробнее';
      out.push(
        `<details class="yfm-cut"><summary>${inline(title, files)}</summary>${renderMarkdown(block.body, files)}</details>`,
      );
      i = block.next;
      continue;
    }
    if (line.startsWith('```')) {
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(escapeHtml(lines[i]));
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(`<pre><code>${buf.join('\n')}</code></pre>`);
      continue;
    }
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (HR.test(trimmed)) {
      out.push('<hr>');
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2], files)}</h${level}>`);
      i += 1;
      continue;
    }
    if (isTableHead(lines, i)) {
      const cursor = { i };
      out.push(renderTable(lines, cursor, files));
      i = cursor.i;
      continue;
    }
    if (line.startsWith('> ')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        buf.push(inline(lines[i].slice(2), files));
        i += 1;
      }
      out.push(`<blockquote>${buf.join('<br/>')}</blockquote>`);
      continue;
    }
    if (listMarker(line)) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        if (!lines[i].trim()) {
          const next = nextContent(lines, i);
          if (next >= lines.length) break;
          const last = items[items.length - 1];
          const marker = listMarker(lines[next]);
          const continues = Boolean(last && !marker && leadingWidth(lines[next]) > last.indent);
          if (marker || continues) {
            if (continues && last) {
              while (i < next) {
                last.cont.push(lines[i]);
                i += 1;
              }
              continue;
            }
            i = next;
            continue;
          }
          break;
        }
        const marker = listMarker(lines[i]);
        if (marker) {
          items.push({ ...marker, cont: [] });
          i += 1;
          continue;
        }
        const last = items[items.length - 1];
        if (last && leadingWidth(lines[i]) > last.indent) {
          last.cont.push(lines[i]);
          i += 1;
          continue;
        }
        break;
      }
      out.push(renderList(items, files));
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !isStructural(lines[i]) && !isTableHead(lines, i)) {
      buf.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${inline(buf.join('\n'), files)}</p>`);
  }
  return out.join('');
}
