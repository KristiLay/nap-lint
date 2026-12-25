import { formatAddress } from './address.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function summary(result) {
  return `${plural(result.pages, 'page')} checked: ${plural(result.errors, 'error')}, ${plural(result.warnings, 'warning')}`;
}

export function describeBusiness(result) {
  if (!result.business.length) return 'No business details found on the site and no config file, so only format checks ran.';
  const lines = result.business.map((l) => [l.names[0], l.phones.join(' / '), l.address && formatAddress(l.address)].filter(Boolean).join(' | '));
  return `${result.inferred ? 'Business (guessed from the site)' : 'Business'}: ${lines.join('; ')}`;
}

export function toText(result, { color = false } = {}) {
  const paint = (code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const out = [describeBusiness(result), ''];
  let file = null;
  for (const f of result.findings) {
    if (f.file !== file) {
      if (file !== null) out.push('');
      out.push(paint(4, f.file));
      file = f.file;
    }
    const level = f.level === 'error' ? paint(31, 'error') : paint(33, 'warn ');
    out.push(`  ${`${f.line}:${f.column}`.padEnd(9)} ${level}  ${f.message}  ${paint(2, f.rule)}`);
  }
  if (file !== null) out.push('');
  out.push(summary(result));
  return out.join('\n');
}

const escapeData = (s) => String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProp = (s) => escapeData(s).replaceAll(':', '%3A').replaceAll(',', '%2C');

export function toGithub(result) {
  const lines = result.findings.map((f) => {
    const level = f.level === 'error' ? 'error' : 'warning';
    return `::${level} file=${escapeProp(f.file)},line=${f.line},col=${f.column},title=${escapeProp(`nap-lint ${f.rule}`)}::${escapeData(f.message)}`;
  });
  return [...lines, describeBusiness(result), summary(result)].join('\n');
}

export function toJson(result) {
  return JSON.stringify(result, null, 2);
}

const cell = (s) => String(s).replace(/[\\`*_[\]<>|]/g, '\\$&').replace(/\s+/g, ' ');

/** A table for the job summary page of GitHub Actions. */
export function toMarkdown(result, { limit = 100 } = {}) {
  const out = ['### nap-lint', '', cell(summary(result)), '', cell(describeBusiness(result))];
  if (result.findings.length) {
    out.push('', '| Where | Problem | Rule |', '| --- | --- | --- |');
    for (const f of result.findings.slice(0, limit)) {
      out.push(`| ${cell(`${f.file}:${f.line}`)} | ${f.level === 'error' ? '❌' : '⚠️'} ${cell(f.message)} | ${cell(f.rule)} |`);
    }
    if (result.findings.length > limit) out.push('', `And ${result.findings.length - limit} more, see the log.`);
  }
  return `${out.join('\n')}\n`;
}
