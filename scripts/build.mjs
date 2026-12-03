// Build script: bundles the extension into dist/ (load dist/ via chrome://extensions → Load unpacked).
// Usage: node scripts/build.mjs [--watch | --release]
//   --release: the Chrome Web Store build: the service worker entry is index.ts instead of
//              e2e-entry.ts, so the end-to-end test hook is not in the package (see scripts/zip.mjs).
import * as esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const release = process.argv.includes('--release');

async function copyStatic() {
  await mkdir(dist, { recursive: true });
  await cp(path.join(root, 'public'), dist, { recursive: true });
  await cp(path.join(root, 'src/popup/popup.html'), path.join(dist, 'popup.html'));
  await cp(path.join(root, 'src/popup/popup.css'), path.join(dist, 'popup.css'));
  await cp(path.join(root, 'src/options/options.html'), path.join(dist, 'options.html'));
  await cp(path.join(root, 'src/options/options.css'), path.join(dist, 'options.css'));
  await cp(path.join(root, 'src/panel/panel.html'), path.join(dist, 'panel.html'));
  // System-font stand-in (Inter, SIL OFL 1.1), aliased to the Mac system-font names (src/shared/fonts.ts).
  const inter = path.join(root, 'node_modules/@fontsource-variable/inter');
  await mkdir(path.join(dist, 'fonts'), { recursive: true });
  for (const subset of ['latin', 'latin-ext']) {
    for (const style of ['normal', 'italic']) {
      const file = `inter-${subset}-wght-${style}.woff2`;
      await cp(path.join(inter, 'files', file), path.join(dist, 'fonts', file));
    }
  }
  await cp(path.join(inter, 'LICENSE'), path.join(dist, 'fonts', 'Inter-LICENSE.txt'));
}

const common = {
  bundle: true,
  target: 'chrome125',
  sourcemap: watch ? 'inline' : false,
  minify: false,
  logLevel: 'info',
  legalComments: 'none',
};

const builds = [
  { ...common, entryPoints: [path.join(root, `src/background/${release ? 'index' : 'e2e-entry'}.ts`)], outfile: path.join(dist, 'background.js'), format: 'esm' },
  { ...common, entryPoints: [path.join(root, 'src/popup/popup.ts')], outfile: path.join(dist, 'popup.js'), format: 'iife' },
  { ...common, entryPoints: [path.join(root, 'src/options/options.ts')], outfile: path.join(dist, 'options.js'), format: 'iife' },
  { ...common, entryPoints: [path.join(root, 'src/panel/panel.ts')], outfile: path.join(dist, 'panel.js'), format: 'iife' },
];

const copyPlugin = {
  name: 'copy-static',
  setup(build) {
    build.onEnd(async () => { await copyStatic(); });
  },
};

await rm(dist, { recursive: true, force: true });
await copyStatic();

if (watch) {
  for (const b of builds) {
    const ctx = await esbuild.context({ ...b, plugins: [copyPlugin] });
    await ctx.watch();
  }
  console.log('Watching for changes… (reload the extension in chrome://extensions after background changes)');
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
  console.log(`Built to ${path.relative(process.cwd(), dist) || 'dist'}/${release ? ' (release)' : ''}`);
}
