import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'bun';

// Resolve the same Pi installation as the offline tests without installing a second SDK.
const sdk = '@earendil-works/pi-coding-agent';
const pkg = resolve(process.env.PI_TEST_PACKAGE ?? join(homedir(), '.pi/agent/install/releases/1.10.0/node_modules', sdk));
const build = resolve(import.meta.dir, '../build');
mkdirSync(build, { recursive: true });
writeFileSync(join(build, 'pi-types.json'), JSON.stringify({
  compilerOptions: {
    paths: {
      [sdk]: [join(pkg, 'dist/index.d.ts')],
      '@earendil-works/pi-tui': [resolve(pkg, '../pi-tui/dist/index.d.ts')],
    },
    typeRoots: [resolve(pkg, '../../@types')],
  },
}));
const result = spawnSync(['tsc', '-p', resolve(import.meta.dir, '../extension/tsconfig.json')], {
  stdout: 'inherit', stderr: 'inherit',
});
process.exitCode = result.exitCode;
