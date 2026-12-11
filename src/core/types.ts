export type Language = 'tr' | 'en';

export type ProtocolType = 'ftp' | 'ftps' | 'sftp';

export type DeployMode = 'working' | 'committed';

export type GitHookType = 'post-commit' | 'pre-push';

export interface ProjectConfig {
  /** Schema version for future compatibility */
  version: 1;
  /** Display name of the project */
  name: string;
  /** Transport protocol */
  protocol: ProtocolType;
  /** FTP/SFTP server hostname or IP */
  host: string;
  /** Server port (21 for FTP/FTPS, 22 for SFTP) */
  port: number;
  /** Remote target directory (e.g. /public_html or /htdocs) */
  remotePath: string;
  /** Local subfolder to deploy relative to project root (default '.' for PHP/HTML/CSS) */
  localDir: string;
  /** Deploy source mode: working tree files or strictly committed Git HEAD */
  mode: DeployMode;
  /** Optional build command run before deployment (empty by default for PHP/HTML/CSS) */
  buildCommand?: string;
  /** Delete files on remote server that were removed locally */
  deleteRemoved: boolean;
  /** Respect .gitignore rules when scanning files */
  respectGitignore: boolean;
  /** Allow self-signed TLS certificates for FTPS shared hosting */
  allowInsecureTls: boolean;
  /** Additional glob/gitignore-style ignore patterns */
  ignore: string[];
  /** Public website URL opened by Live Preview (reloads itself after every push) */
  siteUrl?: string;
}

export interface ServerCredentials {
  username: string;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
}

export interface TrackedFileEntry {
  sha256: string;
  size: number;
  mtimeMs: number;
}

export interface DeployHistoryEntry {
  id: string;
  timestamp: string;
  commitSha?: string;
  commitShort?: string;
  commitMessage?: string;
  branch?: string;
  uploadedCount: number;
  deletedCount: number;
  bytesTransferred: number;
  durationMs: number;
  dryRun?: boolean;
  rolledBackFrom?: string;
  /** Deploy note written by the user or an AI agent, like a commit message */
  message?: string;
  /** True when the deploy was started automatically by a file save (watch / Auto-Push) */
  auto?: boolean;
  /** Files that went to the server in this deploy (capped, see MAX_HISTORY_FILES) */
  files?: DeployedFile[];
}

export interface DeployedFile {
  path: string;
  kind: ChangeKind;
}

export interface DeployState {
  version: 1;
  targetKey: string;
  lastDeployedAt?: string;
  lastCommitSha?: string;
  lastBranch?: string;
  files: Record<string, TrackedFileEntry>;
  history: DeployHistoryEntry[];
}

export interface GitStatusInfo {
  isRepo: boolean;
  branch?: string;
  commitSha?: string;
  commitShort?: string;
  commitMessage?: string;
  hasUncommittedChanges?: boolean;
  activeHook?: GitHookType | null;
}

export type ChangeKind = 'added' | 'modified' | 'deleted';

export interface FileChange {
  path: string;
  kind: ChangeKind;
  size: number;
  sha256?: string;
}

export interface DeployPlan {
  projectDir: string;
  deployRootDir: string;
  config: ProjectConfig;
  git: GitStatusInfo;
  stateExists: boolean;
  changes: FileChange[];
  unchangedCount: number;
  totalTrackedBytes: number;
  uploadBytes: number;
}

export type DeployPhase =
  | 'scanning'
  | 'building'
  | 'connecting'
  | 'uploading'
  | 'deleting'
  | 'saving'
  | 'done'
  | 'error';

export interface DeployProgressEvent {
  phase: DeployPhase;
  currentFile?: string;
  completedCount: number;
  totalCount: number;
  bytesTransferred: number;
  totalBytes: number;
  message?: string;
}

export interface DeployResult {
  success: boolean;
  dryRun: boolean;
  uploaded: string[];
  deleted: string[];
  skipped: number;
  bytesTransferred: number;
  durationMs: number;
  historyEntry?: DeployHistoryEntry;
  error?: string;
}

export interface UserPreferences {
  language: Language;
  recentProjects: string[];
}

export interface RemoteInspectResult {
  ok: boolean;
  error?: string;
  pwd?: string;
  directories?: string[];
  suggestedRemotePath?: string;
  remotePathExists?: boolean;
}

export interface ProjectOverview {
  projectDir: string;
  initialized: boolean;
  hasCredentials: boolean;
  config: ProjectConfig;
  credentialsMeta: {
    username: string;
    hasPassword: boolean;
    privateKeyPath?: string;
    hasPassphrase: boolean;
  };
  git: GitStatusInfo;
  plan?: DeployPlan;
  history: DeployHistoryEntry[];
  lastDeployedAt?: string;
  lastCommitShort?: string;
  /** What kind of project the folder looks like (used to prefill settings) */
  profile: ProjectProfile;
}

export type ProjectKind =
  | 'wordpress'
  | 'laravel'
  | 'php'
  | 'static'
  | 'next'
  | 'nuxt'
  | 'gatsby'
  | 'sveltekit'
  | 'astro'
  | 'vite'
  | 'cra'
  | 'vue-cli'
  | 'angular'
  | 'eleventy'
  | 'node-build'
  | 'unknown';

export type ProfileNote = 'profileNoteNext' | 'profileNoteLaravel' | 'profileNoteWordpress';

export interface ProjectProfile {
  kind: ProjectKind;
  /** Human readable name, e.g. "WordPress" or "Vite" */
  label: string;
  /** Folder whose contents go to the server */
  localDir: string;
  /** Command run before each deploy ('' = none) */
  buildCommand: string;
  /** Ignore patterns suited to this project type */
  ignore: string[];
  /** Short warnings worth showing to the user, as i18n keys */
  notes: ProfileNote[];
}
