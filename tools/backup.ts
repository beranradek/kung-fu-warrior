/**
 * Backup of raw assets (`assets-raw/`, not in git) to a directory of your choice (cloud folder, external disk, mounted bucket).
 * The manifest `assets/raw-manifest.json` IS in git: it records path, size and SHA-256 of each raw file,
 * so a backup can be checked against the repository state.
 *
 * Commands (each prints one JSON object):
 *   manifest          write the manifest from the local raw files
 *   status            compare local raw files with the manifest
 *   push <dir>        copy files that are absent or different in <dir>; never deletes
 *   verify <dir>      check that <dir> holds each file of the manifest with the right hash
 *   pull <dir>        copy files of the manifest from <dir> to `assets-raw/`
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  /** Where a file from other people comes from (`assets/raw-sources.json`). */
  source?: Source;
}

export interface Source {
  title: string;
  url: string;
  author: string;
  license: string;
  /** Day on which the license was read at the source. */
  read: string;
}

export interface Manifest {
  version: 1;
  files: ManifestEntry[];
}

export interface Comparison {
  ok: string[];
  missing: string[];
  changed: string[];
  /** Files in the directory that the manifest does not list. */
  extra: string[];
}

export function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function listFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(relative(base, full).split(sep).join('/'));
  }
  return out.sort();
}

/** Sources by path; a path with a slash at its end is for all files of this directory. */
function sourceOf(path: string, sources: Record<string, Source>): Source | undefined {
  return sources[path] ?? Object.entries(sources).find(([key]) => key.endsWith('/') && path.startsWith(key))?.[1];
}

export function buildManifest(rawDir: string, sources: Record<string, Source> = {}): Manifest {
  const files = listFiles(rawDir).map((path) => {
    const full = join(rawDir, path);
    const source = sourceOf(path, sources);
    return { path, bytes: statSync(full).size, sha256: hashFile(full), ...(source && { source }) };
  });
  return { version: 1, files };
}

export function compare(manifest: Manifest, dir: string): Comparison {
  const result: Comparison = { ok: [], missing: [], changed: [], extra: [] };
  const listed = new Set(manifest.files.map((f) => f.path));
  for (const file of manifest.files) {
    const full = join(dir, file.path);
    if (!existsSync(full)) result.missing.push(file.path);
    else if (statSync(full).size !== file.bytes || hashFile(full) !== file.sha256) result.changed.push(file.path);
    else result.ok.push(file.path);
  }
  for (const path of listFiles(dir)) if (!listed.has(path)) result.extra.push(path);
  return result;
}

/** Copies each manifest file that is absent or different in `to`. Returns the copied paths. Throws if a source file is wrong. */
export function sync(manifest: Manifest, from: string, to: string): string[] {
  const source = compare(manifest, from);
  const bad = [...source.missing, ...source.changed];
  if (bad.length > 0) throw new Error(`Source does not match the manifest: ${bad.join(', ')}`);
  const target = compare(manifest, to);
  const todo = [...target.missing, ...target.changed];
  for (const path of todo) {
    const dest = join(to, path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(from, path), dest);
  }
  return todo;
}

export function readManifest(path: string): Manifest {
  if (!existsSync(path)) throw new Error(`No manifest at ${path}. Run "npm run backup -- manifest" first.`);
  return JSON.parse(readFileSync(path, 'utf8')) as Manifest;
}

const summary = (c: Comparison): Record<string, unknown> => ({
  complete: c.missing.length === 0 && c.changed.length === 0,
  matching: c.ok.length,
  missing: c.missing,
  changed: c.changed,
  extra: c.extra,
});

export function run(argv: string[], root: string): { ok: boolean; [key: string]: unknown } {
  const rawDir = join(root, 'assets-raw');
  const manifestPath = join(root, 'assets', 'raw-manifest.json');
  const [command, dirArg] = argv;
  const needDir = (): string => {
    if (!dirArg) throw new Error(`"${command}" needs a directory: npm run backup -- ${command} <dir>`);
    return resolve(dirArg);
  };
  switch (command) {
    case 'manifest': {
      const sources = join(root, 'assets', 'raw-sources.json');
      const known = existsSync(sources) ? JSON.parse(readFileSync(sources, 'utf8')) as Record<string, Source> : {};
      const manifest = buildManifest(rawDir, known);
      mkdirSync(dirname(manifestPath), { recursive: true });
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
      const bytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
      return { ok: true, manifest: relative(root, manifestPath), files: manifest.files.length, bytes };
    }
    case 'status': {
      const c = compare(readManifest(manifestPath), rawDir);
      return { ok: c.missing.length + c.changed.length + c.extra.length === 0, ...summary(c) };
    }
    case 'push': {
      const dir = needDir();
      const copied = sync(readManifest(manifestPath), rawDir, dir);
      return { ok: true, target: dir, copied };
    }
    case 'verify': {
      const c = compare(readManifest(manifestPath), needDir());
      return { ok: c.missing.length === 0 && c.changed.length === 0, ...summary(c) };
    }
    case 'pull': {
      const dir = needDir();
      const copied = sync(readManifest(manifestPath), dir, rawDir);
      return { ok: true, source: dir, copied };
    }
    default:
      throw new Error('Usage: npm run backup -- manifest | status | push <dir> | verify <dir> | pull <dir>');
  }
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const result = run(process.argv.slice(2), root);
    console.log(JSON.stringify(result, null, 1));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 1));
    process.exitCode = 1;
  }
}
