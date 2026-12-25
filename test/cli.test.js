import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { globToRegExp } from '../src/sources.js';
import { schema } from './helpers.js';

const file = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
let dir;

function node(script, args = [], env = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [file(script), ...args], { cwd: dir, env: { ...process.env, ...env } }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
}
const cli = (...args) => node('bin/nap-lint.js', args);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'nap-lint-'));
  await mkdir(join(dir, 'good'));
  await mkdir(join(dir, 'bad/drafts'), { recursive: true });
  await mkdir(join(dir, 'empty'));
  await writeFile(join(dir, 'good/index.html'), `${schema()}<a href="tel:+13305550100">330-555-0100</a>`);
  await writeFile(join(dir, 'bad/index.html'), `${schema()}\n<p>330-555-0199, 100% sure</p>`);
  await writeFile(join(dir, 'bad/drafts/x.html'), '<p>330-555-0177</p>');
});
after(() => rm(dir, { recursive: true, force: true }));

test('exit codes', async () => {
  assert.equal((await cli('good')).code, 0);
  assert.equal((await cli('bad')).code, 1);
  assert.equal((await cli('empty')).code, 2);
  assert.equal((await cli('nowhere')).code, 2);
  assert.equal((await cli()).code, 2);
  assert.equal((await cli('good', '--nope')).code, 2);
  assert.equal((await cli('good', '-c', 'missing.json')).code, 2);
});

test('formats', async () => {
  assert.match((await cli('bad')).stdout, /bad\/index\.html\n\s+2:4\s+error/);
  assert.equal(JSON.parse((await cli('bad', '-f', 'json')).stdout).errors, 2);
  assert.match((await cli('bad', '-f', 'github')).stdout, /^::error file=bad\/index\.html,line=2,col=4,title=nap-lint phone-mismatch::/m);
});

test('--init writes a config that the next run uses', async () => {
  const cwdConfig = join(dir, 'made.json');
  assert.equal((await cli('good', '--init', '-c', 'made.json')).code, 0);
  assert.equal(JSON.parse(await readFile(cwdConfig, 'utf8')).telephone, '+1-330-555-0100');
  assert.equal((await cli('good', '--init', '-c', 'made.json')).code, 2);
  assert.match((await cli('good', '-c', 'made.json')).stdout, /^Business: Lakeview/);
});

test('ignore and --max-warnings', async () => {
  await writeFile(join(dir, 'c.json'), JSON.stringify({ ignore: ['drafts/**'], rules: { 'phone-mismatch': 'warn' } }));
  assert.equal((await cli('bad', '-c', 'c.json')).code, 0);
  assert.match((await cli('bad', '-c', 'c.json')).stdout, /1 page checked: 0 errors, 1 warning$/m);
  assert.equal((await cli('bad', '-c', 'c.json', '--max-warnings', '0')).code, 1);
});

test('the action reads its inputs', async () => {
  const result = await node('src/action.js', [], { INPUT_PATH: 'bad', 'INPUT_MAX-WARNINGS': '3', GITHUB_STEP_SUMMARY: join(dir, 'summary.md') });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /::error file=bad/);
  assert.match(await readFile(join(dir, 'summary.md'), 'utf8'), /2 pages checked: 2 errors[^]*\| bad\/index\.html:2 \| ❌/);
});

test('globs', () => {
  assert.ok(globToRegExp('drafts/**').test('drafts/a/b.html'));
  assert.ok(globToRegExp('**/x.html').test('x.html'));
  assert.ok(!globToRegExp('*.html').test('a/b.html'));
});

test('checks a live site through its sitemap and links', async () => {
  const pages = {
    '/': `${schema()}<a href="/about">About</a><a href="https://elsewhere.test/">x</a><a href="/logo.png">logo</a>`,
    '/about': '<p>330-555-0199</p>',
    '/hidden': '<p>330-555-0188</p>',
  };
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    if (req.url === '/sitemap.xml') return res.end(`<urlset><url><loc>http://localhost:${server.address().port}/hidden</loc></url></urlset>`);
    if (!pages[req.url]) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(pages[req.url]);
  });
  await new Promise((done) => server.listen(0, 'localhost', done));
  const root = `http://localhost:${server.address().port}`;
  try {
    const all = JSON.parse((await cli(root, '-f', 'json')).stdout);
    assert.equal(all.pages, 3);
    assert.deepEqual(all.findings.map((f) => f.file).sort(), [`${root}/about`, `${root}/hidden`]);
    assert.deepEqual(asked.sort(), ['/', '/about', '/hidden', '/sitemap.xml']);
    const capped = await cli(root, '--max-pages', '1', '-f', 'json');
    assert.equal(JSON.parse(capped.stdout).pages, 1);
    assert.match(capped.stderr, /stopped at 1 pages/);
  } finally {
    server.close();
  }
});
