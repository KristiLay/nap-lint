// Entry point of the GitHub Action. Inputs arrive as INPUT_* variables.
import { appendFile } from 'node:fs/promises';
import { run } from './cli.js';
import { toMarkdown } from './report.js';

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] || '').trim();
const args = [input('path') || '.', '--format', 'github'];
for (const name of ['config', 'max-warnings', 'max-pages']) {
  if (input(name)) args.push(`--${name}`, input(name));
}
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
process.exitCode = await run(args, {
  onResult: (result) => (summaryFile ? appendFile(summaryFile, toMarkdown(result)) : undefined),
});
