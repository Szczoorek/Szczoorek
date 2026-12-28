/** Builds dist/demo.html: engine, datapack and client in a single file that needs no server. */
import { build } from 'esbuild';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPack } from '../server/loader.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const { scripts, ...pack } = await loadPack(`${root}data`);
void scripts;
const files = readdirSync(`${root}data/scripts`).filter(f => f.endsWith('.js')).sort();
const virtual = `${files.map((f, i) => `import s${i} from ${JSON.stringify(`${root}data/scripts/${f}`)};`).join('\n')}
export default { ...${JSON.stringify(pack)}, scripts: [${files.map((f, i) => `{ name: ${JSON.stringify(`scripts/${f}`)}, run: s${i} }`).join(', ')}] };`;
const js = await build({
  absWorkingDir: root, entryPoints: ['client/src/demo.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none', logLevel: 'warning',
  plugins: [{ name: 'pack', setup(b) { b.onResolve({ filter: /^virtual:pack$/ }, () => ({ path: 'pack', namespace: 'pack' })); b.onLoad({ filter: /.*/, namespace: 'pack' }, () => ({ contents: virtual, resolveDir: root })); } }],
});
const css = await build({ absWorkingDir: root, entryPoints: ['client/style.css'], bundle: true, minify: true, write: false, loader: { '.woff2': 'dataurl' } });
mkdirSync(`${root}dist`, { recursive: true });
const page = readFileSync(`${root}client/public/index.html`, 'utf8').replace('<link rel="stylesheet" href="style.css">', () => `<style>${css.outputFiles[0].text}</style>`)
  .replace('<script type="module" src="app.js"></script>', () => `<script>${js.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`);
writeFileSync(`${root}dist/demo.html`, page);
console.log(`dist/demo.html: ${(page.length / 1048576).toFixed(2)} MB`);
