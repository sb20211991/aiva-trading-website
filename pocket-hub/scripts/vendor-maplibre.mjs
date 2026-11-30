/* Build step: copies the MapLibre GL JS map engine (BSD-3-Clause) and Mapbox's RTL text plugin (BSD-2-Clause,
   needed to shape Arabic, Persian and Kurdish labels) into public/vendor, from the npm registry at pinned versions.
   Each package tarball is checked against the registry's published sha512 integrity before anything is copied. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const PKGS = [
  { name: 'maplibre-gl', version: process.env.MAPLIBRE_VERSION || '5', files: ['dist/maplibre-gl.js', 'dist/maplibre-gl.css', 'LICENSE.txt'], dir: 'maplibre' },
  { name: '@mapbox/mapbox-gl-rtl-text', version: '0.3', files: ['dist/mapbox-gl-rtl-text.js', 'LICENSE.md'], dir: 'maplibre', optional: ['LICENSE.md'] },
];
const out = new URL('../public/vendor/', import.meta.url).pathname;
const manifest = {};
for (const p of PKGS) {
  const tmp = mkdtempSync(join(tmpdir(), 'vendor-'));
  const meta = JSON.parse(execFileSync('npm', ['view', `${p.name}@${p.version}`, 'version', 'dist.integrity', '--json'], { encoding: 'utf8' }));
  const pick = Array.isArray(meta) ? meta[meta.length - 1] : meta;
  const version = pick.version, integrity = pick['dist.integrity'];
  const tgz = execFileSync('npm', ['pack', `${p.name}@${version}`, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim().split('\n').pop();
  const digest = 'sha512-' + createHash('sha512').update(readFileSync(join(tmp, tgz))).digest('base64');
  if (digest !== integrity) throw new Error(`${p.name}@${version}: integrity mismatch`);
  execFileSync('tar', ['-xzf', tgz], { cwd: tmp });
  mkdirSync(join(out, p.dir), { recursive: true });
  for (const f of p.files) {
    const src = join(tmp, 'package', f);
    if (!existsSync(src)) { if (p.optional?.includes(f)) continue; throw new Error(`${p.name}: missing ${f}`); }
    const dest = f.startsWith('LICENSE') ? `${p.name.replace(/[@/]/g, '_')}-${f}` : f.split('/').pop();
    copyFileSync(src, join(out, p.dir, dest));
  }
  manifest[p.name] = { version, integrity };
  console.log(`vendored ${p.name}@${version} (${integrity.slice(0, 22)}…)`);
}
writeFileSync(join(out, 'maplibre', 'versions.json'), JSON.stringify(manifest, null, 2));
