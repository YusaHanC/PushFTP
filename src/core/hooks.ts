import fs from 'node:fs';
import path from 'node:path';
import { getGitRoot } from './git';
import type { GitHookType } from './types';

const START_MARKER = '# pushftp-hook-start';
const END_MARKER = '# pushftp-hook-end';

function buildHookBlock(hookType: GitHookType): string {
  return [
    START_MARKER,
    `# Auto-deploy via PushFTP (${hookType})`,
    'if command -v pushftp >/dev/null 2>&1; then',
    '  pushftp push --yes',
    'elif [ -f "./node_modules/.bin/pushftp" ]; then',
    '  ./node_modules/.bin/pushftp push --yes',
    'else',
    '  npx --no-install pushftp push --yes',
    'fi',
    END_MARKER
  ].join('\n');
}

function stripHookBlock(content: string): string {
  const regex = new RegExp(`${START_MARKER}[\\s\\S]*?${END_MARKER}\\r?\\n?`, 'g');
  return content.replace(regex, '').trimEnd();
}

export async function installGitHook(projectDir: string, hookType: GitHookType): Promise<void> {
  const gitRoot = await getGitRoot(projectDir);
  if (!gitRoot) {
    throw new Error('Not a Git repository.');
  }

  // Remove any previous pushftp hook block from both hook files first
  await removeGitHook(projectDir);

  const hooksDir = path.join(gitRoot, '.git', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const hookFile = path.join(hooksDir, hookType);

  let existing = '';
  if (fs.existsSync(hookFile)) {
    existing = stripHookBlock(fs.readFileSync(hookFile, 'utf8'));
  }

  const header = existing.startsWith('#!') ? '' : '#!/bin/sh\n';
  const body = existing ? `${existing}\n\n${buildHookBlock(hookType)}\n` : `${header}${buildHookBlock(hookType)}\n`;
  fs.writeFileSync(hookFile, body, { mode: 0o755 });
}

export async function removeGitHook(projectDir: string): Promise<void> {
  const gitRoot = await getGitRoot(projectDir);
  if (!gitRoot) return;

  const hookTypes: GitHookType[] = ['post-commit', 'pre-push'];
  for (const hookType of hookTypes) {
    const hookFile = path.join(gitRoot, '.git', 'hooks', hookType);
    if (!fs.existsSync(hookFile)) continue;
    const raw = fs.readFileSync(hookFile, 'utf8');
    if (!raw.includes(START_MARKER)) continue;

    const cleaned = stripHookBlock(raw);
    if (!cleaned || cleaned === '#!/bin/sh') {
      fs.unlinkSync(hookFile);
    } else {
      fs.writeFileSync(hookFile, cleaned + '\n', { mode: 0o755 });
    }
  }
}
