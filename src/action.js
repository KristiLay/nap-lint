// Entry point of the GitHub Action. Inputs arrive as INPUT_* variables.
import { run } from './cli.js';

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] || '').trim();
const args = [input('path') || '.', '--format', 'github'];
for (const name of ['config', 'max-warnings', 'max-pages']) {
  if (input(name)) args.push(`--${name}`, input(name));
}
process.exitCode = await run(args);
