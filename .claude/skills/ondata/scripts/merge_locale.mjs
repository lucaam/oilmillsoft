#!/usr/bin/env node
// Three-way merge of two i18next JSON files by key, for a git merge conflict on
// apps/web-ui/src/locales/{it,en}/translation.json. Git merges these files line by line and
// mangles nested blocks added by two branches; merging by key does not.
//
//   node merge_locale.mjs <base.json> <ours.json> <theirs.json> > merged.json
//
// Rules, per key (recursively in nested objects):
//   - changed on one side only: take that side (added, modified or deleted);
//   - changed on both sides to the same value: take it;
//   - changed on both sides to different values: conflict, keep ours, report it on stderr.
// Key order: ours, then the keys only theirs has, in their order. Output: 2-space indent and a
// final newline, the format of the repository files. Exit code 1 when there are conflicts.

import { readFileSync } from 'node:fs'

const [baseFile, oursFile, theirsFile] = process.argv.slice(2)
if (!theirsFile) {
  console.error('usage: merge_locale.mjs <base.json> <ours.json> <theirs.json>')
  process.exit(2)
}

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const MISSING = Symbol('missing')
const conflicts = []

function merge(base, ours, theirs, path) {
  if (same(ours, theirs)) return ours
  if (same(base, ours)) return theirs
  if (same(base, theirs)) return ours
  if (isObject(ours) && isObject(theirs)) {
    const baseObject = isObject(base) ? base : {}
    const keys = [...Object.keys(ours), ...Object.keys(theirs).filter((key) => !(key in ours))]
    const merged = {}
    for (const key of keys) {
      const value = merge(
        key in baseObject ? baseObject[key] : MISSING,
        key in ours ? ours[key] : MISSING,
        key in theirs ? theirs[key] : MISSING,
        [...path, key],
      )
      if (value !== MISSING) merged[key] = value
    }
    return merged
  }
  conflicts.push({ key: path.join('.'), base, ours, theirs })
  return ours
}

const merged = merge(read(baseFile), read(oursFile), read(theirsFile), [])
process.stdout.write(`${JSON.stringify(merged, null, 2)}\n`)
for (const { key, base, ours, theirs } of conflicts) {
  const show = (value) => (value === MISSING ? '(assente)' : JSON.stringify(value))
  console.error(`CONFLITTO ${key}: base=${show(base)} ours=${show(ours)} theirs=${show(theirs)} -> tenuto ours`)
}
// exitCode, not exit(): exit() would cut stdout short on a pipe
process.exitCode = conflicts.length ? 1 : 0