// Use Pi's SDK CLI entry without the resource filters. Take a read-only
// snapshot so a first save during this session is shown as pending.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exposeSession, guardDirectory, sessionGuard } from './session.mjs';

const [, , sdkPath, launcher, ...args] = process.argv;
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
const sdk = await import(pathToFileURL(sdkPath).href);
if (sdk.VERSION !== '1.10.0') {
  process.stderr.write('pi-context: Unsupported Pi version. Use Pi 1.10.0.\n');
  process.exit(2);
}
guardDirectory(sdk);
await sdk.main(['--extension', bridge, ...args], {
  extensionFactories: [sessionGuard(message => {
    process.stderr.write(`pi-context: ${message}\n`);
    process.exit(2);
  })],
});
