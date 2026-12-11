import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearHashCache,
  createDefaultConfig,
  detectProjectProfile,
  executeDeploy,
  getProjectOverview,
  normalizeDeployMessage,
  normalizeSiteUrl,
  saveCredentials,
  saveProjectConfig,
  scanLocalFiles,
  type RemoteTransport
} from '../src/core';

const CLI_BIN = path.resolve(__dirname, '../bin/pushftp.js');
const tempDirs: string[] = [];

function makeTempProject(prefix = 'pushftp-feat-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function write(dir: string, rel: string, content = ''): void {
  const target = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

class MockTransport implements RemoteTransport {
  public uploaded = new Map<string, string>();
  async connect(): Promise<void> {}
  async testConnection(): Promise<void> {}
  async uploadFile(localFilePath: string, remoteRelativePath: string): Promise<void> {
    this.uploaded.set(remoteRelativePath, fs.readFileSync(localFilePath, 'utf8'));
  }
  async deleteFile(remoteRelativePath: string): Promise<void> {
    this.uploaded.delete(remoteRelativePath);
  }
  async disconnect(): Promise<void> {}
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('Push notes (commit-like messages)', () => {
  it('stores the note, the auto flag and the pushed files in history', async () => {
    const dir = makeTempProject();
    write(dir, 'index.html', '<h1>v1</h1>');
    write(dir, 'css/site.css', 'body{}');
    saveProjectConfig(dir, { ...createDefaultConfig(dir), host: 'ftp.example.com', deleteRemoved: true });
    saveCredentials(dir, { username: 'u', password: 'p' });
    const mock = new MockTransport();

    const first = await executeDeploy(dir, {
      message: '  Ana sayfa başlığı güncellendi  ',
      transportFactory: () => mock
    });
    expect(first.success).toBe(true);
    expect(first.historyEntry?.message).toBe('Ana sayfa başlığı güncellendi');
    expect(first.historyEntry?.auto).toBeUndefined();
    expect(first.historyEntry?.files).toEqual([
      { path: 'css/site.css', kind: 'added' },
      { path: 'index.html', kind: 'added' }
    ]);

    write(dir, 'index.html', '<h1>v2</h1>');
    fs.unlinkSync(path.join(dir, 'css', 'site.css'));
    const second = await executeDeploy(dir, { auto: true, transportFactory: () => mock });
    expect(second.historyEntry?.auto).toBe(true);
    expect(second.historyEntry?.message).toBeUndefined();
    expect(second.historyEntry?.files).toEqual([
      { path: 'index.html', kind: 'modified' },
      { path: 'css/site.css', kind: 'deleted' }
    ]);

    const overview = await getProjectOverview(dir);
    expect(overview.history.map((h) => h.message ?? null)).toEqual([null, 'Ana sayfa başlığı güncellendi']);
  });

  it('normalizes messages', () => {
    expect(normalizeDeployMessage('   ')).toBeUndefined();
    expect(normalizeDeployMessage(undefined)).toBeUndefined();
    expect(normalizeDeployMessage('a\r\nb')).toBe('a\nb');
    const long = normalizeDeployMessage('x'.repeat(900))!;
    expect(long.length).toBeLessThanOrEqual(501);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('Per-project settings detection', () => {
  it('detects WordPress and protects wp-config.php and uploads', () => {
    const dir = makeTempProject();
    write(dir, 'wp-config.php', '<?php');
    write(dir, 'wp-content/themes/x/style.css');
    const profile = detectProjectProfile(dir);
    expect(profile.kind).toBe('wordpress');
    expect(profile.ignore).toContain('wp-config.php');
    expect(profile.ignore).toContain('wp-content/uploads/');
    expect(createDefaultConfig(dir).ignore).toContain('wp-config.php');
  });

  it('detects Laravel', () => {
    const dir = makeTempProject();
    write(dir, 'artisan', '#!/usr/bin/env php');
    write(dir, 'composer.json', '{}');
    write(dir, 'package.json', JSON.stringify({ scripts: { build: 'vite build' }, devDependencies: { vite: '^6' } }));
    const profile = detectProjectProfile(dir);
    expect(profile.kind).toBe('laravel');
    expect(profile.localDir).toBe('.');
    expect(profile.ignore).toContain('storage/logs/');
  });

  it('detects Vite with pnpm and uploads dist after building', () => {
    const dir = makeTempProject();
    write(dir, 'package.json', JSON.stringify({ scripts: { build: 'vite build' }, devDependencies: { vite: '^6' } }));
    write(dir, 'pnpm-lock.yaml', '');
    write(dir, 'index.html', '<div id="app"></div>');
    const config = createDefaultConfig(dir);
    expect(config.localDir).toBe('dist');
    expect(config.buildCommand).toBe('pnpm run build');
  });

  it('detects a Next.js static export', () => {
    const dir = makeTempProject();
    write(dir, 'package.json', JSON.stringify({ scripts: { build: 'next build' }, dependencies: { next: '15' } }));
    const profile = detectProjectProfile(dir);
    expect(profile.kind).toBe('next');
    expect(profile.localDir).toBe('out');
    expect(profile.notes).toContain('profileNoteNext');
  });

  it('keeps plain PHP and HTML sites as they are', () => {
    const php = makeTempProject();
    write(php, 'index.php', '<?php');
    expect(detectProjectProfile(php)).toMatchObject({ kind: 'php', localDir: '.', buildCommand: '' });

    const html = makeTempProject();
    write(html, 'index.html', '<h1>hi</h1>');
    expect(detectProjectProfile(html)).toMatchObject({ kind: 'static', localDir: '.', buildCommand: '' });
  });

  it('never changes an already configured project', () => {
    const dir = makeTempProject();
    write(dir, 'package.json', JSON.stringify({ scripts: { build: 'vite build' }, devDependencies: { vite: '^6' } }));
    saveProjectConfig(dir, { ...createDefaultConfig(dir), localDir: 'public', buildCommand: '' });
    return getProjectOverview(dir).then((overview) => {
      expect(overview.config.localDir).toBe('public');
      expect(overview.config.buildCommand).toBe('');
      expect(overview.profile.kind).toBe('vite');
    });
  });
});

describe('Live Preview site URL', () => {
  it('normalizes and validates the site address', () => {
    expect(normalizeSiteUrl('example.com')).toBe('http://example.com/');
    expect(normalizeSiteUrl(' https://site.test/blog ')).toBe('https://site.test/blog');
    expect(normalizeSiteUrl('')).toBe('');
    expect(normalizeSiteUrl('javascript:alert(1)')).toBe('');
    expect(normalizeSiteUrl('file:///etc/passwd')).toBe('');
  });
});

interface RpcResponse {
  id: number;
  result?: Record<string, any>;
  error?: { code: number; message: string };
}

function runMcp(cwd: string, requests: object[]): Promise<RpcResponse[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, 'mcp', '-d', cwd], { stdio: ['pipe', 'pipe', 'pipe'] });
    const responses: RpcResponse[] = [];
    const expected = requests.filter((r) => 'id' in r).length;
    let buffer = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`MCP timeout, got ${responses.length}/${expected}: ${buffer}`));
    }, 15_000);

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        responses.push(JSON.parse(line));
        if (responses.length === expected) {
          clearTimeout(timer);
          child.stdin.end();
          resolve(responses.sort((a, b) => a.id - b.id));
        }
      }
    });
    child.on('error', reject);
    for (const req of requests) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...req }) + '\n');
  });
}

