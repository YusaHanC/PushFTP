import { contextBridge, ipcRenderer } from 'electron';
import type {
  DeployProgressEvent,
  DeployResult,
  GitHookType,
  Language,
  ProjectConfig,
  ProjectOverview,
  RemoteInspectResult,
  ServerCredentials,
  UserPreferences
} from '../core/types';

export interface SaveProjectPayload {
  projectDir: string;
  config: ProjectConfig;
  credentials: ServerCredentials;
  hookType: GitHookType | null;
}

export interface PushFtpBridge {
  getInitialState: () => Promise<{
    projectDir: string | null;
    preferences: UserPreferences;
    autoPush: boolean;
  }>;
  getPreferences: () => Promise<UserPreferences>;
  pickFolder: () => Promise<string | null>;
  pickKeyFile: () => Promise<string | null>;
  getOverview: (projectDir: string) => Promise<ProjectOverview>;
  setLanguage: (lang: Language) => Promise<UserPreferences>;
  setAutoPush: (enabled: boolean) => Promise<boolean>;
  saveSettings: (payload: SaveProjectPayload) => Promise<ProjectOverview>;
  testConnection: (
    projectDir: string,
    config: ProjectConfig,
    credentials: ServerCredentials
  ) => Promise<RemoteInspectResult>;
  deploy: (
    projectDir: string,
    options?: { dryRun?: boolean; forceAll?: boolean; message?: string }
  ) => Promise<DeployResult>;
  rollback: (projectDir: string, commitSha: string) => Promise<DeployResult>;
  openPreview: (projectDir: string) => Promise<OpenPreviewResult>;
  closePreview: () => Promise<boolean>;
  onDeployProgress: (cb: (event: DeployProgressEvent) => void) => () => void;
  onOverviewUpdated: (cb: (overview: ProjectOverview) => void) => () => void;
  onDeployResult: (cb: (result: DeployResult) => void) => () => void;
  onPreviewState: (cb: (state: PreviewState) => void) => () => void;
  onAutoPushState: (cb: (enabled: boolean) => void) => () => void;
}

export interface PreviewState {
  open: boolean;
  projectDir: string | null;
  lastReloadAt: string | null;
}

export interface OpenPreviewResult {
  ok: boolean;
  error?: string;
  url?: string;
  autoPush: boolean;
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => {
    cb(payload);
  };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: PushFtpBridge = {
  getInitialState: () => ipcRenderer.invoke('pushftp:get-initial-state'),
  getPreferences: () => ipcRenderer.invoke('pushftp:get-preferences'),
  pickFolder: () => ipcRenderer.invoke('pushftp:pick-folder'),
  pickKeyFile: () => ipcRenderer.invoke('pushftp:pick-key-file'),
  getOverview: (projectDir) => ipcRenderer.invoke('pushftp:get-overview', projectDir),
  setLanguage: (lang) => ipcRenderer.invoke('pushftp:set-language', lang),
  setAutoPush: (enabled) => ipcRenderer.invoke('pushftp:set-auto-push', enabled),
  saveSettings: (payload) => ipcRenderer.invoke('pushftp:save-settings', payload),
  testConnection: (projectDir, config, credentials) =>
    ipcRenderer.invoke('pushftp:test-connection', projectDir, config, credentials),
  deploy: (projectDir, options) => ipcRenderer.invoke('pushftp:deploy', projectDir, options),
  rollback: (projectDir, commitSha) => ipcRenderer.invoke('pushftp:rollback', projectDir, commitSha),
  openPreview: (projectDir) => ipcRenderer.invoke('pushftp:open-preview', projectDir),
  closePreview: () => ipcRenderer.invoke('pushftp:close-preview'),
  onDeployProgress: (cb) => subscribe<DeployProgressEvent>('pushftp:deploy-progress', cb),
  onOverviewUpdated: (cb) => subscribe<ProjectOverview>('pushftp:overview-updated', cb),
  onDeployResult: (cb) => subscribe<DeployResult>('pushftp:deploy-result', cb),
  onPreviewState: (cb) => subscribe<PreviewState>('pushftp:preview-state', cb),
  onAutoPushState: (cb) => subscribe<boolean>('pushftp:auto-push-state', cb)
};

contextBridge.exposeInMainWorld('pushftp', api);
