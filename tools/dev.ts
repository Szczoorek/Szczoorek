/** Development mode: rebuilds the client on change and restarts the server when engine or datapack files change. */
import { spawn, type ChildProcess } from 'node:child_process';
import { watch } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildClient } from './build-client.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
await buildClient(true);
let child: ChildProcess | null = null, timer: NodeJS.Timeout | undefined;
const start = () => { child = spawn(process.execPath, ['server/main.ts', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' }); };
const restart = (what: string) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`\n${what} changed, restarting the server...`);
    if (!child || child.exitCode !== null) return start();
    child.once('exit', start); child.kill('SIGTERM');
  }, 250);
};
for (const dir of ['engine', 'server', 'shared', 'data']) watch(`${root}${dir}`, { recursive: true }, (_e, f) => { if (f && /\.(ts|js|yml)$/.test(f)) restart(`${dir}/${f}`); });
start();
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { child?.once('exit', () => process.exit(0)); child?.kill('SIGTERM'); if (!child || child.exitCode !== null) process.exit(0); });
