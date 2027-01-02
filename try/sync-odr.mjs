/*
  Copies `@opendocument/odr-core` into `try/public/odr/`. The pages load it by
  url, because its glue finds the `.wasm` next to itself, which a bundler breaks.
*/
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const source = dirname(createRequire(import.meta.url).resolve('@opendocument/odr-core/package.json'));
const target = join(import.meta.dirname, 'public/odr');

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
for (const file of ['index.js', 'odr-core.mjs', 'odr-core.wasm']) await copyFile(join(source, file), join(target, file));
