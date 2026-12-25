import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lint, inferConfig, parseConfig, toMarkdown } from '../src/index.js';
import { BUSINESS, check, rules, schema } from './helpers.js';

const GOOD = `<title>Lakeview</title>${schema()}
<p>120 North Main Street, Ste. 4, Medina, OH 44256</p>
<a href="tel:+13305550100">(330) 555-0100</a>`;

test('a consistent page passes, however the details are spelled', () => {
  assert.deepEqual(check(GOOD).findings, []);
});

test('a wrong number in text is reported where it stands', () => {
  const [f] = check('<p>\nCall 330-555-0199</p>').findings;
  assert.deepEqual([f.rule, f.level, f.line, f.column], ['phone-mismatch', 'error', 2, 6]);
});

test('a wrong number in the title or meta description is reported', () => {
  assert.deepEqual(rules(check('<title>Call 330-555-0199</title><meta name="description" content="330-555-0198">')), ['phone-mismatch', 'phone-mismatch']);
});

test('a link that shows one number and dials another is reported', () => {
  const found = rules(check('<a href="tel:+13305550199">330-555-0100</a>'));
  assert.ok(found.includes('tel-text-mismatch') && found.includes('phone-mismatch'));
});

test('other numbers can be allowed or fenced off', () => {
  assert.deepEqual(rules(check('<p>OSHA: 800-321-6742</p>', { ...BUSINESS, allow: { telephone: '800-321-6742' } })), []);
  assert.deepEqual(rules(check('<!-- nap-lint-ignore-start --><p>800-321-6742</p><!-- nap-lint-ignore-end --><p>800-321-6743</p>')), ['phone-mismatch']);
});

test('address: wrong unit, ZIP, city and street type', () => {
  const cases = {
    '120 N Main St, Suite 5, Medina, OH 44256': /unit is "5"/,
    '120 N Main St, Suite 4, Medina, OH 44212': /ZIP code is 44212/,
    '120 N Main St, Suite 4, Akron, OH 44256': /city is not "Medina"/,
    '120 N Main Ave, Suite 4, Medina, OH 44256': /street type is "Ave"/,
  };
  for (const [text, message] of Object.entries(cases)) {
    const { findings } = check(`<p>${text}</p>`);
    assert.deepEqual(findings.map((f) => f.rule), ['address-mismatch'], text);
    assert.match(findings[0].message, message);
  }
});

test('address: Canadian postal codes', () => {
  const config = { address: { streetAddress: '88 King St W, Unit 5', addressLocality: 'Toronto', addressRegion: 'ON', postalCode: 'M5H 1A1' } };
  assert.deepEqual(rules(check('<p>88 King Street West, #5, Toronto, ON m5h1a1</p>', config)), []);
  assert.match(check('<p>88 King St W, Unit 5, Toronto, ON M5H 1A7</p>', config).findings[0].message, /postal code is M5H 1A7/);
});

test('address: a missing unit is only a warning', () => {
  const [f] = check('<p>120 N Main St<br>Medina, OH 44256</p>').findings;
  assert.deepEqual([f.rule, f.level], ['address-incomplete', 'warn']);
});

test('address: unrelated text after the street is not a unit', () => {
  assert.deepEqual(rules(check('<p>Visit 120 N Main St.</p><p>Suite of services</p>')), ['address-incomplete']);
});

test('old details are found after a move or a rename', () => {
  const config = { ...BUSINESS, former: { name: 'Lake Cleaners', telephone: '330-555-0111', address: '9 Oak Ct, Apt 2' } };
  const { findings } = check(`<p>Lake  Cleaners, 9 Oak Court, 330-555-0111</p>${schema({ telephone: '330-555-0111', address: { streetAddress: '9 Oak Ct Apt 2' } })}`, config);
  assert.deepEqual(new Set(findings.map((f) => f.rule)), new Set(['former-value']));
  assert.equal(findings.length, 5);
});

test('several locations: each page may use either', () => {
  const second = { name: BUSINESS.name, telephone: '440-555-0177', address: { streetAddress: '7 Elm Rd', addressLocality: 'Parma', addressRegion: 'OH', postalCode: '44129' } };
  const config = { locations: [BUSINESS, second] };
  const ok = `<p>7 Elm Road, Parma, OH 44129, 440-555-0177</p>${schema({ telephone: second.telephone, address: second.address })}`;
  assert.deepEqual(check({ 'a.html': GOOD, 'b.html': ok }, config).findings, []);
  assert.deepEqual(rules(check('<p>7 Elm Rd, Parma, OH 44130</p>', config)), ['address-mismatch']);
});

