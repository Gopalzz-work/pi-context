import { spawn } from 'bun';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from './fixtures/pi-host.ts';

const exe = resolve(import.meta.dir, '../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
const checkOnly = process.argv[2] === '--check';
if (!checkOnly && (!process.stdin.isTTY || !process.stdout.isTTY)) {
  throw new Error('Use an interactive terminal. --check only verifies the offline launcher.');
}

await withHost(async ({ cwd, agent, env, wire }) => {
  const project = join(cwd, '.pi');
  const sub = join(cwd, 'nested');
  mkdirSync(project);
  mkdirSync(sub);
  mkdirSync(join(agent, 'extensions'));
  const native = '{"lastChangelogVersion":"1.10.0","theme":"light"}';
  const shared = '{"version":1,"resources":{"extension:global:never":{"state":"disabled"}}}';
  writeFileSync(join(agent, 'settings.json'), native);
  writeFileSync(join(project, 'context.json'), shared);
  writeFileSync(join(agent, 'extensions/never.ts'),
    "import { writeFileSync } from 'node:fs'; writeFileSync('started', '1'); export default function() {}");
  const args = [exe, '--no-approve', '--no-session', '--model', 'offline/probe'];
  if (checkOnly) args.push('-p', 'offline');
  else process.stdout.write('Use /context to disable read and the skill default in personal scope. Check /context status. Then exit Pi.\n');
  const child = spawn(args, { cwd: sub, env: { ...env, TERM: process.env.TERM }, stdin: checkOnly ? 'ignore' : 'inherit',
    stdout: 'inherit', stderr: 'inherit' });
  if (await child.exited !== 0) throw new Error('Pi did not exit normally.');
  wire.check();
  if (existsSync(join(sub, 'started'))) throw new Error('Excluded extension ran.');
  if (readFileSync(join(agent, 'settings.json'), 'utf8') !== native ||
      readFileSync(join(project, 'context.json'), 'utf8') !== shared) throw new Error('Unexpected settings change.');
  const file = join(project, 'context.local.json');
  if (checkOnly) {
    if (wire.requests.length !== 1 || existsSync(file)) throw new Error('Incorrect offline request or startup write.');
    process.stdout.write('PASS: loopback check only, not a manual menu test.\n');
    return;
  }
  const saved = existsSync(file) && JSON.parse(readFileSync(file, 'utf8'));
  if (saved?.resources?.['tool:builtin:read']?.state !== 'disabled' || saved?.defaults?.skill?.state !== 'disabled') {
    throw new Error('The personal batch must disable read and the skill default.');
  }
  if (wire.requests.length) throw new Error('Menu interaction sent model requests.');
  process.stdout.write('PASS: personal save, unchanged native and shared settings, no model requests.\n');
});
