import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createIgnoreMatcher } from './ignore';
import type { DeployState, FileChange, ProjectConfig, TrackedFileEntry } from './types';

function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export interface ScannedTree {
  deployRootDir: string;
  files: Record<string, TrackedFileEntry>;
}

export interface ScanOptions {
  /**
   * Entries from the last deploy (keyed like the result). A file whose size and mtime
   * still match reuses the stored hash instead of being read again.
   */
  previous?: Record<string, TrackedFileEntry>;
}

/**
 * A file modified this recently may still be written within the same mtime tick
 * (the "racy" case git also guards against): such files are always read and hashed.
 */
const RACY_WINDOW_MS = 2000;
const HASH_CONCURRENCY = 8;
const MAX_CACHED_HASHES = 50_000;

/** Hashes computed in this process, keyed by absolute path, valid while size + mtime match */
const hashCache = new Map<string, TrackedFileEntry>();

function rememberHash(fullPath: string, entry: TrackedFileEntry): void {
  if (hashCache.size >= MAX_CACHED_HASHES) {
    hashCache.clear();
  }
  hashCache.set(fullPath, entry);
}

/** Exposed for tests: forget every hash computed so far in this process */
export function clearHashCache(): void {
  hashCache.clear();
}

/**
 * Recursively scans the target deploy directory and returns relative POSIX paths
 * paired with their SHA-256 hash, size, and mtime.
 *
 * Files are only read when their size or mtime changed since they were last hashed,
 * so re-opening a project or rescanning after a save stays fast on large sites.
 */
export async function scanLocalFiles(
  projectDir: string,
  config: ProjectConfig,
  overrideProjectDir?: string,
  options?: ScanOptions
): Promise<ScannedTree> {
  const baseProjectDir = path.resolve(overrideProjectDir ?? projectDir);
  const deployRootDir = path.resolve(baseProjectDir, config.localDir || '.');

  if (!fs.existsSync(deployRootDir)) {
    throw new Error(`Local directory does not exist: ${deployRootDir}`);
  }

  // Load ignore rules from the real project directory (fallback to override if needed)
  const ig = createIgnoreMatcher(projectDir, config);
  const found: Array<{ fullPath: string; relPath: string }> = [];

  // Async fs calls keep the Electron main process responsive while large folders are scanned
  async function walk(currentDir: string): Promise<void> {
    const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relFromProject = path
        .relative(baseProjectDir, fullPath)
        .split(path.sep)
        .join('/');

      if (!relFromProject) continue;

      if (entry.isDirectory()) {
        if (ig.ignores(relFromProject + '/')) {
          continue;
        }
        await walk(fullPath);
      } else if (entry.isFile()) {
        if (ig.ignores(relFromProject)) {
          continue;
        }
        const relFromDeployRoot = path
          .relative(deployRootDir, fullPath)
          .split(path.sep)
          .join('/');

        if (!relFromDeployRoot || relFromDeployRoot.startsWith('..')) {
          continue;
        }

        found.push({ fullPath, relPath: relFromDeployRoot });
      }
    }
  }

  await walk(deployRootDir);

  const previous = options?.previous ?? {};
  const results: TrackedFileEntry[] = new Array(found.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < found.length) {
      const index = next++;
      const { fullPath, relPath } = found[index];
      const stat = await fs.promises.stat(fullPath);
      const size = stat.size;
      const mtimeMs = stat.mtimeMs;
      const settled = Date.now() - mtimeMs > RACY_WINDOW_MS;

      let sha256: string | undefined;
      if (settled) {
        const cached = hashCache.get(fullPath);
        const prev = previous[relPath];
        if (cached && cached.size === size && cached.mtimeMs === mtimeMs) {
          sha256 = cached.sha256;
        } else if (prev && prev.sha256 && prev.size === size && prev.mtimeMs === mtimeMs) {
          sha256 = prev.sha256;
        }
      }

      if (!sha256) {
        sha256 = await hashFileSha256(fullPath);
      }

      const entry: TrackedFileEntry = { sha256, size, mtimeMs };
      if (settled) {
        rememberHash(fullPath, entry);
      }
      results[index] = entry;
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(HASH_CONCURRENCY, found.length) }, () => worker())
  );

  // Keep the walk order so state files and diffs stay deterministic
  const files: Record<string, TrackedFileEntry> = {};
  found.forEach(({ relPath }, index) => {
    files[relPath] = results[index];
  });
  return { deployRootDir, files };
}

export function computeDiff(
  currentFiles: Record<string, TrackedFileEntry>,
  previousState: DeployState,
  options?: { forceAll?: boolean; includeDeletes?: boolean }
): {
  changes: FileChange[];
  unchangedCount: number;
  totalTrackedBytes: number;
  uploadBytes: number;
} {
  const forceAll = Boolean(options?.forceAll);
  const includeDeletes = options?.includeDeletes ?? true;
  const prevFiles = previousState.files ?? {};

  const changes: FileChange[] = [];
  let unchangedCount = 0;
  let totalTrackedBytes = 0;
  let uploadBytes = 0;

  const sortedCurrentPaths = Object.keys(currentFiles).sort((a, b) => a.localeCompare(b));
  for (const relPath of sortedCurrentPaths) {
    const entry = currentFiles[relPath];
    totalTrackedBytes += entry.size;

    const prev = prevFiles[relPath];
    if (!prev) {
      changes.push({ path: relPath, kind: 'added', size: entry.size, sha256: entry.sha256 });
      uploadBytes += entry.size;
    } else if (forceAll || prev.sha256 !== entry.sha256) {
      changes.push({ path: relPath, kind: 'modified', size: entry.size, sha256: entry.sha256 });
      uploadBytes += entry.size;
    } else {
      unchangedCount += 1;
    }
  }

  if (includeDeletes) {
    const sortedPrevPaths = Object.keys(prevFiles).sort((a, b) => a.localeCompare(b));
    for (const relPath of sortedPrevPaths) {
      if (!currentFiles[relPath]) {
        changes.push({
          path: relPath,
          kind: 'deleted',
          size: prevFiles[relPath].size
        });
      }
    }
  }

  return { changes, unchangedCount, totalTrackedBytes, uploadBytes };
}
