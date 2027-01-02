/*
  Builds the package into `dist/`, a file for each source file, and packs
  nothing else: `npm publish ./viewer/dist`. The version is the one argument.

  `tsc` leaves the paths of imports as they are. A browser and Node need the
  whole name of a file, and take neither JSON nor text as a module.
*/
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';

const root = import.meta.dirname;
const [src, dist] = [join(root, 'src'), join(root, 'dist')];
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const version = process.argv[2] ?? manifest.version;

await rm(dist, { recursive: true, force: true });
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], { stdio: 'inherit' });

const asModule = (value) => `export default ${JSON.stringify(value)};\n`;
await mkdir(join(dist, 'strings'), { recursive: true });
for (const file of await readdir(join(src, 'strings'))) {
  const text = await readFile(join(src, 'strings', file), 'utf8');
  await writeFile(join(dist, 'strings', file), text);
  await writeFile(join(dist, 'strings', `${file}.js`), asModule(JSON.parse(text)));
  await writeFile(join(dist, 'strings', `${file}.d.ts`), 'declare const strings: Record<string, Record<string, string>>;\nexport default strings;\n');
}
const bridge = 'page/frame-bridge.js';
await writeFile(join(dist, `${bridge}.text.js`), asModule(await readFile(join(src, bridge), 'utf8')));

const built = await readdir(dist, { recursive: true });
for (const file of built.filter((name) => /(?<!\.json)\.(js|d\.ts)$/.test(name) && !name.endsWith('.text.js'))) {
  const path = join(dist, file);
  const code = await readFile(path, 'utf8');
  const named = code.replace(/((?:from |import |import\(|URL\()['"])(\.[^'"]*)(['"])/g, (_, before, spec, after) => {
    const name = spec.endsWith('?raw')
      ? spec.replace('?raw', '.text.js')
      : spec.endsWith('.json')
        ? `${spec}.js`
        : `${spec.replace(/\.ts$/, '')}.js`;
    if (!existsSync(join(dirname(path), name))) throw new Error(`${file} imports ${spec}, which is not built`);
    return before + name + after;
  });
  await writeFile(path, named);
}

// The styles: the sources for an app with Tailwind, and all of them built.
await cp(join(src, 'styles'), join(dist, 'styles'), { recursive: true });
await rm(join(dist, 'styles/viewer.css'));
await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [tailwindcss()],
  build: {
    outDir: join(dist, 'styles'),
    emptyOutDir: false,
    rolldownOptions: { input: join(src, 'styles/viewer.css'), output: { assetFileNames: '[name][extname]' } },
  },
});

const exports = Object.fromEntries(
  Object.entries(manifest.exports).map(([name, path]) => {
    const to = path.replace('./src/', './');
    return [name, to.endsWith('.ts') ? { types: to.replace(/\.ts$/, '.d.ts'), default: to.replace(/\.ts$/, '.js') } : to];
  }),
);
const { private: _, ...rest } = manifest;
await writeFile(join(dist, 'package.json'), `${JSON.stringify({ ...rest, version, exports }, null, 2)}\n`);
for (const file of ['README.md', 'LICENSE']) await cp(join(root, file), join(dist, file));
