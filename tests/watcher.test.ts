import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  STATE_FILENAME,
  createDefaultConfig,
  saveProjectConfig,
  watchProjectFiles
} from '../src/core';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('PushFTP live file watcher (Ctrl+S)', () => {
  it('triggers on PHP/CSS save and ignores internal state file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-watch-'));
    dirs.push(dir);

    saveProjectConfig(dir, { ...createDefaultConfig(dir), host: 'ftp.example.com' });
    fs.writeFileSync(path.join(dir, 'index.php'), '<?php echo 1; ?>');

    let triggerCount = 0;
    const handle = watchProjectFiles(
      dir,
      () => {
        triggerCount += 1;
      },
      80
    );

    try {
      await new Promise((r) => setTimeout(r, 100));

      // State file update should NOT trigger watcher
      fs.writeFileSync(path.join(dir, STATE_FILENAME), '{}');
      await new Promise((r) => setTimeout(r, 200));
      expect(triggerCount).toBe(0);

      // Saving a PHP file (Ctrl+S) MUST trigger watcher
      fs.writeFileSync(path.join(dir, 'index.php'), '<?php echo 2; ?>');
      await new Promise((r) => setTimeout(r, 250));
      expect(triggerCount).toBeGreaterThanOrEqual(1);
    } finally {
      handle.close();
    }
  });
});
