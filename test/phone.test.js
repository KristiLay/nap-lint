import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPhones, normalizePhone, telProblem } from '../src/phone.js';

test('treats every common spelling as the same number', () => {
  for (const s of ['(330) 555-0100', '330-555-0100', '330.555.0100', '330 555 0100', '+1 330 555 0100', '1-330-555-0100', '(330)555-0100', '330\u2011555\u20110100']) {
    assert.deepEqual(findPhones(`Call ${s}.`).map((p) => p.digits), ['3305550100'], s);
  }
});

test('finds a phone next to other numbers', () => {
  assert.deepEqual(findPhones('Since 2004 330-555-0100 24/7').map((p) => p.digits), ['3305550100']);
});

test('does not take other numbers for phones', () => {
  for (const s of ['Order 1234-330-555-0100-22', '2026-12-24', '$330,555,010', '44256-0100', '3305550100', 'ISBN 978-3-16-148410-0']) {
    assert.deepEqual(findPhones(s), [], s);
  }
});

test('finds international numbers whole', () => {
  assert.deepEqual(findPhones('Ring +44 20 7946 0958 or +7 330 555 0100').map((p) => p.digits), ['442079460958', '73305550100']);
});

test('drops extensions', () => {
  assert.equal(normalizePhone('tel:+13305550100;ext=12'), '3305550100');
  assert.equal(normalizePhone('330-555-0100 x12'), '3305550100');
});

test('explains bad tel links', () => {
  assert.equal(telProblem('tel:+1-330-555-0100'), null);
  assert.equal(telProblem('tel:+1%20330%20555%200100'), null);
  assert.match(telProblem('tel:3305550100'), /country code/);
  assert.match(telProblem('tel:+1330CLEAN'), /cannot dial/);
  assert.match(telProblem('tel:'), /no phone number/);
});
