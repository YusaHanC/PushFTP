import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import {
  addRecentProject,
  executeDeploy,
  getProjectOverview,
  installGitHook,
  loadCredentials,
  loadPreferences,
  loadProjectConfig,
  normalizeSiteUrl,
  removeGitHook,
  rollbackToCommit,
  saveCredentials,
  saveProjectConfig,
  setLanguagePreference,
  testServerConnection,
  watchProjectFiles,
  type DeployResult,
  type GitHookType,
  type Language,
  type ProjectConfig,
  type ServerCredentials,
  type WatchHandle
} from '../core';
import { t } from '../i18n';

let mainWindow: BrowserWindow | null = null;
let activeProjectDir: string | null = null;
let activeWatcher: WatchHandle | null = null;
let autoPushEnabled = false;
let isDeploying = false;
let pendingRescan = false;

// Live Preview: a window showing the real website that reloads itself after every push
let previewWindow: BrowserWindow | null = null;
let previewProjectDir: string | null = null;
let previewPageTitle = '';
let previewLastReload: Date | null = null;
/** Host of the site shown in the preview, without a leading "www." */
let previewSiteHost = '';

function siteHostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isPreviewOpen(): boolean {
  return Boolean(previewWindow && !previewWindow.isDestroyed());
}

function sendPreviewState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('pushftp:preview-state', {
    open: isPreviewOpen(),
    projectDir: previewProjectDir,
    lastReloadAt: previewLastReload?.toISOString() ?? null
  });
}

function updatePreviewTitle(): void {
  if (!previewWindow || previewWindow.isDestroyed()) return;
  const lang = loadPreferences().language;
  const parts = [previewPageTitle || previewWindow.webContents.getURL(), `PushFTP ${t(lang, 'livePreview')}`];
  if (previewLastReload) {
    parts.push(`↻ ${previewLastReload.toLocaleTimeString()}`);
  }
  previewWindow.setTitle(parts.filter(Boolean).join(' — '));
}

function reloadPreviewFor(projectDir: string): void {
  if (!previewWindow || previewWindow.isDestroyed()) return;
  if (previewProjectDir !== path.resolve(projectDir)) return;
  // Bypass the browser cache so freshly uploaded CSS/JS/HTML is fetched again
  previewWindow.webContents.reloadIgnoringCache();
  previewLastReload = new Date();
  updatePreviewTitle();
  sendPreviewState();
}

function openLivePreview(projectDir: string): { ok: boolean; error?: string; url?: string } {
  const resolved = path.resolve(projectDir);
  const url = normalizeSiteUrl(loadProjectConfig(resolved).siteUrl);
  if (!url) {
    return { ok: false, error: 'missing-site-url' };
  }

  if (previewWindow && !previewWindow.isDestroyed()) {
    if (previewProjectDir !== resolved) {
      previewProjectDir = resolved;
      previewLastReload = null;
      previewSiteHost = siteHostOf(url);
      void previewWindow.loadURL(url);
    }
    if (previewWindow.isMinimized()) previewWindow.restore();
    previewWindow.show();
    previewWindow.focus();
    sendPreviewState();
    return { ok: true, url };
  }

  previewProjectDir = resolved;
  previewPageTitle = '';
  previewLastReload = null;
  previewSiteHost = siteHostOf(url);
  previewWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 360,
    minHeight: 360,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    title: 'PushFTP',
    webPreferences: {
      // The site is remote content: no Node, no preload, fully sandboxed
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: 'persist:pushftp-preview'
    }
  });

  // target="_blank" links open in the user's normal browser instead of a new Electron window
  previewWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) {
      void shell.openExternal(target);
    }
    return { action: 'deny' };
  });

  // Links to other sites open in the normal browser too; the preview stays on this site
  previewWindow.webContents.on('will-navigate', (event, target) => {
    const host = siteHostOf(target);
    if (host && host !== previewSiteHost) {
      event.preventDefault();
      if (/^https?:\/\//i.test(target)) {
        void shell.openExternal(target);
      }
    }
  });

  previewWindow.on('page-title-updated', (event, title) => {
    event.preventDefault();
    previewPageTitle = title;
    updatePreviewTitle();
  });

  previewWindow.on('closed', () => {
    previewWindow = null;
    previewProjectDir = null;
    previewLastReload = null;
    sendPreviewState();
  });

  void previewWindow.loadURL(url);
  updatePreviewTitle();
  sendPreviewState();
  return { ok: true, url };
}

