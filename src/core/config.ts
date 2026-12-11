import fs from 'node:fs';
import path from 'node:path';
import {
  DeployState,
  Language,
  ProjectConfig,
  ServerCredentials,
  UserPreferences
} from './types';
import { decryptSecretJson, encryptSecretJson, getGlobalPushFtpDir } from './crypto';
import { BASE_IGNORE, detectProjectProfile } from './profile';

export const CONFIG_FILENAME = 'pushftp.json';
export const CREDENTIALS_FILENAME = '.pushftp.credentials.json';
export const STATE_FILENAME = '.pushftp.state.json';
export const FTPIGNORE_FILENAME = '.ftpignore';
const PREFERENCES_FILENAME = 'preferences.json';

export function getDefaultPort(protocol: ProjectConfig['protocol']): number {
  return protocol === 'sftp' ? 22 : 21;
}

function baseDefaultConfig(projectDir: string): ProjectConfig {
  return {
    version: 1,
    name: path.basename(path.resolve(projectDir)) || 'my-site',
    protocol: 'ftp',
    host: '',
    port: 21,
    remotePath: '',
    localDir: '.',
    mode: 'working',
    buildCommand: '',
    deleteRemoved: false,
    respectGitignore: true,
    allowInsecureTls: false,
    ignore: [...BASE_IGNORE],
    siteUrl: ''
  };
}

/**
 * Settings for a project that has no pushftp.json yet, tailored to what the folder
 * contains (WordPress, Laravel, PHP, static HTML, Vite, Next.js export ...).
 */
export function createDefaultConfig(projectDir: string): ProjectConfig {
  const profile = detectProjectProfile(projectDir);
  return {
    ...baseDefaultConfig(projectDir),
    localDir: profile.localDir,
    buildCommand: profile.buildCommand,
    ignore: profile.ignore
  };
}

/**
 * Normalizes the public site address used by Live Preview.
 * "example.com" -> "http://example.com" ; anything that is not http(s) is rejected.
 */
export function normalizeSiteUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.toString();
  } catch {
    return '';
  }
}

export function isProjectInitialized(projectDir: string): boolean {
  return fs.existsSync(path.join(projectDir, CONFIG_FILENAME));
}

export function loadProjectConfig(projectDir: string): ProjectConfig {
  const filePath = path.join(projectDir, CONFIG_FILENAME);
  if (!fs.existsSync(filePath)) {
    return createDefaultConfig(projectDir);
  }
  const defaults = baseDefaultConfig(projectDir);
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ProjectConfig>;
    return {
      ...defaults,
      ...raw,
      port: Number(raw.port) || getDefaultPort(raw.protocol ?? defaults.protocol),
      ignore: Array.isArray(raw.ignore) ? raw.ignore : defaults.ignore
    };
  } catch {
    return defaults;
  }
}

export function saveProjectConfig(projectDir: string, config: ProjectConfig): void {
  const filePath = path.join(projectDir, CONFIG_FILENAME);
  const clean: ProjectConfig = {
    version: 1,
    name: config.name.trim() || path.basename(path.resolve(projectDir)),
    protocol: config.protocol,
    host: config.host.trim(),
    port: Number(config.port) || getDefaultPort(config.protocol),
    remotePath: normalizeRemotePath(config.remotePath),
    localDir: config.localDir.trim() || '.',
    mode: config.mode === 'committed' ? 'committed' : 'working',
    buildCommand: config.buildCommand?.trim() || '',
    deleteRemoved: Boolean(config.deleteRemoved),
    respectGitignore: config.respectGitignore !== false,
    allowInsecureTls: Boolean(config.allowInsecureTls),
    ignore: (config.ignore ?? []).map((s) => s.trim()).filter(Boolean),
    siteUrl: normalizeSiteUrl(config.siteUrl)
  };
  fs.writeFileSync(filePath, JSON.stringify(clean, null, 2) + '\n', 'utf8');
  ensureGitignoreSafety(projectDir);
}

export function loadCredentials(projectDir: string): ServerCredentials | null {
  const filePath = path.join(projectDir, CREDENTIALS_FILENAME);
  let stored: ServerCredentials | null = null;
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    stored = decryptSecretJson<ServerCredentials>(raw);
  }

  const envUser = process.env.PUSHFTP_USERNAME;
  const envPass = process.env.PUSHFTP_PASSWORD;
  const envKey = process.env.PUSHFTP_PRIVATE_KEY;

  if (!stored && !envUser) {
    return null;
  }

  return {
    username: envUser || stored?.username || '',
    password: envPass ?? stored?.password,
    privateKeyPath: envKey || stored?.privateKeyPath,
    passphrase: process.env.PUSHFTP_PASSPHRASE ?? stored?.passphrase
  };
}