test('JSON-LD: broken JSON, missing fields, wrong values, bad hours', () => {
  assert.deepEqual(rules(check('<script type="application/ld+json">{"@type": "Plumber",}</script>')), ['schema-json']);
  assert.deepEqual(rules(check('<script type="application/ld+json">{"@type":"Plumber","name":"Lakeview Cleaning Co"}</script>')), ['schema-required']);
  assert.deepEqual(rules(check(schema({ name: 'Other' }))), ['schema-mismatch']);
  assert.deepEqual(rules(check(schema({ telephone: '330-555-0199' }))), ['schema-mismatch']);
  assert.deepEqual(rules(check(schema({ address: { ...BUSINESS.address, postalCode: '44212' } }))), ['schema-mismatch']);
  const hours = (spec) => rules(check(schema({ openingHoursSpecification: spec })));
  assert.deepEqual(hours({ dayOfWeek: ['Monday', 'https://schema.org/Friday'], opens: '08:00', closes: '17:00' }), []);
  assert.deepEqual(hours({ dayOfWeek: 'Mon', opens: '8am', closes: '17:00' }), ['schema-hours', 'schema-hours']);
});

test('JSON-LD: finds the business inside @graph and nested nodes', () => {
  const graph = { '@graph': [{ '@type': 'Service', provider: { '@type': ['Thing', 'schema:Plumber'], name: 'X', address: 'Y' } }] };
  assert.deepEqual(rules(check(`<script type="application/ld+json">${JSON.stringify(graph)}</script>`)), ['schema-mismatch']);
});

test('JSON-LD: a partial node may point at the full one by @id', () => {
  const partial = '<script type="application/ld+json">{"@type":"LocalBusiness","@id":"#biz","name":"Lakeview Cleaning Co"}</script>';
  assert.deepEqual(rules(check({ 'a.html': schema({ '@id': '#biz' }), 'b.html': partial })), []);
  assert.deepEqual(rules(check({ 'b.html': partial })), ['schema-required']);
});

test('without a config the majority on the site wins', () => {
  const pages = [1, 2, 3].map((n) => ({ path: `${n}.html`, html: GOOD }));
  pages.push({ path: 'old.html', html: schema({ telephone: '330-555-0199' }) });
  const result = lint(pages);
  assert.equal(result.inferred, true);
  assert.deepEqual(result.findings.map((f) => [f.file, f.rule]), [['old.html', 'schema-mismatch']]);
  assert.deepEqual(inferConfig(pages).telephone, BUSINESS.telephone);
});

test('a config with only settings still guesses the business', () => {
  const pages = [{ path: 'a.html', html: `${GOOD}<p>330-555-0199</p>` }];
  assert.deepEqual(rules(lint(pages, parseConfig({ rules: { 'phone-mismatch': 'warn' } }))), ['phone-mismatch']);
  assert.equal(lint(pages, parseConfig({ rules: { 'phone-mismatch': 'warn' } })).errors, 0);
});

test('a site without LocalBusiness data gets one warning', () => {
  const result = lint([{ path: 'a.html', html: '<p>hi</p>' }, { path: 'b.html', html: '' }]);
  assert.deepEqual(rules(result), ['schema-missing']);
});

test('config mistakes are explained', () => {
  assert.throws(() => parseConfig({ phone: '1' }), /unknown key "phone"/);
  assert.throws(() => parseConfig({ rules: { nope: 'off' } }), /unknown rule "nope"/);
  assert.throws(() => parseConfig({ rules: { 'tel-format': 'loud' } }), /must be "off"/);
  assert.throws(() => parseConfig({ name: 'x', address: {} }), /streetAddress/);
  assert.throws(() => parseConfig([]), /JSON object/);
});

test('the summary table cannot be broken by page content', () => {
  const result = check(schema({ name: 'A | B <img src=x> [x](y)' }));
  const row = toMarkdown(result).split('\n').find((l) => l.includes('A \\|'));
  assert.ok(row && !/(?<!\\)<img/.test(row) && !/(?<!\\)\[x/.test(row));
  assert.equal(row.match(/(?<!\\)\|/g).length, 4);
});