function parseInitialProjectArg(): string | null {
  for (const arg of process.argv.slice(1)) {
    if (arg.startsWith('--project=')) {
      const target = path.resolve(arg.slice('--project='.length));
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        return target;
      }
    }
  }
  const prefs = loadPreferences();
  return prefs.recentProjects[0] ?? null;
}

async function runDeployWithBroadcast(
  projectDir: string,
  options?: {
    dryRun?: boolean;
    forceAll?: boolean;
    commitSha?: string;
    message?: string;
    auto?: boolean;
  }
): Promise<DeployResult> {
  isDeploying = true;
  try {
    const result = options?.commitSha
      ? await rollbackToCommit(projectDir, options.commitSha, {
          message: options.message,
          onProgress: (ev) => mainWindow?.webContents.send('pushftp:deploy-progress', ev)
        })
      : await executeDeploy(projectDir, {
          dryRun: options?.dryRun,
          forceAll: options?.forceAll,
          message: options?.message,
          auto: options?.auto,
          onProgress: (ev) => mainWindow?.webContents.send('pushftp:deploy-progress', ev)
        });

    mainWindow?.webContents.send('pushftp:deploy-result', result);
    if (result.success && !result.dryRun && result.uploaded.length + result.deleted.length > 0) {
      reloadPreviewFor(projectDir);
    }
    if (activeProjectDir === path.resolve(projectDir)) {
      const updated = await getProjectOverview(projectDir).catch(() => null);
      if (updated) {
        mainWindow?.webContents.send('pushftp:overview-updated', updated);
      }
    }
    return result;
  } finally {
    isDeploying = false;
    if (pendingRescan) {
      pendingRescan = false;
      void handleProjectFilesChanged(true);
    }
  }
}

async function handleProjectFilesChanged(allowAutoPush: boolean): Promise<void> {
  if (!activeProjectDir || !mainWindow || mainWindow.isDestroyed()) return;
  if (isDeploying) {
    pendingRescan = true;
    return;
  }

  try {
    const overview = await getProjectOverview(activeProjectDir);
    mainWindow.webContents.send('pushftp:overview-updated', overview);

    if (
      allowAutoPush &&
      autoPushEnabled &&
      overview.initialized &&
      overview.config.host &&
      overview.hasCredentials &&
      (overview.plan?.changes.length ?? 0) > 0
    ) {
      await runDeployWithBroadcast(activeProjectDir, { auto: true });
    }
  } catch {
    // Ignore transient read errors while editors perform atomic save/rename
  }
}

function setActiveProjectWatcher(projectDir: string | null): void {
  const resolved = projectDir ? path.resolve(projectDir) : null;
  if (resolved === activeProjectDir && activeWatcher) {
    return;
  }
  activeWatcher?.close();
  activeWatcher = null;
  if (resolved !== activeProjectDir && autoPushEnabled) {
    // Auto-Push belongs to one project: never carry it over to a newly selected project
    autoPushEnabled = false;
    mainWindow?.webContents.send('pushftp:auto-push-state', false);
  }
  activeProjectDir = resolved;

  if (resolved && fs.existsSync(resolved)) {
    activeWatcher = watchProjectFiles(resolved, () => {
      void handleProjectFilesChanged(true);
    });
  }
}

