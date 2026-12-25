// Address checks. "123 N. Main Street, Suite 4" and "123 North Main St #4" are
// the same place; "123 Main St, Suite 5" is not. Tuned for US and
// Canadian addresses.

const WORDS = {
  street: 'st', str: 'st', avenue: 'ave', av: 'ave', lane: 'ln', court: 'ct', drive: 'dr', road: 'rd',
  boulevard: 'blvd', parkway: 'pkwy', place: 'pl', highway: 'hwy', circle: 'cir', terrace: 'ter',
  trail: 'trl', square: 'sq', plaza: 'plz', turnpike: 'tpke', expressway: 'expy', crossing: 'xing',
  north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw',
  suite: 'unit', ste: 'unit', apt: 'unit', apartment: 'unit', '#': 'unit', rm: 'unit', room: 'unit',
};
const SUFFIXES = new Set(['st', 'ave', 'ln', 'ct', 'dr', 'rd', 'blvd', 'pkwy', 'pl', 'hwy', 'cir', 'ter', 'trl', 'sq', 'plz', 'tpke', 'expy', 'xing', 'way', 'loop']);
const POSTAL_CODES = [
  { label: 'ZIP code', shape: /^\d{5}(-\d{4})?$/, find: /(?<!\d)\d{5}(?:-\d{4})?(?!\d)/, key: (v) => v.slice(0, 5) },
  { label: 'postal code', shape: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, find: /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i, key: (v) => v.replace(/\s/g, '').toUpperCase() },
];
const TOKEN = /#|[\p{L}\d]+(?:['’][\p{L}]+)?/gu;

export function tokenize(text) {
  return [...text.matchAll(TOKEN)].map((m) => {
    const word = m[0].toLowerCase().replace(/[’']/g, '');
    return { word: Object.hasOwn(WORDS, word) ? WORDS[word] : word, index: m.index, end: m.index + m[0].length };
  });
}

/** Split "123 N Main St, Suite 4" into its street words and its unit. */
export function parseStreet(value) {
  const words = tokenize(String(value)).map((t) => t.word);
  const at = words.indexOf('unit', 1);
  const collapsed = words.filter((w, i) => !(w === 'unit' && words[i - 1] === 'unit'));
  if (at === -1) return { street: words, unit: '' };
  const cut = collapsed.indexOf('unit', 1);
  return { street: collapsed.slice(0, cut), unit: collapsed.slice(cut + 1).join(' ') };
}

export function sameStreet(a, b) {
  const x = parseStreet(a);
  const y = parseStreet(b);
  return x.street.join(' ') === y.street.join(' ') && x.unit === y.unit;
}

export function sameWords(a, b) {
  return tokenize(String(a)).map((t) => t.word).join(' ') === tokenize(String(b)).map((t) => t.word).join(' ');
}

/** Every place in the text that starts with this street, suffix ignored. */
export function findStreet(text, streetAddress) {
  const { street } = parseStreet(streetAddress);
  if (street.length < 2 || !/^\d/.test(street[0])) return [];
  const last = street.at(-1);
  const core = street.length > 2 && SUFFIXES.has(last) ? street.slice(0, -1) : street;
  const tokens = tokenize(text);
  const hits = [];
  for (let i = 0; i + core.length <= tokens.length; i++) {
    if (!core.every((word, k) => tokens[i + k].word === word)) continue;
    hits.push({ tokens, start: i, next: i + core.length, core, index: tokens[i].index });
  }
  return hits;
}

/** Compare one occurrence in the page text with the expected address. */
export function checkOccurrence(text, hit, address) {
  const problems = [];
  let incomplete = null;
  const expected = parseStreet(address.streetAddress);
  const { tokens } = hit;
  let k = hit.next;

  const suffix = expected.street.length > hit.core.length ? expected.street.at(-1) : '';
  if (suffix && tokens[k] && SUFFIXES.has(tokens[k].word)) {
    if (tokens[k].word !== suffix) problems.push(`street type is "${text.slice(tokens[k].index, tokens[k].end)}"`);
    k++;
  }
  while (tokens[k]?.word === 'unit' && tokens[k + 1]?.word === 'unit') k++;
  let unit = '';
  if (tokens[k]?.word === 'unit' && /\d|^[a-z]$/.test(tokens[k + 1]?.word ?? '')) {
    unit = tokens[k + 1].word;
    k += 2;
  }
  const wanted = expected.unit.split(' ')[0];
  if (unit && unit !== wanted) {
    problems.push(wanted ? `unit is "${unit}", expected "${wanted}"` : `unit "${unit}" is not part of the address`);
  } else if (!unit && wanted) {
    incomplete = `unit "${wanted}" is missing`;
  }

  const code = POSTAL_CODES.find((c) => c.shape.test(address.postalCode || ''));
  if (code) {
    const from = tokens[Math.min(k, tokens.length) - 1].end;
    const tail = text.slice(from, from + 90);
    const found = code.find.exec(tail);
    if (found) {
      if (code.key(found[0]) !== code.key(address.postalCode)) problems.push(`${code.label} is ${found[0]}, expected ${address.postalCode}`);
      const between = ` ${tokenize(tail.slice(0, found.index)).map((t) => t.word).join(' ')} `;
      const city = tokenize(address.addressLocality || '').map((t) => t.word).join(' ');
      if (city && !between.includes(` ${city} `)) problems.push(`city is not "${address.addressLocality}"`);
    }
  }
  return { problems, incomplete };
}

export function formatAddress(a) {
  return [a.streetAddress, a.addressLocality, [a.addressRegion, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
