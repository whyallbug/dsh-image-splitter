#!/usr/bin/env node
/**
 * Rename the package identity in every place that must agree.
 *
 * A DSH bundle names itself in three places and the Web module table keys on
 * the package name, so a rename that misses one of them installs but never
 * renders. This rewrites all of them:
 *
 *   node scripts/set-name.mjs @you/dsh-image-splitter
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const next = process.argv[2];

if (!next || !/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(next)) {
  console.error('usage: node scripts/set-name.mjs <npm-package-name>');
  console.error('example: node scripts/set-name.mjs @you/dsh-image-splitter');
  process.exit(1);
}

const manifestPath = join(root, 'package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const previous = manifest.name;
if (previous === next) {
  console.log(`already named ${next}`);
  process.exit(0);
}

const rowId = next.replace(/^@[^/]+\//, '');

manifest.name = next;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const edits = [
  // The Web module table registers under the package name.
  [join(root, 'client.js'), [[`id: '${previous}',`, `id: '${next}',`]]],
  // The bundle patch inserts the row by package name.
  [join(root, 'cordis.patch.yml'), [['name: \'dsh-image-splitter\'', `name: '${next}'`],
    ['id: dsh-image-splitter', `id: ${rowId}`]]],
];

for (const [file, pairs] of edits) {
  let text = readFileSync(file, 'utf8');
  for (const [from, to] of pairs) text = text.split(from).join(to);
  writeFileSync(file, text);
}

// The slot id and the console hook keep a stable plugin-local prefix.
console.log(`renamed ${previous} -> ${next} (row id: ${rowId})`);
console.log('also update "repository", "homepage", "bugs", and "author" in package.json.');
