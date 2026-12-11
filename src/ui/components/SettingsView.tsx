import React, { useEffect, useState } from 'react';
import { Check, FolderOpen, FolderSearch, Lock, Plug, Save } from 'lucide-react';
import type {
  GitHookType,
  Language,
  ProjectConfig,
  ProjectOverview,
  ProtocolType,
  RemoteInspectResult
} from '../../core/types';
import { t } from '../../i18n';

interface SettingsViewProps {
  lang: Language;
  overview: ProjectOverview;
  /** Message shown on top, e.g. "add a site URL for Live Preview" */
  notice?: string | null;
  onSave: (payload: {
    config: ProjectConfig;
    username: string;
    password: string;
    privateKeyPath: string;
    hookType: GitHookType | null;
  }) => Promise<void>;
  onTestConnection: (payload: {
    config: ProjectConfig;
    username: string;
    password: string;
    privateKeyPath: string;
  }) => Promise<RemoteInspectResult>;
}

const DEFAULT_REMOTE_PRESETS = ['/htdocs', '/public_html', '/httpdocs', '/www', '/'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  overview,
  notice,
  onSave,
  onTestConnection
}) => {
  const [config, setConfig] = useState<ProjectConfig>(overview.config);
  const [username, setUsername] = useState(overview.credentialsMeta.username);
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState(
    overview.credentialsMeta.privateKeyPath ?? ''
  );
  const [ignoreText, setIgnoreText] = useState(overview.config.ignore.join('\n'));
  const [hookType, setHookType] = useState<GitHookType | null>(
    overview.git.activeHook ?? null
  );

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detectedPaths, setDetectedPaths] = useState<string[] | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Reset the form only when the saved settings themselves change (another project, or a save).
  // File saves also refresh `overview`; they must not wipe what the user is typing here.
  const savedSettingsKey = JSON.stringify([
    overview.projectDir,
    overview.config,
    overview.credentialsMeta,
    overview.git.activeHook ?? null
  ]);

  useEffect(() => {
    setConfig(overview.config);
    setUsername(overview.credentialsMeta.username);
    setPassword('');
    setPrivateKeyPath(overview.credentialsMeta.privateKeyPath ?? '');
    setIgnoreText(overview.config.ignore.join('\n'));
    setHookType(overview.git.activeHook ?? null);
    setDetectedPaths(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSettingsKey]);

  const profile = overview.profile;

  const buildNextConfig = (): ProjectConfig => ({
    ...config,
    ignore: ignoreText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  });

  const handleProtocolChange = (protocol: ProtocolType) => {
    setConfig((prev) => ({
      ...prev,
      protocol,
      port:
        protocol === 'sftp' && prev.port === 21
          ? 22
          : protocol !== 'sftp' && prev.port === 22
            ? 21
            : prev.port
    }));
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    const nextCfg = buildNextConfig();
    const res = await onTestConnection({
      config: nextCfg,
      username,
      password,
      privateKeyPath
    });
    setTesting(false);

    if (!res.ok) {
      setFeedback({
        kind: 'error',
        text: `${t(lang, 'connectionFailed')}: ${res.error ?? ''}`
      });
      return;
    }

    const basePwd = res.pwd && res.pwd.startsWith('/') ? res.pwd : '/';
    const serverPaths = Array.from(
      new Set([
        ...(res.directories ?? []).map((dir) =>
          basePwd === '/' ? `/${dir}` : `${basePwd}/${dir}`
        ),
        basePwd
      ])
    );
    setDetectedPaths(serverPaths);

    if (!nextCfg.remotePath.trim() && res.suggestedRemotePath) {
      setConfig((prev) => ({ ...prev, remotePath: res.suggestedRemotePath! }));
      setFeedback({
        kind: 'success',
        text: t(lang, 'remotePathAutoSelected', { path: res.suggestedRemotePath })
      });
      return;
    }

    if (res.remotePathExists === false) {
      setFeedback({
        kind: 'warning',
        text: t(lang, 'remotePathMissingWarning', { path: nextCfg.remotePath })
      });
      return;
    }

    setFeedback({ kind: 'success', text: t(lang, 'connectionSuccess') });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({
        config: buildNextConfig(),
        username,
        password,
        privateKeyPath,
        hookType
      });
      setPassword('');
      setFeedback({ kind: 'success', text: t(lang, 'savedSuccess') });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePickKey = async () => {
    const picked = await window.pushftp.pickKeyFile();
    if (picked) {
      setPrivateKeyPath(picked);
    }
  };

  const folderChips = detectedPaths ?? DEFAULT_REMOTE_PRESETS;

  return (
    <form className="container" onSubmit={handleSave}>
      {notice && (
        <div className="banner banner-info" role="status">
          <span>{notice}</span>
        </div>
      )}

      <div className="card form-section">
        <div style={{ fontWeight: 600, fontSize: 14.5 }}>{t(lang, 'settingsTitle')}</div>

        {!overview.initialized && profile && (
          <div className="banner banner-info profile-banner">
            <strong>{t(lang, 'profileDetected', { type: profile.label })}</strong>
            <span>
              {t(lang, 'profileDetail', {
                dir: profile.localDir,
                build: profile.buildCommand || t(lang, 'profileNoBuild')
              })}
            </span>
            {profile.notes.map((note) => (
              <span className="profile-note" key={note}>
                {t(lang, note)}
              </span>
            ))}
          </div>
        )}

        <div className="form-grid">
          <div className="field">
            <label>{t(lang, 'projectName')}</label>
            <input
              className="input"
              value={config.name}
              onChange={(e) => setConfig({ ...config, name: e.target.value })}
              required
            />
          </div>

          <div className="field">
            <label>{t(lang, 'protocol')}</label>
            <select
              className="select"
              value={config.protocol}
              onChange={(e) => handleProtocolChange(e.target.value as ProtocolType)}
            >
              <option value="ftp">FTP</option>
              <option value="ftps">FTPS (TLS)</option>
              <option value="sftp">SFTP (SSH)</option>
            </select>
          </div>

          <div className="field">
            <label>{t(lang, 'host')}</label>
            <input
              className="input"
              placeholder="ftp.example.com"
              value={config.host}
              onChange={(e) => setConfig({ ...config, host: e.target.value })}
              required
            />
          </div>

          <div className="field">
            <label>{t(lang, 'port')}</label>
            <input
              className="input"
              type="number"
              min={1}
              max={65535}
              value={config.port}
              onChange={(e) => setConfig({ ...config, port: Number(e.target.value) || 21 })}
              required
            />
          </div>

          <div className="field">
            <label>{t(lang, 'username')}</label>
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label>{t(lang, 'password')}</label>
            <input
              className="input"
              type="password"
              value={password}
              placeholder={
                overview.credentialsMeta.hasPassword
                  ? t(lang, 'passwordPlaceholderKeep')
                  : '••••••••'
              }
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {config.protocol === 'sftp' && (
            <div className="field field-full">
              <label>{t(lang, 'privateKeyPath')}</label>
              <div className="input-row">
                <input
                  className="input"
                  value={privateKeyPath}
                  onChange={(e) => setPrivateKeyPath(e.target.value)}
                  placeholder="~/.ssh/id_ed25519"
                />
                <button type="button" className="btn" onClick={handlePickKey}>
                  <FolderOpen size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="field field-full">
            <label>{t(lang, 'remotePath')}</label>
            <div className="input-row">
              <input
                className="input"
                value={config.remotePath}
                onChange={(e) => setConfig({ ...config, remotePath: e.target.value })}
                placeholder="/htdocs, /public_html, /"
                required
              />
              <button
                type="button"
                className="btn"
                onClick={handleTest}
                disabled={testing || saving || !config.host.trim() || !username.trim()}
                title={t(lang, 'detectFolder')}
              >
                <FolderSearch size={14} />
                {testing ? t(lang, 'detectingFolder') : t(lang, 'detectFolder')}
              </button>
            </div>
            <div className="chip-row">
              {folderChips.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`chip ${config.remotePath === p ? 'active' : ''}`}
                  onClick={() => setConfig({ ...config, remotePath: p })}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="field field-full">
            <label htmlFor="site-url">{t(lang, 'siteUrl')}</label>
            <input
              id="site-url"
              className="input"
              type="text"
              inputMode="url"
              autoFocus={Boolean(notice)}
              value={config.siteUrl ?? ''}
              onChange={(e) => setConfig({ ...config, siteUrl: e.target.value })}
              placeholder="https://example.com"
            />
            <span className="field-hint">{t(lang, 'siteUrlHint')}</span>
          </div>

          <div className="field">
            <label>{t(lang, 'localDir')}</label>
            <input
              className="input"
              value={config.localDir}
              onChange={(e) => setConfig({ ...config, localDir: e.target.value })}
              placeholder="."
            />
          </div>

          <div className="field">
            <label>{t(lang, 'deployMode')}</label>
            <select
              className="select"
              value={config.mode}
              onChange={(e) =>
                setConfig({ ...config, mode: e.target.value as ProjectConfig['mode'] })
              }
            >
              <option value="working">{t(lang, 'modeWorking')}</option>
              <option value="committed" disabled={!overview.git.isRepo}>
                {t(lang, 'modeCommitted')}
              </option>
            </select>
          </div>

          <div className="field">
            <label>{t(lang, 'gitHookLabel')}</label>
            <select
              className="select"
              value={hookType ?? 'none'}
              disabled={!overview.git.isRepo}
              onChange={(e) =>
                setHookType(
                  e.target.value === 'none' ? null : (e.target.value as GitHookType)
                )
              }
            >
              <option value="none">{t(lang, 'gitHookNone')}</option>
              <option value="post-commit">{t(lang, 'gitHookPostCommit')}</option>
              <option value="pre-push">{t(lang, 'gitHookPrePush')}</option>
            </select>
          </div>

          <div className="field">
            <label>{t(lang, 'buildCommand')}</label>
            <input
              className="input"
              value={config.buildCommand ?? ''}
              onChange={(e) => setConfig({ ...config, buildCommand: e.target.value })}
              placeholder="npm run build"
            />
          </div>

          <div className="field field-full">
            <label>{t(lang, 'ignorePatterns')}</label>
            <textarea
              className="textarea"
              value={ignoreText}
              onChange={(e) => setIgnoreText(e.target.value)}
            />
          </div>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={config.deleteRemoved}
            onChange={(e) => setConfig({ ...config, deleteRemoved: e.target.checked })}
          />
          <span>{t(lang, 'deleteRemoved')}</span>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={config.respectGitignore}
            onChange={(e) => setConfig({ ...config, respectGitignore: e.target.checked })}
          />
          <span>{t(lang, 'respectGitignore')}</span>
        </label>

        {config.protocol === 'ftps' && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.allowInsecureTls}
              onChange={(e) => setConfig({ ...config, allowInsecureTls: e.target.checked })}
            />
            <span>{t(lang, 'allowInsecureTls')}</span>
          </label>
        )}

        {feedback && (
          <div className={`banner banner-${feedback.kind}`}>
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="footer-bar">
          <span className="privacy-note">
            <Lock size={12} />
            {t(lang, 'settingsPrivacyNote')}
          </span>

          <div className="status-actions">
            <button
              type="button"
              className="btn"
              onClick={handleTest}
              disabled={testing || saving}
            >
              <Plug size={14} />
              {testing ? t(lang, 'testingConnection') : t(lang, 'testConnection')}
            </button>

            <button type="submit" className="btn btn-primary" disabled={saving || testing}>
              {saving ? <Check size={14} /> : <Save size={14} />}
              {t(lang, 'saveSettings')}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
