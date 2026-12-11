import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDefaultConfig,
  decryptSecretJson,
  encryptSecretJson,
  executeDeploy,
  getGitStatus,
  installGitHook,
  loadDeployState,
  planDeploy,
  removeGitHook,
  rollbackToCommit,
  saveCredentials,
  saveProjectConfig,
  type RemoteTransport
} from '../src/core';

class MockTransport implements RemoteTransport {
  public connected = false;
  public uploaded = new Map<string, string>();
  public deleted: string[] = [];
  public failOnPath?: string;

  async connect(): Promise<void> {
    this.connected = true;
  }

  async testConnection(): Promise<void> {
    await this.connect();
    await this.disconnect();
  }

  async uploadFile(localFilePath: string, remoteRelativePath: string): Promise<void> {
    if (this.failOnPath === remoteRelativePath) {
      throw new Error(`Simulated failure on ${remoteRelativePath}`);
    }
    this.uploaded.set(remoteRelativePath, fs.readFileSync(localFilePath, 'utf8'));
  }

  async deleteFile(remoteRelativePath: string): Promise<void> {
    this.uploaded.delete(remoteRelativePath);
    this.deleted.push(remoteRelativePath);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }
}

const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('PushFTP core engine', () => {
  it('encrypts and decrypts local credentials without plaintext leakage', () => {
    const encrypted = encryptSecretJson({ username: 'admin', password: 'secret-password-123' });
    expect(encrypted).not.toContain('secret-password-123');
    const decrypted = decryptSecretJson<{ username: string; password: string }>(encrypted);
    expect(decrypted).toEqual({ username: 'admin', password: 'secret-password-123' });
  });

  it('pushes PHP/HTML/CSS changes incrementally and respects ignores', async () => {
    const dir = makeTempProject();
    fs.writeFileSync(path.join(dir, 'index.php'), '<?php echo "v1"; ?>');
    fs.mkdirSync(path.join(dir, 'css'));
    fs.writeFileSync(path.join(dir, 'css', 'style.css'), 'body { color: #000; }');
    fs.writeFileSync(path.join(dir, 'old.html'), '<h1>old</h1>');
    fs.writeFileSync(path.join(dir, '.env'), 'DB_PASS=supersecret');
    fs.writeFileSync(path.join(dir, '.ftpignore'), 'scratch.txt\n');
    fs.writeFileSync(path.join(dir, 'scratch.txt'), 'do not upload');

    const config = {
      ...createDefaultConfig(dir),
      host: 'ftp.example.com',
      deleteRemoved: true
    };
    saveProjectConfig(dir, config);
    saveCredentials(dir, { username: 'user', password: 'pw' });

    const mock = new MockTransport();

    // Dry-run does not touch remote or save state
    const dryRes = await executeDeploy(dir, {
      dryRun: true,
      transportFactory: () => mock
    });
    expect(dryRes.success).toBe(true);
    expect(dryRes.uploaded).toEqual(['css/style.css', 'index.php', 'old.html']);
    expect(mock.uploaded.size).toBe(0);

    // Real first push
    const first = await executeDeploy(dir, { transportFactory: () => mock });
    expect(first.success).toBe(true);
    expect(first.uploaded).toEqual(['css/style.css', 'index.php', 'old.html']);
    expect(mock.uploaded.has('.env')).toBe(false);
    expect(mock.uploaded.has('scratch.txt')).toBe(false);
    expect(mock.uploaded.has('pushftp.json')).toBe(false);
    expect(mock.uploaded.has('.pushftp.credentials.json')).toBe(false);

    // Second push with no changes uploads nothing
    const second = await executeDeploy(dir, { transportFactory: () => mock });
    expect(second.success).toBe(true);
    expect(second.uploaded).toEqual([]);
    expect(second.skipped).toBe(3);

    // Modify CSS, add PHP page, remove old.html
    fs.writeFileSync(path.join(dir, 'css', 'style.css'), 'body { color: #fff; }');
    fs.writeFileSync(path.join(dir, 'about.php'), '<?php echo "about"; ?>');
    fs.unlinkSync(path.join(dir, 'old.html'));

    const plan = await planDeploy(dir);
    expect(plan.changes.map((c) => `${c.kind}:${c.path}`)).toEqual([
      'added:about.php',
      'modified:css/style.css',
      'deleted:old.html'
    ]);

    const third = await executeDeploy(dir, { transportFactory: () => mock });
    expect(third.success).toBe(true);
    expect(third.uploaded).toEqual(['about.php', 'css/style.css']);
    expect(third.deleted).toEqual(['old.html']);
    expect(mock.uploaded.get('css/style.css')).toBe('body { color: #fff; }');
    expect(mock.uploaded.has('old.html')).toBe(false);
  });

  it('saves partial progress when a transfer fails mid-deploy', async () => {
    const dir = makeTempProject();
    fs.writeFileSync(path.join(dir, 'a.html'), 'A');
    fs.writeFileSync(path.join(dir, 'b.html'), 'B');

    const config = { ...createDefaultConfig(dir), host: 'ftp.example.com' };
    saveProjectConfig(dir, config);
    saveCredentials(dir, { username: 'user', password: 'pw' });

    const mock = new MockTransport();
    mock.failOnPath = 'b.html';

    const failed = await executeDeploy(dir, { transportFactory: () => mock });
    expect(failed.success).toBe(false);
    expect(failed.uploaded).toEqual(['a.html']);

    const { state } = loadDeployState(dir, config);
    expect(Object.keys(state.files)).toEqual(['a.html']);

    // Retry without failing: only b.html should upload
    mock.failOnPath = undefined;
    const retry = await executeDeploy(dir, { transportFactory: () => mock });
    expect(retry.success).toBe(true);
    expect(retry.uploaded).toEqual(['b.html']);
  });

  it('supports Git commit rollback and Git hooks safely', async () => {
    const dir = makeTempProject();
    execFileSync('git', ['init'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'dev@example.com'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'Dev'], { cwd: dir });

    fs.writeFileSync(path.join(dir, 'index.php'), '<?php echo "v1"; ?>');
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-m', 'v1 release'], { cwd: dir });
    const v1Sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

    fs.writeFileSync(path.join(dir, 'index.php'), '<?php echo "v2"; ?>');
    fs.writeFileSync(path.join(dir, 'new.css'), 'h1 { font-size: 2rem; }');
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-m', 'v2 release'], { cwd: dir });

    const config = {
      ...createDefaultConfig(dir),
      host: 'ftp.example.com',
      deleteRemoved: true
    };
    saveProjectConfig(dir, config);
    saveCredentials(dir, { username: 'user', password: 'pw' });

    // Check .gitignore auto-protects credentials and state
    const gitignore = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.pushftp.credentials.json');
    expect(gitignore).toContain('.pushftp.state.json');

    const mock = new MockTransport();
    await executeDeploy(dir, { transportFactory: () => mock });
    expect(mock.uploaded.get('index.php')).toBe('<?php echo "v2"; ?>');
    expect(mock.uploaded.has('new.css')).toBe(true);

    // Rollback FTP to v1 without altering working directory
    const rb = await rollbackToCommit(dir, v1Sha, { transportFactory: () => mock });
    expect(rb.success).toBe(true);
    expect(mock.uploaded.get('index.php')).toBe('<?php echo "v1"; ?>');
    expect(mock.uploaded.has('new.css')).toBe(false);
    // Local working directory remains untouched at v2
    expect(fs.readFileSync(path.join(dir, 'index.php'), 'utf8')).toBe('<?php echo "v2"; ?>');

    // Git hook install / remove preserves existing script content
    const hookPath = path.join(dir, '.git', 'hooks', 'post-commit');
    fs.writeFileSync(hookPath, '#!/bin/sh\necho "custom existing hook"\n', 'utf8');
    await installGitHook(dir, 'post-commit');
    const gitInfo = await getGitStatus(dir);
    expect(gitInfo.activeHook).toBe('post-commit');
    const hookText = fs.readFileSync(hookPath, 'utf8');
    expect(hookText).toContain('custom existing hook');
    expect(hookText).toContain('pushftp push --yes');

    await removeGitHook(dir);
    const afterRemove = fs.readFileSync(hookPath, 'utf8');
    expect(afterRemove).toContain('custom existing hook');
    expect(afterRemove).not.toContain('pushftp push');
  }, 15_000);
});
