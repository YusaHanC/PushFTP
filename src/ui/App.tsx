import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  FolderOpen,
  History,
  Rocket,
  Settings,
  UploadCloud
} from 'lucide-react';
import type {
  DeployProgressEvent,
  DeployResult,
  GitHookType,
  Language,
  ProjectConfig,
  ProjectOverview,
  UserPreferences
} from '../core/types';
import type { PreviewState } from '../electron/preload';
import { APP_BRAND, t } from '../i18n';
import { DeployView } from './components/DeployView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { basenameOf } from './utils';

type Tab = 'deploy' | 'history' | 'settings';

const CLOSED_PREVIEW: PreviewState = { open: false, projectDir: null, lastReloadAt: null };

export const App: React.FC = () => {
  const [prefs, setPrefs] = useState<UserPreferences>({ language: 'tr', recentProjects: [] });
  const [projectDir, setProjectDir] = useState<string | null>(null);
  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [tab, setTab] = useState<Tab>('deploy');
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [autoPush, setAutoPush] = useState(false);
  const [progress, setProgress] = useState<DeployProgressEvent | null>(null);
  const [lastResult, setLastResult] = useState<DeployResult | null>(null);
  const [deployMessage, setDeployMessage] = useState('');
  const [preview, setPreview] = useState<PreviewState>(CLOSED_PREVIEW);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [loadingDir, setLoadingDir] = useState<string | null>(null);
  // Every project switch gets a number; answers from an older switch are dropped
  const loadSeq = useRef(0);
  // The project whose background updates (file watcher, auto-push) may replace the screen
  const activeDirRef = useRef<string | null>(null);

  const lang: Language = prefs.language;

  const loadProject = useCallback(async (dir: string) => {
    const seq = ++loadSeq.current;
    activeDirRef.current = null;
    setProjectDir(dir);
    // Never show the previous project's files under the new project's name
    setOverview(null);
    setLoadingDir(dir);
    setProgress(null);
    setLastResult(null);
    // Everything below belongs to one project: a newly selected folder starts clean
    setDeployMessage('');
    setSettingsNotice(null);
    setAutoPush(false);
    try {
      const data = await window.pushftp.getOverview(dir);
      if (seq !== loadSeq.current) return;
      activeDirRef.current = data.projectDir;
      setOverview(data);
      setTab(data.initialized ? 'deploy' : 'settings');
    } catch {
      // Folder vanished or cannot be read: fall back to the folder picker
    } finally {
      if (seq === loadSeq.current) {
        setLoadingDir(null);
        // The main process moved this folder to the top of the recent list
        void window.pushftp.getPreferences().then(setPrefs);
      }
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    if (!projectDir) return;
    const seq = loadSeq.current;
    const data = await window.pushftp.getOverview(projectDir);
    if (seq !== loadSeq.current) return;
    setOverview(data);
  }, [projectDir]);

  useEffect(() => {
    void window.pushftp.getInitialState().then(async (state) => {
      setPrefs(state.preferences);
      if (state.projectDir) {
        await loadProject(state.projectDir);
      }
      setAutoPush(state.autoPush);
    });

    const unsubscribers = [
      window.pushftp.onDeployProgress((ev) => {
        setProgress(ev);
        if (ev.phase === 'connecting' || ev.phase === 'uploading' || ev.phase === 'deleting') {
          setBusy(true);
        }
      }),
      window.pushftp.onOverviewUpdated((updated) => {
        // A rescan of the previous project can finish after a switch: ignore it
        if (updated.projectDir === activeDirRef.current) {
          setOverview(updated);
        }
      }),
      window.pushftp.onDeployResult((res) => {
        setLastResult(res);
        setBusy(false);
      }),
      window.pushftp.onPreviewState((state) => setPreview(state)),
      window.pushftp.onAutoPushState((enabled) => setAutoPush(enabled))
    ];

    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [loadProject]);

  const handleChooseFolder = async () => {
    setMenuOpen(false);
    const chosen = await window.pushftp.pickFolder();
    if (chosen) {
      await loadProject(chosen);
    }
  };

  const handleSwitchLanguage = async (next: Language) => {
    const updated = await window.pushftp.setLanguage(next);
    setPrefs(updated);
  };

  const handleToggleAutoPush = async () => {
    const next = await window.pushftp.setAutoPush(!autoPush);
    setAutoPush(next);
  };

  const handleDeploy = async (opts?: { dryRun?: boolean; forceAll?: boolean }) => {
    if (!projectDir) return;
    setBusy(true);
    setLastResult(null);
    setProgress(null);
    try {
      const res = await window.pushftp.deploy(projectDir, {
        ...opts,
        message: opts?.dryRun ? undefined : deployMessage
      });
      setLastResult(res);
      if (res.success && !res.dryRun) {
        setDeployMessage('');
      }
      await refreshOverview();
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (commitSha: string) => {
    if (!projectDir) return;
    setBusy(true);
    setLastResult(null);
    setProgress(null);
    setTab('deploy');
    try {
      const res = await window.pushftp.rollback(projectDir, commitSha);
      setLastResult(res);
      await refreshOverview();
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPreview = async () => {
    if (!projectDir || !overview) return;
    if (!overview.config.siteUrl) {
      setSettingsNotice(t(lang, 'livePreviewNeedsUrl'));
      setTab('settings');
      return;
    }
    const res = await window.pushftp.openPreview(projectDir);
    setAutoPush(res.autoPush);
    if (!res.ok) {
      setSettingsNotice(t(lang, 'livePreviewNeedsUrl'));
      setTab('settings');
    }
  };

  const handleSaveSettings = async (payload: {
    config: ProjectConfig;
    username: string;
    password: string;
    privateKeyPath: string;
    hookType: GitHookType | null;
  }) => {
    if (!projectDir) return;
    const updated = await window.pushftp.saveSettings({
      projectDir,
      config: payload.config,
      credentials: {
        username: payload.username,
        password: payload.password,
        privateKeyPath: payload.privateKeyPath || undefined
      },
      hookType: payload.hookType
    });
    setOverview(updated);
    setSettingsNotice(null);
  };

  const previewForThisProject = preview.open && preview.projectDir === overview?.projectDir;

  return (
    <div className="app-shell" onClick={() => menuOpen && setMenuOpen(false)}>
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-mark">
              <UploadCloud size={14} />
            </span>
            <span>{APP_BRAND}</span>
          </div>

          <span className="divider-slash">/</span>

          <div className="project-picker" onClick={(e) => e.stopPropagation()}>
            <button
              className="project-btn"
              onClick={() => setMenuOpen((o) => !o)}
              type="button"
            >
              <FolderOpen size={14} />
              <span>{projectDir ? basenameOf(projectDir) : t(lang, 'selectProject')}</span>
              <ChevronDown size={13} color="var(--text-dim)" />
            </button>

            {menuOpen && (
              <div className="dropdown-menu">
                <button className="dropdown-item" onClick={handleChooseFolder}>
                  <span className="dropdown-item-name">+ {t(lang, 'chooseFolderBtn')}</span>
                </button>

                {prefs.recentProjects.length > 0 && (
                  <>
                    <div className="dropdown-divider" />
                    <div className="dropdown-label">{t(lang, 'recentProjects')}</div>
                    {prefs.recentProjects.map((dir) => (
                      <button
                        key={dir}
                        className="dropdown-item"
                        onClick={() => {
                          setMenuOpen(false);
                          void loadProject(dir);
                        }}
                      >
                        <span className="dropdown-item-name">{basenameOf(dir)}</span>
                        <span className="dropdown-item-path">{dir}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="topbar-right">
          {overview && (
            <nav className="nav-tabs">
              <button
                className={`nav-tab ${tab === 'deploy' ? 'active' : ''}`}
                onClick={() => setTab('deploy')}
              >
                <Rocket size={13} />
                {t(lang, 'navDeploy')}
              </button>
              <button
                className={`nav-tab ${tab === 'history' ? 'active' : ''}`}
                onClick={() => setTab('history')}
              >
                <History size={13} />
                {t(lang, 'navHistory')}
              </button>
              <button
                className={`nav-tab ${tab === 'settings' ? 'active' : ''}`}
                onClick={() => setTab('settings')}
              >
                <Settings size={13} />
                {t(lang, 'navSettings')}
              </button>
            </nav>
          )}

          <div className="lang-toggle">
            <button
              className={`lang-btn ${lang === 'tr' ? 'active' : ''}`}
              onClick={() => handleSwitchLanguage('tr')}
            >
              TR
            </button>
            <button
              className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
              onClick={() => handleSwitchLanguage('en')}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {!overview && loadingDir ? (
          <div className="loading-state" role="status" aria-live="polite">
            <span className="loading-track" aria-hidden="true">
              <span className="loading-runner" />
            </span>
            <p className="loading-title">{basenameOf(loadingDir)}</p>
            <p className="loading-desc">{t(lang, 'loadingProject')}</p>
          </div>
        ) : !overview ? (
          <div className="empty-state">
            <div className="empty-icon">
              <FolderOpen size={20} />
            </div>
            <h2 className="empty-title">{t(lang, 'noProjectTitle')}</h2>
            <p className="empty-desc">{t(lang, 'noProjectDesc')}</p>
            <button className="btn btn-primary" onClick={handleChooseFolder}>
              <FolderOpen size={15} />
              {t(lang, 'chooseFolderBtn')}
            </button>
          </div>
        ) : tab === 'deploy' ? (
          <DeployView
            key={overview.projectDir}
            lang={lang}
            overview={overview}
            busy={busy}
            autoPush={autoPush}
            previewOpen={previewForThisProject}
            progress={progress}
            lastResult={lastResult}
            message={deployMessage}
            onMessageChange={setDeployMessage}
            onRefresh={refreshOverview}
            onToggleAutoPush={handleToggleAutoPush}
            onOpenPreview={handleOpenPreview}
            onDeploy={handleDeploy}
            onOpenSettings={() => setTab('settings')}
          />
        ) : tab === 'history' ? (
          <HistoryView
            lang={lang}
            history={overview.history}
            busy={busy}
            onRollback={handleRollback}
          />
        ) : (
          <SettingsView
            key={overview.projectDir}
            lang={lang}
            overview={overview}
            notice={settingsNotice}
            onSave={handleSaveSettings}
            onTestConnection={async ({ config, username, password, privateKeyPath }) =>
              window.pushftp.testConnection(projectDir!, config, {
                username,
                password,
                privateKeyPath: privateKeyPath || undefined
              })
            }
          />
        )}
      </main>

      <footer className="app-footer">
        <span className="footer-live">
          {overview && (
            <>
              <span className="live-dot" aria-hidden="true" />
              {t(lang, 'liveWatching')}
              {previewForThisProject && preview.lastReloadAt
                ? ` · ${t(lang, 'livePreviewReloaded', {
                    time: new Date(preview.lastReloadAt).toLocaleTimeString()
                  })}`
                : ''}
            </>
          )}
        </span>
        <span className="powered-by">
          {t(lang, 'poweredBy')} <strong>YusaHanC</strong>
        </span>
      </footer>
    </div>
  );
};
