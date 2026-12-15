// Preserve the CLI's native startup path and arguments. Take a read-only
// snapshot so a first save during this session is shown as pending.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exposeSession } from './session.mjs';

const [node, , cli, launcher, ...args] = process.argv;
const bridge = fileURLToPath(new URL('./index.ts', import.meta.url));
const snapshot = spawnSync(launcher, ['list', '--json'], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 << 20 });
let plan = { resources: [] };
if (snapshot.status === 0) {
  try {
    plan = JSON.parse(snapshot.stdout);
  } catch {
    process.stderr.write('Inventory unavailable. Run pi-context doctor.\n');
  }
}
exposeSession(launcher, plan, Object.create(null));
process.argv = [node, cli, '--extension', bridge, ...args];
await import(pathToFileURL(cli).href);
