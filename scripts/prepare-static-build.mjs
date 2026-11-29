import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dist = 'dist';
await copyFile(join(dist, 'index.source.html'), join(dist, 'index.html'));

const licenseDirectory = join(dist, 'assets', 'font-licenses');
await mkdir(licenseDirectory, { recursive: true });
for (const font of ['inter', 'jetbrains-mono']) {
  await copyFile(join('node_modules', '@fontsource-variable', font, 'LICENSE'), join(licenseDirectory, `${font}.txt`));
}

const shellFiles = ['index.html'];
for (const directory of ['assets', 'pwa', 'soundfonts']) {
  for (const file of await readdir(join(dist, directory), { recursive: true })) {
    if (/\.(?:css|js|json|webmanifest|png|woff2)$/i.test(file)) {
      shellFiles.push(`${directory}/${file.replaceAll('\\', '/')}`);
    }
  }
}
shellFiles.sort();
const version = createHash('sha256');
for (const file of shellFiles) {
  version.update(file).update(await readFile(join(dist, file)));
}
const workerTemplate = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8');
const worker = workerTemplate
  .replace('/* CACHE_VERSION */ null', JSON.stringify(version.digest('hex').slice(0, 16)))
  .replace('/* PRECACHE */ []', JSON.stringify(shellFiles));
await writeFile(join(dist, 'sw.js'), worker);

if (process.argv.includes('--pages-fallback')) {
  if (process.env.VERCEL) throw new Error('The branch-root fallback needs a GitHub Pages build.');

  // This repository also ships a static branch-root copy for GitHub Pages.
  for (const directory of ['assets', 'pwa', 'soundfonts']) {
    await cp(join(dist, directory), directory, { recursive: true });
  }
  await copyFile(join(dist, 'index.html'), 'index.html');
  await copyFile(join(dist, 'sw.js'), 'sw.js');

  const builtAssets = new Set(await readdir(join(dist, 'assets')));
  for (const file of await readdir('assets')) {
    const generatedAsset = /^(?:index(?:\.source)?-|inter-latin-|jetbrains-mono-latin-).+\.(?:js|css|woff2)$/.test(file);
    if (generatedAsset && !builtAssets.has(file)) await rm(join('assets', file));
  }
}
