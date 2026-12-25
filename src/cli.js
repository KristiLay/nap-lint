import { access, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ConfigError, crawl, inferConfig, lint, loadConfig, readFolder, toGithub, toJson, toText } from './index.js';

const HELP = `nap-lint: check that a business website shows one name, address and phone everywhere

Usage
  nap-lint <folder | file.html | https://site>  [options]

Options
  -c, --config <file>      config file (default: nap-lint.json, optional)
      --init               write a nap-lint.json guessed from the site
  -f, --format <name>      text, json or github (default: text)
      --max-warnings <n>   fail when there are more warnings than this
      --max-pages <n>      page limit when checking a live site (default: 50)
  -h, --help               show this help
  -v, --version            show the version

Exit code: 0 no errors, 1 problems found, 2 could not run`;

const DEFAULT_CONFIG = 'nap-lint.json';

function count(value, name) {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new ConfigError(`${name} must be a whole number`);
  return Number(value);
}

/** Runs the command line. Returns the exit code instead of exiting. */
export async function run(argv, { stdout = process.stdout, stderr = process.stderr, onResult } = {}) {
  const say = (text) => stdout.write(`${text}\n`);
  const fail = (text) => { stderr.write(`nap-lint: ${text}\n`); return 2; };
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        config: { type: 'string', short: 'c' },
        init: { type: 'boolean' },
        format: { type: 'string', short: 'f', default: 'text' },
        'max-warnings': { type: 'string' },
        'max-pages': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
    if (values.help) { say(HELP); return 0; }
    if (values.version) {
      say(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
      return 0;
    }
    if (positionals.length !== 1) return fail(`give one folder, HTML file or web address\n\n${HELP}`);
    const print = { text: toText, json: toJson, github: toGithub }[values.format];
    if (!print) return fail(`unknown format "${values.format}"`);
    const maxWarnings = count(values['max-warnings'], '--max-warnings');
    const maxPages = count(values['max-pages'], '--max-pages') ?? 50;

    const config = await loadConfig(values.config ?? DEFAULT_CONFIG, { optional: values.config === undefined || values.init });
    const [target] = positionals;
    const ignore = config?.ignore ?? [];
    let pages;
    if (/^https?:\/\//i.test(target)) {
      const site = await crawl(target, { maxPages, ignore });
      pages = site.pages;
      if (site.truncated) stderr.write(`nap-lint: stopped at ${maxPages} pages, use --max-pages to check more\n`);
    } else {
      pages = await readFolder(target, ignore);
    }
    if (!pages.length) return fail(`no HTML pages found in ${target}. Build the site first, then point nap-lint at the output folder.`);

    if (values.init) {
      const file = values.config ?? DEFAULT_CONFIG;
      if (await access(file).then(() => true, () => false)) return fail(`${file} already exists`);
      const guess = inferConfig(pages);
      if (!Object.keys(guess).length) return fail('found no business details to put in a config. Write nap-lint.json by hand.');
      await writeFile(file, `${JSON.stringify(guess, null, 2)}\n`);
      say(`Wrote ${file}. Check that every detail in it is right before you rely on it.`);
      return 0;
    }

    const result = lint(pages, config);
    await onResult?.(result);
    say(print(result, { color: Boolean(stdout.isTTY) && !process.env.NO_COLOR }));
    return result.errors > 0 || (maxWarnings !== undefined && result.warnings > maxWarnings) ? 1 : 0;
  } catch (error) {
    if (error instanceof ConfigError || error.code?.startsWith?.('ERR_PARSE_ARGS')) return fail(error.message);
    if (error.code === 'ENOENT') return fail(`${error.path} does not exist`);
    return fail(error.message);
  }
}