describe('PushFTP MCP server', () => {
  it('speaks MCP over stdio and exposes deploy tools', async () => {
    const dir = makeTempProject('pushftp-mcp-');
    write(dir, 'index.php', '<?php echo 1;');
    saveProjectConfig(dir, { ...createDefaultConfig(dir), host: 'ftp.example.com', remotePath: '/htdocs' });
    saveCredentials(dir, { username: 'u', password: 'p' });

    const [init, list, status, pushNoNote, dryRun, discover, unknown] = await runMcp(dir, [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: { name: 'pushftp_status', arguments: {} } },
      { id: 4, method: 'tools/call', params: { name: 'pushftp_push', arguments: {} } },
      { id: 5, method: 'tools/call', params: { name: 'pushftp_push', arguments: { dryRun: true } } },
      { id: 6, method: 'server/discover', params: {} },
      { id: 7, method: 'does/not/exist' }
    ]);

    expect(init.result?.protocolVersion).toBe('2025-06-18');
    expect(init.result?.serverInfo.name).toBe('pushftp');
    expect(list.result?.tools.map((t: { name: string }) => t.name)).toEqual([
      'pushftp_status',
      'pushftp_push',
      'pushftp_history',
      'pushftp_test_connection',
      'pushftp_rollback'
    ]);
    expect(status.result?.structuredContent.changes).toEqual([{ path: 'index.php', kind: 'added', size: 13, sha256: expect.any(String) }]);
    expect(pushNoNote.result?.isError).toBe(true);
    expect(dryRun.result?.structuredContent).toMatchObject({ success: true, dryRun: true, uploaded: ['index.php'] });
    expect(discover.result?.supportedVersions).toContain('2026-07-28');
    expect(unknown.error?.code).toBe(-32601);
  });
});

describe('scan hash reuse (fast project switching)', () => {
  it('re-reads a file when size or mtime changed, reuses the hash otherwise, and never trusts a just-saved file', async () => {
    const dir = makeTempProject();
    const config = { ...createDefaultConfig(dir), localDir: '.' };
    const file = path.join(dir, 'a.txt');
    const past = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000);
    clearHashCache();

    fs.writeFileSync(file, 'aaaa');
    fs.utimesSync(file, past(20), past(20));
    const first = await scanLocalFiles(dir, config);

    // Same size, newer mtime: must be hashed again
    fs.writeFileSync(file, 'bbbb');
    fs.utimesSync(file, past(10), past(10));
    const second = await scanLocalFiles(dir, config);
    expect(second.files['a.txt'].sha256).not.toBe(first.files['a.txt'].sha256);

    // Unchanged size + mtime: the stored hash from the last deploy is reused without reading
    clearHashCache();
    const stat = fs.statSync(file);
    const reused = await scanLocalFiles(dir, config, undefined, {
      previous: { 'a.txt': { sha256: 'stored-hash', size: stat.size, mtimeMs: stat.mtimeMs } }
    });
    expect(reused.files['a.txt'].sha256).toBe('stored-hash');

    // A file saved a moment ago is always read, even if size + mtime match
    fs.writeFileSync(file, 'cccc');
    const fresh = fs.statSync(file);
    const racy = await scanLocalFiles(dir, config, undefined, {
      previous: { 'a.txt': { sha256: 'stored-hash', size: fresh.size, mtimeMs: fresh.mtimeMs } }
    });
    expect(racy.files['a.txt'].sha256).not.toBe('stored-hash');
    expect(racy.files['a.txt'].sha256).not.toBe(second.files['a.txt'].sha256);
  });
});
