import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, lineIndex, scan } from '../src/html.js';

test('joins text across inline tags and splits it at block tags', () => {
  const { body } = scan('<p>Call <b>(330)</b> 555<span>-0100</span></p><p>today</p>');
  assert.match(body.text, /Call \(330\) 555-0100\s+today/);
});

test('decodes entities', () => {
  assert.equal(decode('A&amp;B &#8209; &#x2011; &unknown;'), 'A&B ‑ ‑ &unknown;');
  assert.equal(decode('&#0; &#x110000;'), '&#0; &#x110000;');
});

test('maps decoded text back to the source position', () => {
  const html = '<p>\n  &nbsp;&nbsp;330-555-0100</p>';
  const { body } = scan(html);
  assert.equal(body.offsetAt(body.text.indexOf('330')), html.indexOf('330'));
});

test('skips scripts, styles and comments', () => {
  const { body } = scan('<style>a{}</style><script>"<p>330-555-0100"</script><!-- 330-555-0100 --><p>hi</p>');
  assert.equal(body.text.trim(), 'hi');
});

test('reads noscript, which visitors without JavaScript see', () => {
  assert.match(scan('<noscript><p>Call 330-555-0100</p></noscript>').body.text, /330-555-0100/);
});

test('reads tel links with any quoting', () => {
  const { links } = scan(`<a class=x href=tel:+13305550100>one</a><A HREF='tel:+1&#51;305550100'>two <i>2</i></A>`);
  assert.deepEqual(links.map((l) => [l.href, l.text]), [['tel:+13305550100', 'one'], ['tel:+13305550100', 'two 2']]);
});

test('survives broken HTML', () => {
  for (const html of ['<', '<a', '<a href="tel:1', '<p>5 < 6</p>', '<!--', '<script>', '</', '<a =x>', '<title>x', '']) scan(html);
  assert.match(scan('<p>5 < 6</p>').body.text, /5 < 6/);
});

test('finds lines and columns', () => {
  const at = lineIndex('ab\ncd\n');
  assert.deepEqual(at(0), { line: 1, column: 1 });
  assert.deepEqual(at(4), { line: 2, column: 2 });
});
