import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GitHookType, GitStatusInfo } from './types';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    env: env ?? process.env,
    maxBuffer: 10 * 1024 * 1024
  });
  return stdout.trim();
}

export async function getGitRoot(projectDir: string): Promise<string | null> {
  try {
    const root = await runGit(projectDir, ['rev-parse', '--show-toplevel']);
    return root ? path.resolve(root) : null;
  } catch {
    return null;
  }
}

export function detectActiveHook(gitRoot: string): GitHookType | null {
  const hookTypes: GitHookType[] = ['post-commit', 'pre-push'];
  for (const hookType of hookTypes) {
    const hookFile = path.join(gitRoot, '.git', 'hooks', hookType);
    if (fs.existsSync(hookFile)) {
      const content = fs.readFileSync(hookFile, 'utf8');
      if (content.includes('# pushftp-hook-start')) {
        return hookType;
      }
    }
  }
  return null;
}

export async function getGitStatus(projectDir: string): Promise<GitStatusInfo> {
  const gitRoot = await getGitRoot(projectDir);
  if (!gitRoot) {
    return { isRepo: false, activeHook: null };
  }

  // Independent read-only queries: run them side by side instead of one after another
  const optional = (args: string[]) => runGit(projectDir, args).catch(() => undefined);
  const [branch, commitSha, lastMessage, porcelain] = await Promise.all([
    optional(['rev-parse', '--abbrev-ref', 'HEAD']),
    optional(['rev-parse', 'HEAD']), // fails when the repo has no commits yet
    optional(['log', '-1', '--pretty=%s']),
    optional(['status', '--porcelain'])
  ]);

  return {
    isRepo: true,
    branch,
    commitSha,
    commitShort: commitSha?.slice(0, 7),
    commitMessage: commitSha ? lastMessage : undefined,
    hasUncommittedChanges: Boolean(porcelain && porcelain.length > 0),
    activeHook: detectActiveHook(gitRoot)
  };
}

export interface CommitSnapshot {
  tempRoot: string;
  projectSnapshotDir: string;
  commitSha: string;
  commitShort: string;
  commitMessage?: string;
  cleanup: () => void;
}

/**
 * Extracts a Git commit cleanly into an isolated temporary directory without
 * touching the user's working tree or .git/index.
 */
export async function createCommitSnapshot(
  projectDir: string,
  commitRef = 'HEAD'
): Promise<CommitSnapshot> {
  const gitRoot = await getGitRoot(projectDir);
  if (!gitRoot) {
    throw new Error('Not a Git repository.');
  }

  const commitSha = await runGit(gitRoot, ['rev-parse', '--verify', `${commitRef}^{commit}`]);
  let commitMessage: string | undefined;
  try {
    commitMessage = await runGit(gitRoot, ['log', '-1', '--pretty=%s', commitSha]);
  } catch {
    commitMessage = undefined;
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-snap-'));
  const tempIndex = path.join(tempRoot, 'index');
  const treeDir = path.join(tempRoot, 'tree');
  fs.mkdirSync(treeDir, { recursive: true });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_INDEX_FILE: tempIndex
  };

  try {
    await runGit(gitRoot, ['read-tree', commitSha], env);
    const prefix = treeDir.replace(/\\/g, '/') + '/';
    await runGit(gitRoot, ['checkout-index', '-a', '-f', `--prefix=${prefix}`], env);
  } catch (err) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw err;
  }

  const relProjectFromGitRoot = path.relative(gitRoot, path.resolve(projectDir));
  const projectSnapshotDir = relProjectFromGitRoot
    ? path.join(treeDir, relProjectFromGitRoot)
    : treeDir;

  if (!fs.existsSync(projectSnapshotDir)) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw new Error(`Project directory did not exist at commit ${commitSha.slice(0, 7)}.`);
  }

  return {
    tempRoot,
    projectSnapshotDir,
    commitSha,
    commitShort: commitSha.slice(0, 7),
    commitMessage,
    cleanup: () => {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  };
}
