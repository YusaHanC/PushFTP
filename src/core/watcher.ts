import fs from 'node:fs';
import path from 'node:path';
import {
  CREDENTIALS_FILENAME,
  STATE_FILENAME,
  loadProjectConfig
} from './config';
import { createIgnoreMatcher } from './ignore';

export interface WatchHandle {
  close: () => void;
}

/**
 * Watches a project directory recursively for file saves (e.g. Ctrl+S in an editor),
 * filtering out ignored paths (.git, node_modules, local state/credentials) and debouncing.
 */
export function watchProjectFiles(
  projectDir: string,
  onChange: () => void,
  debounceMs = 300
): WatchHandle {
  const resolvedDir = path.resolve(projectDir);
  let timer: NodeJS.Timeout | null = null;
  let closed = false;

  const scheduleNotify = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) {
        onChange();
      }
    }, debounceMs);
  };

  let ig = createIgnoreMatcher(resolvedDir, loadProjectConfig(resolvedDir));

  const watcher = fs.watch(resolvedDir, { recursive: true }, (_eventType, rawFilename) => {
    if (closed) return;
    if (!rawFilename) {
      scheduleNotify();
      return;
    }

    const relPosix = String(rawFilename).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!relPosix) return;

    // Never re-trigger on our own state/credentials or git internals
    if (
      relPosix === STATE_FILENAME ||
      relPosix === CREDENTIALS_FILENAME ||
      relPosix === '.git' ||
      relPosix.startsWith('.git/')
    ) {
      return;
    }

    // Refresh ignore rules if user edited config or ignore files
    if (relPosix === 'pushftp.json' || relPosix === '.gitignore' || relPosix === '.ftpignore') {
      ig = createIgnoreMatcher(resolvedDir, loadProjectConfig(resolvedDir));
      scheduleNotify();
      return;
    }

    if (ig.ignores(relPosix)) {
      return;
    }

    scheduleNotify();
  });

  watcher.on('error', () => {
    // Ignore transient watcher errors on directory removal/rename
  });

  return {
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      watcher.close();
    }
  };
}
