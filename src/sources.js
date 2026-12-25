import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git']);

/** Turn a glob such as "drafts/**" or "*.html" into a RegExp. */
export function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith('**/', i)) { out += '(?:.*/)?'; i += 2; }
    else if (glob.startsWith('**', i)) { out += '.*'; i += 1; }
    else if (glob[i] === '*') out += '[^/]*';
    else if (glob[i] === '?') out += '[^/]';
    else out += glob[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

export async function readFolder(root, ignore = []) {
  const patterns = ignore.map(globToRegExp);
  const info = await stat(root);
  if (info.isFile()) return [{ path: root.split(sep).join('/'), html: await readFile(root, 'utf8') }];
  const pages = [];
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).split(sep).join('/');
      if (patterns.some((p) => p.test(rel))) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(full);
      } else if (/\.html?$/i.test(entry.name)) {
        pages.push({ path: join(root, rel).split(sep).join('/'), html: await readFile(full, 'utf8') });
      }
    }
  };
  await walk(root);
  return pages;
}

const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replaceAll('&amp;', '&'));

/** Fetch a live site: the start page, its sitemap, then same-site links. */
export async function crawl(start, { maxPages = 50, ignore = [], fetchImpl = fetch } = {}) {
  const patterns = ignore.map(globToRegExp);
  const get = async (url) => {
    try {
      const response = await fetchImpl(url, {
        headers: { 'user-agent': 'nap-lint (+https://github.com/KristiLay/nap-lint)' },
        signal: AbortSignal.timeout(15_000),
      });
      return { ok: response.ok, status: response.status, url: response.url || String(url), type: response.headers.get('content-type') || '', body: await response.text() };
    } catch (error) {
      return { ok: false, status: 0, url: String(url), type: '', body: '', error: error.cause?.message || error.message };
    }
  };

  const first = await get(start);
  if (!first.ok) throw new Error(`cannot load ${start}: ${first.error || `HTTP ${first.status}`}`);
  const origin = new URL(first.url).origin;
  const seen = new Set();
  const queue = [];
  const enqueue = (raw, base) => {
    let url;
    try { url = new URL(raw, base); } catch { return; }
    url.hash = '';
    if (url.origin !== origin || seen.has(url.href)) return;
    if (/\.(?!html?$)[a-z\d]{2,5}$/i.test(url.pathname) || patterns.some((p) => p.test(url.pathname.slice(1)))) return;
    seen.add(url.href);
    queue.push(url.href);
  };

  const pages = [];
  const accept = (result) => {
    if (!result.ok || !/html/i.test(result.type)) return;
    pages.push({ path: result.url, html: result.body });
    for (const m of result.body.matchAll(/<a\s[^>]*?href\s*=\s*["']([^"'#]+)/gi)) enqueue(m[1], result.url);
  };
  seen.add(new URL(first.url).href);

  const sitemap = await get(`${origin}/sitemap.xml`);
  if (sitemap.ok && /<(urlset|sitemapindex)/i.test(sitemap.body)) {
    const entries = locs(sitemap.body);
    if (/<sitemapindex/i.test(sitemap.body)) {
      for (const child of entries.slice(0, 10)) {
        const nested = await get(child);
        if (nested.ok) locs(nested.body).forEach((l) => enqueue(l, origin));
      }
    } else entries.forEach((l) => enqueue(l, origin));
  }
  accept(first);
  while (queue.length && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(4, maxPages - pages.length));
    (await Promise.all(batch.map(get))).forEach(accept);
  }
  return { pages, truncated: queue.length > 0 };
}
