#!/usr/bin/env node
/**
 * Copies the provider keys the coach falls back to from FreeRouter's .env into this project's .env.
 * Only the names below are read, values are never printed, and every other line of .env is kept.
 *
 *   node scripts/sync-provider-keys.mjs            from ../free-router/.env
 *   node scripts/sync-provider-keys.mjs --from <path to a .env>
 *
 * FreeRouter keeps its keys encrypted in its database. Its own `node scripts/pull-provider-keys.mjs`,
 * run in that project, writes them to its .env after you sign in.
 */
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WANTED = /^((?:GEMINI|NVIDIA_NIM|OPEN_ROUTER|MISTRAL|EXA|TAVILY|FIRECRAWL)_API_KEY(?:_[1-9])?)\s*=\s*(.*)$/;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flag = process.argv.indexOf('--from');
const from = flag > 0 ? resolve(process.argv[flag + 1] ?? '') : resolve(root, '../free-router/.env');
const to = resolve(root, '.env');

if (!existsSync(from)) {
  console.error(`No file at ${from}.`);
  process.exit(1);
}
const lines = (path) => (existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : []);
const found = new Map();
for (const line of lines(from)) {
  const m = WANTED.exec(line.replace(/^export\s+/, ''));
  if (m && m[2].replace(/^["']|["']$/g, '').trim()) found.set(m[1], m[2].trim());
}
if (!found.size) {
  console.error(`No provider keys in ${from}.\nIn the free-router folder run: node scripts/pull-provider-keys.mjs\nSign in when Chrome opens, then run this again.`);
  process.exit(1);
}
const kept = lines(to).filter((l) => !found.has(WANTED.exec(l)?.[1] ?? ''));
while (kept.length && !kept.at(-1).trim()) kept.pop();
const next = [...kept, ...[...found].map(([k, v]) => `${k}=${v}`), ''].join('\n');
writeFileSync(`${to}.tmp`, next, { mode: 0o600 });
renameSync(`${to}.tmp`, to);
chmodSync(to, 0o600);
const count = {};
for (const k of found.keys()) count[k.replace(/_\d$/, '')] = (count[k.replace(/_\d$/, '')] ?? 0) + 1;
console.log(`Copied ${found.size} keys to .env: ${Object.entries(count).map(([k, n]) => `${k} x${n}`).join(', ')}.`);