export function saveCredentials(projectDir: string, creds: ServerCredentials): void {
  const filePath = path.join(projectDir, CREDENTIALS_FILENAME);
  const existing = loadCredentials(projectDir);
  const merged: ServerCredentials = {
    username: creds.username.trim(),
    password: creds.password !== undefined && creds.password !== '' ? creds.password : existing?.password,
    privateKeyPath: creds.privateKeyPath?.trim() || undefined,
    passphrase:
      creds.passphrase !== undefined && creds.passphrase !== ''
        ? creds.passphrase
        : existing?.passphrase
  };
  fs.writeFileSync(filePath, encryptSecretJson(merged) + '\n', { mode: 0o600 });
  ensureGitignoreSafety(projectDir);
}

export function computeTargetKey(config: ProjectConfig): string {
  return `${config.protocol}://${config.host.trim().toLowerCase()}:${config.port}${normalizeRemotePath(config.remotePath)}`;
}

export function loadDeployState(projectDir: string, config: ProjectConfig): { state: DeployState; exists: boolean } {
  const targetKey = computeTargetKey(config);
  const filePath = path.join(projectDir, STATE_FILENAME);
  const empty: DeployState = {
    version: 1,
    targetKey,
    files: {},
    history: []
  };

  if (!fs.existsSync(filePath)) {
    return { state: empty, exists: false };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<DeployState>;
    // If the user switched server host or remotePath, reset file diff map so everything pushes cleanly to the new server
    const sameTarget = parsed.targetKey === targetKey;
    return {
      exists: sameTarget,
      state: {
        version: 1,
        targetKey,
        lastDeployedAt: sameTarget ? parsed.lastDeployedAt : undefined,
        lastCommitSha: sameTarget ? parsed.lastCommitSha : undefined,
        lastBranch: sameTarget ? parsed.lastBranch : undefined,
        files: sameTarget && parsed.files ? parsed.files : {},
        history: Array.isArray(parsed.history) ? parsed.history : []
      }
    };
  } catch {
    return { state: empty, exists: false };
  }
}

export function saveDeployState(projectDir: string, state: DeployState): void {
  const filePath = path.join(projectDir, STATE_FILENAME);
  const trimmed: DeployState = {
    ...state,
    history: state.history.slice(0, 40)
  };
  fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2) + '\n', 'utf8');
  ensureGitignoreSafety(projectDir);
}

export function ensureGitignoreSafety(projectDir: string): void {
  const gitignorePath = path.join(projectDir, '.gitignore');
  const requiredEntries = [CREDENTIALS_FILENAME, STATE_FILENAME];

  if (!fs.existsSync(gitignorePath)) {
    // Only auto-create .gitignore if project is a git repository
    if (!fs.existsSync(path.join(projectDir, '.git'))) {
      return;
    }
    fs.writeFileSync(gitignorePath, requiredEntries.join('\n') + '\n', 'utf8');
    return;
  }

  const content = fs.readFileSync(gitignorePath, 'utf8');
  const lines = new Set(content.split(/\r?\n/).map((l) => l.trim()));
  const missing = requiredEntries.filter((entry) => !lines.has(entry));
  if (missing.length > 0) {
    const suffix = content.endsWith('\n') || content.length === 0 ? '' : '\n';
    fs.writeFileSync(gitignorePath, content + suffix + missing.join('\n') + '\n', 'utf8');
  }
}

export function normalizeRemotePath(remotePath: string): string {
  const trimmed = (remotePath || '/').trim().replace(/\\/g, '/');
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : '/' + trimmed;
  return withLeading.replace(/\/+$/, '') || '/';
}

export function loadPreferences(): UserPreferences {
  const prefPath = path.join(getGlobalPushFtpDir(), PREFERENCES_FILENAME);
  const defaults: UserPreferences = {
    language: 'tr',
    recentProjects: []
  };
  if (!fs.existsSync(prefPath)) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(prefPath, 'utf8')) as Partial<UserPreferences>;
    return {
      language: parsed.language === 'en' ? 'en' : 'tr',
      recentProjects: Array.isArray(parsed.recentProjects)
        ? parsed.recentProjects.filter((p) => typeof p === 'string' && fs.existsSync(p))
        : []
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(prefs: UserPreferences): UserPreferences {
  const prefPath = path.join(getGlobalPushFtpDir(), PREFERENCES_FILENAME);
  const clean: UserPreferences = {
    language: prefs.language === 'en' ? 'en' : 'tr',
    recentProjects: Array.from(new Set(prefs.recentProjects)).slice(0, 10)
  };
  fs.writeFileSync(prefPath, JSON.stringify(clean, null, 2) + '\n', 'utf8');
  return clean;
}

export function setLanguagePreference(language: Language): UserPreferences {
  const prefs = loadPreferences();
  return savePreferences({ ...prefs, language });
}

export function addRecentProject(projectDir: string): UserPreferences {
  const resolved = path.resolve(projectDir);
  const prefs = loadPreferences();
  const next = [resolved, ...prefs.recentProjects.filter((p) => p !== resolved)];
  return savePreferences({ ...prefs, recentProjects: next });
}
