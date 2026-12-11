import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultConfig, saveCredentials, saveProjectConfig } from '../src/core';

const CLI_BIN = path.resolve(__dirname, '../bin/pushftp.js');
const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-cli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('PushFTP CLI', () => {
  it('prints help with core git-like commands', () => {
    const out = execFileSync(process.execPath, [CLI_BIN, '--help'], { encoding: 'utf8' });
    expect(out).toContain('init');
    expect(out).toContain('push');
    expect(out).toContain('status');
    expect(out).toContain('diff');
    expect(out).toContain('rollback');
    expect(out).toContain('hook');
    expect(out).toContain('ui');
    expect(out).toContain('lang');
  });

  it('shows status and runs dry-run push on a PHP/HTML/CSS project', () => {
    const dir = makeTempProject();
    fs.writeFileSync(path.join(dir, 'index.php'), '<?php phpinfo(); ?>');
    fs.writeFileSync(path.join(dir, 'style.css'), 'body {}');

    const config = { ...createDefaultConfig(dir), host: 'ftp.example.com' };
    saveProjectConfig(dir, config);
    saveCredentials(dir, { username: 'demo', password: 'secret' });

    const statusOut = execFileSync(process.execPath, [CLI_BIN, 'status', '-d', dir], {
      encoding: 'utf8'
    });
    expect(statusOut).toContain('index.php');
    expect(statusOut).toContain('style.css');

    const dryOut = execFileSync(
      process.execPath,
      [CLI_BIN, 'push', '-d', dir, '--dry-run'],
      { encoding: 'utf8' }
    );
    expect(dryOut).toContain('index.php');
    expect(dryOut).toContain('style.css');
  });
});
