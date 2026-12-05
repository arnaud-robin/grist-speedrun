// Builds out/site: the game (one JS bundle) next to a copy of grist-static
// (Grist and its Python engine, served from the same site, no CDN).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';

const out = 'out/site';
const fresh = process.argv.includes('--clean') || !existsSync(`${out}/grist/latest.js`);
if (fresh) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  outfile: `${out}/app.js`,
});
copyFileSync('src/index.html', `${out}/index.html`);
copyFileSync('src/style.css', `${out}/style.css`);

if (fresh) {
  // Source maps are 90 MB and only useful to debug Grist itself.
  cpSync('node_modules/grist-static/dist', `${out}/grist`, { recursive: true, filter: (p) => !p.endsWith('.map') });
}
console.log(`Built ${out}${fresh ? ' (with a fresh copy of grist-static)' : ''}`);
