// A small HTML scanner. It does not build a DOM: it pulls out the few things
// the rules need and remembers where each one sits in the source file.

const RAW = new Set(['script', 'style', 'template', 'textarea', 'svg']);
const INLINE = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'em', 'font', 'i', 'kbd', 'mark',
  'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr',
]);
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', shy: '',
  middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', rsquo: '’', lsquo: '‘', rdquo: '”',
  ldquo: '“', hellip: '…', ensp: ' ', emsp: ' ', thinsp: ' ', num: '#', lpar: '(', rpar: ')',
  plus: '+', period: '.', comma: ',', hyphen: '-', dash: '-',
};
const ENTITY = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z][a-zA-Z\d]{1,30}));?/g;

function decodeOne(match, dec, hex, name) {
  if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : match;
  const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
  if (code === 0 || code > 0x10ffff) return match;
  return String.fromCodePoint(code);
}

export function decode(value) {
  return value.replace(ENTITY, decodeOne);
}

/** Text that keeps a map from every character back to the source offset. */
export class MappedText {
  constructor() {
    this.text = '';
    this.map = [];
  }

  add(raw, offset) {
    let last = 0;
    for (const m of raw.matchAll(ENTITY)) {
      this.#push(raw.slice(last, m.index), offset + last, true);
      this.#push(decodeOne(m[0], m[1], m[2], m[3]), offset + m.index, false);
      last = m.index + m[0].length;
    }
    this.#push(raw.slice(last), offset + last, true);
  }

  gap(char, offset) {
    this.#push(char, offset, false);
  }

  #push(text, offset, linear) {
    if (!text) return;
    this.map.push({ at: this.text.length, offset, linear });
    this.text += text;
  }

  offsetAt(position) {
    let lo = 0;
    let hi = this.map.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.map[mid].at <= position) lo = mid;
      else hi = mid - 1;
    }
    const seg = this.map[lo];
    if (!seg) return 0;
    return seg.linear ? seg.offset + (position - seg.at) : seg.offset;
  }
}

function readTag(html, start) {
  // Returns null when "<" does not open a tag.
  const head = /^<(\/?)([a-zA-Z][^\s/>]*)/.exec(html.slice(start, start + 80));
  if (!head) return null;
  let i = start + head[0].length;
  const attrs = {};
  while (i < html.length) {
    while (i < html.length && /[\s/]/.test(html[i])) i++;
    if (i >= html.length || html[i] === '>') break;
    const nameStart = i;
    while (i < html.length && !/[\s=>/]/.test(html[i])) i++;
    if (i === nameStart) { i++; continue; }
    const name = html.slice(nameStart, i).toLowerCase();
    while (i < html.length && /\s/.test(html[i])) i++;
    let value = '';
    let offset = nameStart;
    if (html[i] === '=') {
      i++;
      while (i < html.length && /\s/.test(html[i])) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const end = html.indexOf(quote, i + 1);
        const stop = end === -1 ? html.length : end;
        value = html.slice(i + 1, stop);
        offset = i + 1;
        i = stop + 1;
      } else {
        const valueStart = i;
        while (i < html.length && !/[\s>]/.test(html[i])) i++;
        value = html.slice(valueStart, i);
        offset = valueStart;
      }
    }
    if (!Object.hasOwn(attrs, name)) attrs[name] = { value, offset };
  }
  return { name: head[2].toLowerCase(), closing: head[1] === '/', attrs, end: Math.min(i + 1, html.length) };
}

/**
 * Scan one HTML document.
 * @returns {{body: MappedText, blocks: Array, links: Array, jsonld: Array}}
 */
export function scan(html) {
  const body = new MappedText();
  const blocks = []; // text that lives in attributes and <title>
  const links = []; // <a href="tel:...">
  const jsonld = [];
  let link = null;
  let ignoring = false;
  let i = 0;

  const text = (from, to) => {
    if (to <= from || ignoring) return;
    const raw = html.slice(from, to);
    body.add(raw, from);
    if (link) link.text += decode(raw);
  };
  const block = (kind, attr) => {
    if (ignoring || !attr?.value) return;
    const mapped = new MappedText();
    mapped.add(attr.value, attr.offset);
    blocks.push({ kind, mapped });
  };

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { text(i, html.length); break; }
    text(i, lt);

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      const comment = html.slice(lt + 4, end === -1 ? html.length : end).trim();
      if (comment === 'nap-lint-ignore-start') ignoring = true;
      if (comment === 'nap-lint-ignore-end') ignoring = false;
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    const tag = readTag(html, lt);
    if (!tag) { text(lt, lt + 1); i = lt + 1; continue; }
    i = tag.end;

    if (!INLINE.has(tag.name) && !ignoring) body.gap('\n', lt);

    if (tag.name === 'a') {
      if (link) { links.push(link); link = null; }
      const href = tag.attrs.href;
      if (!tag.closing && !ignoring && href && /^\s*tel:/i.test(href.value)) {
        link = { href: decode(href.value).trim(), offset: href.offset, text: '' };
      }
      continue;
    }
    if (tag.closing) continue;

    if (tag.name === 'meta') {
      const key = (tag.attrs.name?.value || tag.attrs.property?.value || '').toLowerCase();
      if (/^(description|og:description|og:title|og:site_name|twitter:title|twitter:description)$/.test(key)) {
        block(key, tag.attrs.content);
      }
    }
    block('alt', tag.attrs.alt);
    block('aria-label', tag.attrs['aria-label']);

    if (tag.name === 'title' || RAW.has(tag.name)) {
      const close = new RegExp(`</${tag.name}\\s*>`, 'gi');
      close.lastIndex = i;
      const m = close.exec(html);
      const end = m ? m.index : html.length;
      if (tag.name === 'title') block('title', { value: html.slice(i, end), offset: i });
      if (tag.name === 'script' && /^\s*application\/ld\+json/i.test(tag.attrs.type?.value || '') && !ignoring) {
        jsonld.push({ raw: html.slice(i, end), offset: i });
      }
      i = m ? m.index + m[0].length : html.length;
    }
  }
  if (link) links.push(link);
  return { body, blocks, links, jsonld };
}

export function lineIndex(source) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 };
  };
}
