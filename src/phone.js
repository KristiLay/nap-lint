// Phone numbers are compared as digits. North American numbers may be written
// with or without the leading 1; every other number needs its + country code.

const SEP = '[\\s.\\-\\u2010-\\u2015\\u00a0]';
const NANP = new RegExp(
  `(?<![\\d+])(?<!\\d[.\\-])(?<!\\+\\d{1,3}${SEP})(?:\\+?1${SEP}{0,2})?(?:\\([2-9]\\d{2}\\)${SEP}{0,2}|[2-9]\\d{2}${SEP}{1,2})[2-9]\\d{2}${SEP}{1,2}\\d{4}(?![.\\-]?\\d)`,
  'g',
);
const INTERNATIONAL = /(?<![\d+])\+(?!1[\s.\-(])[2-9]\d{0,2}[\s.\-()\u2010-\u2015\u00a0\d]{6,18}\d(?!\d)/g;

export function normalizePhone(value) {
  const main = String(value).replace(/^\s*tel:/i, '').split(/;|,|\bext\.?|\bx(?=\s*\d)/i)[0];
  const digits = main.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

export function findPhones(text) {
  const found = [];
  for (const pattern of [NANP, INTERNATIONAL]) {
    for (const m of text.matchAll(pattern)) {
      found.push({ raw: m[0].trim(), index: m.index, digits: normalizePhone(m[0]) });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

export function formatPhone(digits) {
  return digits.length === 10
    ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
    : `+${digits}`;
}

/** Problem with how a tel: link is written, or null. */
export function telProblem(href) {
  const value = href.replace(/^\s*tel:/i, '').trim();
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { /* keep as written */ }
  const main = decoded.split(/[;,]/)[0];
  if (!/\d/.test(main)) return 'has no phone number in it';
  if (/[^\d+().\-\s]/.test(main)) return 'has characters that a phone cannot dial';
  if (!main.trim().startsWith('+')) return 'has no country code, so it can fail for callers abroad';
  return null;
}
