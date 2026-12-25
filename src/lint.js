import { scan, lineIndex } from './html.js';
import { findPhones, formatPhone, normalizePhone, telProblem } from './phone.js';
import { checkOccurrence, findStreet, formatAddress, parseStreet, sameStreet, sameWords } from './address.js';
import { collectBusinesses, hoursProblems, nodeAddress, nodePhones } from './schema.js';
import { parseConfig } from './config.js';

const RECOMMENDED = ['telephone', 'url', 'geo', 'openingHoursSpecification'];

function parsePage(page) {
  const doc = scan(page.html);
  const businesses = [];
  const broken = [];
  for (const block of doc.jsonld) {
    try {
      for (const node of collectBusinesses(JSON.parse(block.raw))) businesses.push({ node, offset: block.offset });
    } catch (error) {
      broken.push({ offset: block.offset, message: error.message.split('\n')[0] });
    }
  }
  return { ...page, doc, businesses, broken, position: lineIndex(page.html) };
}

function mostCommon(values, keyOf = (v) => v) {
  const counts = new Map();
  for (const value of values) {
    const key = keyOf(value);
    const entry = counts.get(key) || { value, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.value;
}

/** Work out the business details from the site itself: the majority wins. */
function infer(pages) {
  const nodes = pages.flatMap((p) => p.businesses.map((b) => b.node));
  const name = mostCommon(nodes.map((n) => n.name).filter((n) => typeof n === 'string'));
  const schemaPhones = nodes.flatMap(nodePhones);
  const linkPhones = pages.flatMap((p) => p.doc.links.map((l) => l.href)).filter((h) => normalizePhone(h).length >= 7);
  const phone = mostCommon(schemaPhones.length ? schemaPhones : linkPhones, normalizePhone);
  const address = mostCommon(
    nodes.map(nodeAddress).filter((a) => a?.streetAddress),
    (a) => `${parseStreet(a.streetAddress).street.join(' ')}|${parseStreet(a.streetAddress).unit}|${a.postalCode ?? ''}`,
  );
  const details = {};
  if (name) details.name = name;
  if (phone) details.telephone = phone.replace(/^\s*tel:/i, '').trim();
  if (address) details.address = address;
  return details;
}

export function inferConfig(pages) {
  return infer(pages.map(parsePage));
}

function matchLocation(node, locations) {
  const phones = nodePhones(node).map(normalizePhone);
  const address = nodeAddress(node);
  const score = (loc) =>
    (address?.streetAddress && loc.address && sameStreet(address.streetAddress, loc.address.streetAddress) ? 4 : 0) +
    (phones.some((p) => loc.phones.map(normalizePhone).includes(p)) ? 2 : 0) +
    (loc.names.some((n) => sameWords(n, String(node.name ?? ''))) ? 1 : 0);
  return locations.map((loc) => ({ loc, score: score(loc) })).sort((a, b) => b.score - a.score)[0]?.loc;
}

/**
 * Lint a set of pages.
 * @param {{path: string, html: string}[]} inputs
 * @param {object|null} config result of parseConfig/loadConfig; null means "infer it"
 */
export function lint(inputs, config = null) {
  const pages = inputs.map(parsePage);
  const inferred = !config || config.locations.length === 0;
  let settings = config || parseConfig({});
  if (inferred) {
    const details = infer(pages);
    settings = { ...settings, locations: Object.keys(details).length ? parseConfig(details).locations : [] };
  }
  const { locations, former, rules } = settings;
  const findings = [];

  const allowed = new Set([...locations.flatMap((l) => l.phones), ...settings.allowPhones].map(normalizePhone));
  const checkPhones = locations.some((l) => l.phones.length > 0);
  const formerPhones = new Set(former.phones.map(normalizePhone));
  const expectedPhones = [...new Set(locations.flatMap((l) => l.phones).map(normalizePhone))].map(formatPhone).join(' or ');
  // Partial nodes that only point at a full one elsewhere on the site are fine.
  const complete = new Set(
    pages.flatMap((p) => p.businesses).filter((b) => b.node['@id'] && b.node.name && b.node.address).map((b) => b.node['@id']),
  );

  for (const page of pages) {
    const report = (rule, offset, message) => {
      if (rules[rule] === 'off') return;
      findings.push({ rule, level: rules[rule], file: page.path, ...page.position(offset), message });
    };
    const badPhone = (digits, raw, offset, where) => {
      if (formerPhones.has(digits)) report('former-value', offset, `old phone number ${raw} is still in ${where}`);
      else if (checkPhones && !allowed.has(digits)) report('phone-mismatch', offset, `${raw} in ${where} is not the business phone (${expectedPhones})`);
    };

    for (const link of page.doc.links) {
      const problem = telProblem(link.href);
      if (problem) report('tel-format', link.offset, `link "${link.href}" ${problem}`);
      const digits = normalizePhone(link.href);
      if (digits.length < 7) continue;
      const shown = findPhones(link.text);
      if (shown.length && !shown.some((p) => p.digits === digits)) {
        report('tel-text-mismatch', link.offset, `link shows ${shown[0].raw} but dials ${formatPhone(digits)}`);
      }
      badPhone(digits, formatPhone(digits), link.offset, 'a tel: link');
    }

    const texts = [{ kind: 'the page text', mapped: page.doc.body }, ...page.doc.blocks.map((b) => ({ kind: `the ${b.kind}`, mapped: b.mapped }))];
    for (const { kind, mapped } of texts) {
      for (const phone of findPhones(mapped.text)) badPhone(phone.digits, phone.raw, mapped.offsetAt(phone.index), kind);

      for (const street of former.streets) {
        for (const hit of findStreet(mapped.text, street)) {
          report('former-value', mapped.offsetAt(hit.index), `old address "${street}" is still in ${kind}`);
        }
      }
      for (const name of former.names) {
        const words = name.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
        for (const m of mapped.text.matchAll(new RegExp(`(?<![\\p{L}\\d])${words}(?![\\p{L}\\d])`, 'giu'))) {
          report('former-value', mapped.offsetAt(m.index), `old business name "${name}" is still in ${kind}`);
        }
      }

      // An occurrence is fine when it matches any location at that street.
      const hits = new Map();
      for (const { address } of locations) {
        if (!address) continue;
        for (const hit of findStreet(mapped.text, address.streetAddress)) {
          const result = checkOccurrence(mapped.text, hit, address);
          const best = hits.get(hit.index);
          if (!best || result.problems.length < best.problems.length) hits.set(hit.index, { ...result, address });
        }
      }
      for (const [index, { problems, incomplete, address }] of hits) {
        const offset = mapped.offsetAt(index);
        const expected = `expected "${formatAddress(address)}"`;
        if (problems.length) report('address-mismatch', offset, `address in ${kind}: ${problems.join('; ')} (${expected})`);
        else if (incomplete) report('address-incomplete', offset, `address in ${kind}: ${incomplete} (${expected})`);
      }
    }

    for (const { offset, message } of page.broken) report('schema-json', offset, `JSON-LD does not parse, search engines will skip it: ${message}`);

    for (const { node, offset } of page.businesses) {
      const type = [node['@type']].flat().join('/');
      const isReference = complete.has(node['@id']) && !(node.name && node.address);
      if (!isReference) {
        const missing = ['name', 'address'].filter((key) => !node[key]);
        if (missing.length) report('schema-required', offset, `${type} has no ${missing.join(' and no ')}, which Google requires`);
        const wanted = RECOMMENDED.filter((key) => !node[key] && !(key === 'openingHoursSpecification' && node.openingHours));
        if (wanted.length) report('schema-recommended', offset, `${type} has no ${wanted.join(', ')}`);
      }
      for (const problem of hoursProblems(node)) report('schema-hours', offset, `opening hours: ${problem}`);

      const loc = matchLocation(node, locations);
      const phones = nodePhones(node);
      const address = nodeAddress(node);
      for (const phone of phones) {
        if (formerPhones.has(normalizePhone(phone))) report('former-value', offset, `old phone number ${phone} is still in the JSON-LD`);
      }
      const formerStreet = address?.streetAddress && former.streets.find((s) => sameStreet(s, address.streetAddress));
      if (formerStreet) report('former-value', offset, `old address "${formerStreet}" is still in the JSON-LD`);
      if (!loc) continue;

      if (node.name && loc.names.length && !loc.names.some((n) => sameWords(n, node.name))) {
        report('schema-mismatch', offset, `${type} name is "${node.name}", expected "${loc.names[0]}"`);
      }
      const wrong = phones.filter((p) => !allowed.has(normalizePhone(p)) && !formerPhones.has(normalizePhone(p)));
      if (wrong.length && loc.phones.length) report('schema-mismatch', offset, `${type} telephone is "${wrong[0]}", expected "${loc.phones[0]}"`);
      if (address && !address.text && loc.address && !formerStreet) {
        if (address.streetAddress && !sameStreet(address.streetAddress, loc.address.streetAddress)) {
          report('schema-mismatch', offset, `${type} streetAddress is "${address.streetAddress}", expected "${loc.address.streetAddress}"`);
        }
        for (const key of ['addressLocality', 'addressRegion', 'postalCode']) {
          if (address[key] && loc.address[key] && !sameWords(address[key], loc.address[key])) {
            report('schema-mismatch', offset, `${type} ${key} is "${address[key]}", expected "${loc.address[key]}"`);
          }
        }
      }
    }
  }

  if (rules['schema-missing'] !== 'off' && pages.length && !pages.some((p) => p.businesses.length || p.broken.length)) {
    findings.push({
      rule: 'schema-missing', level: rules['schema-missing'], file: pages[0].path, line: 1, column: 1,
      message: 'no page has LocalBusiness JSON-LD, so search engines have to guess the business details',
    });
  }

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return {
    findings,
    pages: pages.length,
    errors: findings.filter((f) => f.level === 'error').length,
    warnings: findings.filter((f) => f.level === 'warn').length,
    business: locations,
    inferred,
  };
}