const IS_SMOKE_TEST = process.argv.includes('--smoke-test');

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 760,
    minHeight: 540,
    show: !IS_SMOKE_TEST,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    title: 'PushFTP',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devServerUrl = process.env.PUSHFTP_DEV_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    const rendererIndex = path.resolve(__dirname, '../renderer/index.html');
    void mainWindow.loadFile(rendererIndex);
  }

  mainWindow.on('focus', () => {
    void handleProjectFilesChanged(false);
  });

  if (IS_SMOKE_TEST) {
    mainWindow.webContents.once('did-fail-load', (_e, code, desc) => {
      console.error(`SMOKE_FAIL: ${code} ${desc}`);
      app.exit(1);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        await new Promise((r) => setTimeout(r, 400));
        const ok = await mainWindow!.webContents.executeJavaScript(
          'Boolean(window.pushftp && document.getElementById("root") && document.getElementById("root").children.length > 0)'
        );
        if (!ok) {
          console.error('SMOKE_FAIL: UI root or window.pushftp missing');
          app.exit(1);
          return;
        }
        console.log('SMOKE_OK');
        app.exit(0);
      } catch (err) {
        console.error('SMOKE_FAIL:', err);
        app.exit(1);
      }
    });
  }

  mainWindow.on('closed', () => {
    activeWatcher?.close();
    activeWatcher = null;
    mainWindow = null;
    if (previewWindow && !previewWindow.isDestroyed()) {
      previewWindow.close();
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('pushftp:get-initial-state', () => {
    const projectDir = parseInitialProjectArg();
    if (projectDir) {
      addRecentProject(projectDir);
      setActiveProjectWatcher(projectDir);
    }
    return {
      projectDir,
      preferences: loadPreferences(),
      autoPush: autoPushEnabled
    };
  });

  // Read-only: unlike get-initial-state it never switches the watched project back to the startup folder
  ipcMain.handle('pushftp:get-preferences', () => loadPreferences());

  ipcMain.handle('pushftp:pick-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    const chosen = path.resolve(res.filePaths[0]);
    addRecentProject(chosen);
    setActiveProjectWatcher(chosen);
    return chosen;
  });

  ipcMain.handle('pushftp:pick-key-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile']
    });
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return path.resolve(res.filePaths[0]);
  });

  ipcMain.handle('pushftp:get-overview', async (_event, projectDir: string) => {
    addRecentProject(projectDir);
    setActiveProjectWatcher(projectDir);
    return getProjectOverview(projectDir);
  });

  ipcMain.handle('pushftp:set-language', (_event, lang: Language) => {
    return setLanguagePreference(lang);
  });

  ipcMain.handle('pushftp:set-auto-push', (_event, enabled: boolean) => {
    autoPushEnabled = Boolean(enabled);
    if (autoPushEnabled) {
      void handleProjectFilesChanged(true);
    }
    return autoPushEnabled;
  });

  ipcMain.handle(
    'pushftp:save-settings',
    async (
      _event,
      payload: {
        projectDir: string;
        config: ProjectConfig;
        credentials: ServerCredentials;
        hookType: GitHookType | null;
      }
    ) => {
      const { projectDir, config, credentials, hookType } = payload;
      saveProjectConfig(projectDir, config);
      saveCredentials(projectDir, credentials);

      if (hookType) {
        await installGitHook(projectDir, hookType).catch(() => undefined);
      } else {
        await removeGitHook(projectDir).catch(() => undefined);
      }

      addRecentProject(projectDir);
      setActiveProjectWatcher(projectDir);
      return getProjectOverview(projectDir);
    }
  );

  ipcMain.handle(
    'pushftp:test-connection',
    async (
      _event,
      projectDir: string,
      config: ProjectConfig,
      credentials: ServerCredentials
    ) => {
      try {
        const stored = loadCredentials(projectDir);
        const mergedCreds: ServerCredentials = {
          username: credentials.username.trim(),
          password:
            credentials.password && credentials.password.length > 0
              ? credentials.password
              : stored?.password,
          privateKeyPath: credentials.privateKeyPath?.trim() || stored?.privateKeyPath,
          passphrase:
            credentials.passphrase && credentials.passphrase.length > 0
              ? credentials.passphrase
              : stored?.passphrase
        };
        return await testServerConnection(config, mergedCreds);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }
  );

  ipcMain.handle(
    'pushftp:deploy',
    async (
      _event,
      projectDir: string,
      options?: { dryRun?: boolean; forceAll?: boolean; message?: string }
    ) => {
      return runDeployWithBroadcast(projectDir, {
        dryRun: Boolean(options?.dryRun),
        forceAll: Boolean(options?.forceAll),
        message: typeof options?.message === 'string' ? options.message : undefined
      });
    }
  );

  ipcMain.handle(
    'pushftp:rollback',
    async (_event, projectDir: string, commitSha: string) => {
      return runDeployWithBroadcast(projectDir, { commitSha });
    }
  );

  ipcMain.handle('pushftp:open-preview', (_event, projectDir: string) => {
    const res = openLivePreview(projectDir);
    if (res.ok && !autoPushEnabled) {
      const resolved = path.resolve(projectDir);
      const config = loadProjectConfig(resolved);
      const creds = loadCredentials(resolved);
      // "Save -> it's on the site -> page reloads" needs Auto-Push; enable it when the project can push
      if (config.host.trim() && creds?.username) {
        autoPushEnabled = true;
      }
    }
    return { ...res, autoPush: autoPushEnabled };
  });

  ipcMain.handle('pushftp:close-preview', () => {
    if (previewWindow && !previewWindow.isDestroyed()) {
      previewWindow.close();
    }
    return true;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  activeWatcher?.close();
  activeWatcher = null;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
