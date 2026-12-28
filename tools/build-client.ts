/** Bundles the browser client into dist/web. */
import { build, context, type BuildOptions } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), out = `${root}dist/web`;
export const clientOptions = (dev = false): BuildOptions => ({
  absWorkingDir: root,
  entryPoints: { app: 'client/src/main.ts', style: 'client/style.css', gallery: 'client/src/gallery.ts' },
  outdir: out, bundle: true, format: 'esm', target: 'es2022', minify: !dev, sourcemap: dev, splitting: true, legalComments: 'linked',
  chunkNames: 'chunk-[hash]', assetNames: 'fonts/[name]', loader: { '.woff2': 'file', '.woff': 'empty' }, logLevel: 'warning',
});
export async function buildClient(watch = false) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(`${root}client/public`, out, { recursive: true });
  if (watch) { const c = await context(clientOptions(true)); await c.watch(); return c; }
  await build(clientOptions());
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = performance.now();
  await buildClient();
  console.log(`Client built in ${Math.round(performance.now() - t)} ms -> dist/web`);
}
