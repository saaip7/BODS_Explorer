export interface SourceRef {
  document: string;
  version: number;
  id: number;
  parent: number;
  ordinal: number;
  tag: string;
  start: number;
  openEnd: number;
  end: number;
}

interface Span { start: number; end: number; element: number }

// Parent and element-only ordinal encode a path without copying the ancestor
// array for every tag. JavaScript string indices are UTF-16 editor offsets.
export function scanSource(text: string, document: string, version: number) {
  const refs: SourceRef[] = [];
  const spans: Span[] = [];
  const stack: SourceRef[] = [];
  const counts: number[] = [];
  function invalid(): never { throw new Error('Invalid XML structure.'); }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) invalid();
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf('<', cursor);
    const parent = stack.at(-1);
    const end = start < 0 ? text.length : start;
    if (text.slice(cursor, end).trim()) {
      if (!parent) invalid();
      spans.push({ start: cursor, end, element: parent.id });
    }
    if (start < 0) break;
    const terminator = text.startsWith('<!--', start) ? '-->' : text.startsWith('<![CDATA[', start)
      ? ']]>' : text.startsWith('<?', start) ? '?>' : undefined;
    if (terminator) {
      const close = text.indexOf(terminator, start + (terminator === '-->' ? 4 : terminator === ']]>' ? 9 : 2));
      if (close < 0) invalid();
      cursor = close + terminator.length;
      if (terminator === ']]>' && parent) spans.push({ start, end: cursor, element: parent.id });
      continue;
    }
    if (text.startsWith('<!', start)) invalid();
    const closing = text[start + 1] === '/';
    const first = start + (closing ? 2 : 1);
    cursor = first;
    while (cursor < text.length && !/[\s/>]/.test(text[cursor]!)) cursor++;
    const tag = text.slice(first, cursor);
    if (!tag) invalid();
    while (cursor < text.length && text[cursor] !== '>') {
      const char = text[cursor++]!;
      if (char === '<') invalid();
      if (char === '"' || char === "'") {
        const close = text.indexOf(char, cursor);
        if (close < 0) invalid();
        cursor = close + 1;
      }
    }
    if (cursor >= text.length) invalid();
    cursor++;
    if (closing) {
      if (!parent || parent.tag !== tag) invalid();
      parent.end = cursor;
      stack.pop();
      counts.pop();
      spans.push({ start, end: cursor, element: parent.id });
      continue;
    }
    if (!parent && refs.length) invalid();
    const ordinal = counts.at(-1) ?? 0;
    if (parent) counts[counts.length - 1] = ordinal + 1;
    const ref = { document, version, id: refs.length, parent: parent?.id ?? -1, ordinal, tag, start, openEnd: cursor, end: cursor };
    refs.push(ref);
    spans.push({ start, end: cursor, element: ref.id });
    if (text[cursor - 2] !== '/') {
      stack.push(ref);
      counts.push(0);
    }
  }
  if (stack.length || !refs.length) invalid();

  function at(offset: number) {
    let low = 0;
    let high = spans.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const span = spans[mid]!;
      if (offset < span.start) high = mid;
      else if (offset >= span.end) low = mid + 1;
      else return refs[span.element];
    }
    return undefined;
  }
  return { refs, at };
}
