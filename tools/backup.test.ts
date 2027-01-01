import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from './backup.ts';
import type { Manifest } from './backup.ts';

describe('backup tool', () => {
  let root: string;
  let target: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'kfw-backup-'));
    target = join(root, 'target');
    mkdirSync(join(root, 'assets-raw', 'meshy', 'guard'), { recursive: true });
    writeFileSync(join(root, 'assets-raw', 'meshy', 'guard', 'rig.glb'), 'rig-bytes');
    writeFileSync(join(root, 'assets-raw', 'meshy', 'guard', 'tasks.json'), '{}');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('writes a manifest and reports a clean status', () => {
    expect(run(['manifest'], root)).toMatchObject({ ok: true, files: 2, bytes: 11 });
    expect(run(['status'], root)).toMatchObject({ ok: true, complete: true });
  });

  it('writes the source and the license of files from other people into the manifest', () => {
    const source = { title: 'Gong', url: 'https://example.com/gong', author: 'A', license: 'CC0 1.0', read: '2027-01-01' };
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'assets', 'raw-sources.json'), JSON.stringify({ 'meshy/guard/': source }));
    run(['manifest'], root);
    const manifest = JSON.parse(readFileSync(join(root, 'assets', 'raw-manifest.json'), 'utf8')) as Manifest;
    expect(manifest.files.map((f) => f.source)).toEqual([source, source]);
  });

  it('pushes, verifies and pulls a backup', () => {
    run(['manifest'], root);
    expect(run(['verify', target], root)).toMatchObject({ ok: false, missing: ['meshy/guard/rig.glb', 'meshy/guard/tasks.json'] });
    expect(run(['push', target], root)).toMatchObject({ ok: true, copied: ['meshy/guard/rig.glb', 'meshy/guard/tasks.json'] });
    expect(run(['push', target], root)).toMatchObject({ copied: [] });
    expect(run(['verify', target], root)).toMatchObject({ ok: true, complete: true });

    rmSync(join(root, 'assets-raw'), { recursive: true });
    expect(run(['status'], root)).toMatchObject({ ok: false, complete: false });
    expect(run(['pull', target], root)).toMatchObject({ ok: true, copied: ['meshy/guard/rig.glb', 'meshy/guard/tasks.json'] });
    expect(run(['status'], root)).toMatchObject({ ok: true });
  });

  it('finds a damaged backup file and a new local file', () => {
    run(['manifest'], root);
    run(['push', target], root);
    writeFileSync(join(target, 'meshy', 'guard', 'rig.glb'), 'damaged!!');
    expect(run(['verify', target], root)).toMatchObject({ ok: false, changed: ['meshy/guard/rig.glb'] });
    writeFileSync(join(root, 'assets-raw', 'new.glb'), 'x');
    expect(run(['status'], root)).toMatchObject({ ok: false, extra: ['new.glb'] });
  });

  it('refuses to push when local files do not match the manifest', () => {
    run(['manifest'], root);
    writeFileSync(join(root, 'assets-raw', 'meshy', 'guard', 'rig.glb'), 'changed');
    expect(() => run(['push', target], root)).toThrow(/does not match/);
  });
});
