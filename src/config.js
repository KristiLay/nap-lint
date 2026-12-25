import { readFile } from 'node:fs/promises';

export const RULES = {
  'phone-mismatch': 'error',
  'tel-text-mismatch': 'error',
  'tel-format': 'warn',
  'address-mismatch': 'error',
  'address-incomplete': 'warn',
  'former-value': 'error',
  'schema-json': 'error',
  'schema-missing': 'warn',
  'schema-required': 'error',
  'schema-mismatch': 'error',
  'schema-hours': 'warn',
  'schema-recommended': 'off',
};

const KEYS = new Set(['$schema', 'name', 'telephone', 'address', 'locations', 'former', 'allow', 'ignore', 'rules']);
const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

export class ConfigError extends Error {}

function strings(value, where) {
  const items = list(value);
  if (!items.every((v) => typeof v === 'string' && v.trim())) throw new ConfigError(`${where} must be a string or a list of strings`);
  return items;
}

function location(raw, where) {
  if (!raw || typeof raw !== 'object') throw new ConfigError(`${where} must be an object`);
  const address = raw.address;
  if (address !== undefined && (typeof address !== 'object' || typeof address.streetAddress !== 'string')) {
    throw new ConfigError(`${where}address needs a "streetAddress"`);
  }
  return { names: strings(raw.name, `${where}name`), phones: strings(raw.telephone, `${where}telephone`), address: address || null };
}

export function parseConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError('the config must be a JSON object');
  for (const key of Object.keys(raw)) {
    if (!KEYS.has(key)) throw new ConfigError(`unknown key "${key}"`);
  }
  const rules = { ...RULES };
  for (const [rule, level] of Object.entries(raw.rules || {})) {
    if (!Object.hasOwn(RULES, rule)) throw new ConfigError(`unknown rule "${rule}"`);
    if (!['off', 'warn', 'error'].includes(level)) throw new ConfigError(`rule "${rule}" must be "off", "warn" or "error"`);
    rules[rule] = level;
  }
  const single = raw.name !== undefined || raw.telephone !== undefined || raw.address !== undefined;
  const locations = raw.locations !== undefined
    ? list(raw.locations).map((l, i) => location(l, `locations[${i}].`))
    : single ? [location(raw, '')] : [];
  return {
    locations,
    former: {
      names: strings(raw.former?.name, 'former.name'),
      phones: strings(raw.former?.telephone, 'former.telephone'),
      streets: strings(raw.former?.address, 'former.address'),
    },
    allowPhones: strings(raw.allow?.telephone, 'allow.telephone'),
    ignore: strings(raw.ignore, 'ignore'),
    rules,
  };
}

export async function loadConfig(path, { optional = false } = {}) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw new ConfigError(`cannot read ${path}: ${error.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${path} is not valid JSON: ${error.message}`);
  }
  return parseConfig(raw);
}
