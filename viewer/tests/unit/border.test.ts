import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '../../src');

/** What each folder may import, beside itself and core. */
const BELOW: Record<string, string[]> = {
  strings: [],
  common: ['strings'],
  markup: [],
  page: ['common'],
  tools: ['common', 'page'],
  document: ['common', 'page', 'tools'],
  shell: ['common', 'page', 'tools', 'document'],
  browser: ['common', 'page', 'document'],
};

const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(ts|js)$/.test(file));

test.each(files)('%s imports only what is below it', (file) => {
  const folder = file.split('/')[0];
  const source = readFileSync(join(root, file), 'utf8');
  const imports = [...source.matchAll(/(?:from |import\(|import |URL\()'([^']+)'/g)].map((match) => match[1]);
  const wrong = imports.filter((path) => {
    if (!path.startsWith('.')) return !path.startsWith('@opendocument/odr-core');
    return ![folder, ...BELOW[folder]].includes(normalize(join(dirname(file), path)).split('/')[0]);
  });
  expect(wrong).toEqual([]);
});
