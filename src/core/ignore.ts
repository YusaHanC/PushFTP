import fs from 'node:fs';
import path from 'node:path';
import ignore, { Ignore } from 'ignore';
import {
  CONFIG_FILENAME,
  CREDENTIALS_FILENAME,
  FTPIGNORE_FILENAME,
  STATE_FILENAME
} from './config';
import type { ProjectConfig } from './types';

const ALWAYS_IGNORED = [
  '.git/',
  '.git',
  CONFIG_FILENAME,
  CREDENTIALS_FILENAME,
  STATE_FILENAME,
  FTPIGNORE_FILENAME,
  '.DS_Store',
  'Thumbs.db'
];

function readIgnoreLines(filePath: string): string[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

/**
 * Builds a matcher combining internal safety exclusions, optional .gitignore,
 * project config ignore patterns, and optional .ftpignore overrides.
 */
export function createIgnoreMatcher(projectDir: string, config: ProjectConfig): Ignore {
  const ig = ignore();

  ig.add(ALWAYS_IGNORED);

  if (config.respectGitignore) {
    ig.add(readIgnoreLines(path.join(projectDir, '.gitignore')));
  }

  if (Array.isArray(config.ignore) && config.ignore.length > 0) {
    ig.add(config.ignore);
  }

  // .ftpignore is applied last so users can explicitly ignore or unignore (!pattern) files
  ig.add(readIgnoreLines(path.join(projectDir, FTPIGNORE_FILENAME)));

  return ig;
}
