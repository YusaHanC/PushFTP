import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  GitBranch,
  Globe,
  Loader2,
  RefreshCw,
  RotateCw,
  Server,
  UploadCloud,
  Zap
} from 'lucide-react';
import type {
  DeployProgressEvent,
  DeployResult,
  Language,
  ProjectOverview
} from '../../core/types';
import { t } from '../../i18n';
import { formatBytes } from '../utils';

interface DeployViewProps {
  lang: Language;
  overview: ProjectOverview;
  busy: boolean;
  autoPush: boolean;
  previewOpen: boolean;
  progress: DeployProgressEvent | null;
  lastResult: DeployResult | null;
  message: string;
  onMessageChange: (value: string) => void;
  onRefresh: () => void;
  onToggleAutoPush: () => void;
  onOpenPreview: () => void;
  onDeploy: (opts?: { dryRun?: boolean; forceAll?: boolean }) => void;
  onOpenSettings: () => void;
}

const LIST_PAGE_SIZE = 200;

export const DeployView: React.FC<DeployViewProps> = ({
  lang,
  overview,
  busy,
  autoPush,
  previewOpen,
  progress,
  lastResult,
  message,
  onMessageChange,
  onRefresh,
  onToggleAutoPush,
  onOpenPreview,
  onDeploy,
  onOpenSettings
}) => {
  if (!overview.initialized) {
    return (
      <div className="empty-state">
        <div className="empty-icon">
          <Server size={20} />
        </div>
        <h2 className="empty-title">{t(lang, 'notInitializedTitle')}</h2>
        <p className="empty-desc">{t(lang, 'notInitializedDesc')}</p>
        <button className="btn btn-primary" onClick={onOpenSettings}>
          {t(lang, 'setupNowBtn')}
        </button>
      </div>
    );
  }

  const changes = overview.plan?.changes ?? [];
  // Thousands of rows (first push of a big site) make every project switch slow to paint
  const [visibleCount, setVisibleCount] = useState(LIST_PAGE_SIZE);
  const visibleChanges = changes.slice(0, visibleCount);
  const hiddenCount = changes.length - visibleChanges.length;
  const uploadItems = changes.filter((c) => c.kind !== 'deleted');
  const deleteItems = changes.filter((c) => c.kind === 'deleted');
  const canPush = Boolean(overview.config.host && overview.hasCredentials);
  const canSubmit = !busy && canPush && changes.length > 0;
  const messageRows = Math.min(5, Math.max(1, message.split('\n').length));

  const progressPct =
    progress && progress.totalCount > 0
      ? Math.round((progress.completedCount / progress.totalCount) * 100)
      : progress?.phase === 'done'
        ? 100
        : 15;

  const lastNote = lastResult?.historyEntry
    ? lastResult.historyEntry.message ??
      (lastResult.historyEntry.auto ? t(lang, 'historyAuto') : undefined)
    : undefined;

  const handleComposeKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (canSubmit) onDeploy();
    }
  };

  return (
    <div className="container">
      <div className="card">
        <div className="status-header">
          <div className="status-meta">
            <div className="status-title-row">
              <h1 className="status-title">{overview.config.name}</h1>
              <span className="pill pill-mono">
                {overview.config.protocol.toUpperCase()} · {overview.config.host || '—'}:
                {overview.config.port}
                {overview.config.remotePath}
              </span>
              {changes.length === 0 ? (
                <span className="pill pill-green">{t(lang, 'upToDate')}</span>
              ) : (
                <span className="pill pill-amber">
                  {t(lang, 'changesWaiting', { count: changes.length })}
                </span>
              )}
            </div>

            <div className="status-subline">
              <span className="status-subitem">
                <GitBranch size={13} />
                {overview.git.isRepo
                  ? `${overview.git.branch ?? 'HEAD'}${overview.git.commitShort ? ` · ${overview.git.commitShort}` : ''}${overview.git.commitMessage ? ` — ${overview.git.commitMessage}` : ''}`
                  : t(lang, 'noGitRepo')}
              </span>
              <span className="status-subitem">
                {t(lang, 'lastDeploy')}:{' '}
                {overview.lastDeployedAt
                  ? new Date(overview.lastDeployedAt).toLocaleString()
                  : t(lang, 'neverDeployed')}
              </span>
            </div>
          </div>

          <div className="status-actions">
            <button
              className="btn btn-icon"
              onClick={onRefresh}
              disabled={busy}
              title={t(lang, 'refresh')}
              aria-label={t(lang, 'refresh')}
            >
              <RefreshCw size={15} className={busy ? 'spin' : undefined} />
            </button>

            <button
              className={`btn ${previewOpen ? 'btn-active-watch' : ''}`}
              onClick={onOpenPreview}
              title={overview.config.siteUrl ? t(lang, 'livePreviewHint') : t(lang, 'livePreviewNeedsUrl')}
            >
              <Globe size={14} />
              {t(lang, 'livePreview')}
            </button>

            <button
              className={`btn ${autoPush ? 'btn-active-watch' : ''}`}
              onClick={onToggleAutoPush}
              disabled={!canPush}
              title={t(lang, 'watchingHint')}
              aria-pressed={autoPush}
            >
              <Zap size={14} />
              {t(lang, 'autoPushOnSave')}
            </button>

            <button
              className="btn"
              onClick={() => onDeploy({ dryRun: true })}
              disabled={busy || changes.length === 0}
            >
              <Eye size={15} />
              {t(lang, 'previewDryRun')}
            </button>

            <button
              className="btn"
              onClick={() => onDeploy({ forceAll: true })}
              disabled={busy || !canPush}
              title={t(lang, 'forcePush')}
            >
              <RotateCw size={14} />
              {t(lang, 'forcePush')}
            </button>
          </div>
        </div>
      </div>

      {!canPush && (
        <div className="banner banner-info">
          <span>{t(lang, 'notInitializedDesc')}</span>
          <button className="btn btn-sm" onClick={onOpenSettings}>
            {t(lang, 'setupNowBtn')}
          </button>
        </div>
      )}

      {lastResult && !busy && !lastResult.success && (
        <div className="banner banner-error">
          <span>
            {t(lang, 'deployFailed')}: {lastResult.error ?? ''}
          </span>
          <button className="btn btn-sm" onClick={onOpenSettings}>
            {t(lang, 'navSettings')}
          </button>
        </div>
      )}

      <div className="card compose-card">
        <label className="compose-label" htmlFor="deploy-note">
          {t(lang, 'deployMessageLabel')}
        </label>
        <div className="compose-row">
          <textarea
            id="deploy-note"
            className="input compose-input"
            rows={messageRows}
            value={message}
            maxLength={500}
            placeholder={t(lang, 'deployMessagePlaceholder')}
            onChange={(e) => onMessageChange(e.target.value)}
            onKeyDown={handleComposeKey}
          />
          <button className="btn btn-primary" onClick={() => onDeploy()} disabled={!canSubmit}>
            {busy ? <Loader2 size={15} className="spin" /> : <UploadCloud size={15} />}
            {busy
              ? t(lang, 'pushing')
              : changes.length > 0
                ? `${t(lang, 'pushToFtp')} (${changes.length})`
                : t(lang, 'pushToFtp')}
          </button>
        </div>
        <span className={`compose-hint ${autoPush ? 'is-auto' : ''}`}>
          {autoPush ? t(lang, 'deployMessageAutoHint') : t(lang, 'deployMessageHint')}
        </span>
      </div>

      {(busy || (lastResult && lastResult.success)) && (
        <div className="card progress-card">
          <div className="progress-row">
            <span>
              {busy && progress
                ? progress.phase === 'connecting'
                  ? t(lang, 'progressConnecting')
                  : progress.phase === 'building'
                    ? t(lang, 'progressBuilding')
                    : progress.phase === 'uploading' && progress.currentFile
                      ? t(lang, 'progressUploading', { file: progress.currentFile })
                      : progress.phase === 'deleting' && progress.currentFile
                        ? t(lang, 'progressDeleting', { file: progress.currentFile })
                        : t(lang, 'pushing')
                : lastResult
                  ? lastResult.dryRun
                    ? t(lang, 'progressDryRunDone', {
                        uploaded: lastResult.uploaded.length,
                        deleted: lastResult.deleted.length
                      })
                    : t(lang, 'progressDone', {
                        uploaded: lastResult.uploaded.length,
                        deleted: lastResult.deleted.length
                      })
                  : ''}
            </span>
            {progress && progress.totalCount > 0 && (
              <span className="pill pill-mono">
                {progress.completedCount}/{progress.totalCount}
              </span>
            )}
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${
                lastResult && !busy ? (lastResult.success ? 'done' : 'error') : ''
              }`}
              style={{ width: `${busy ? progressPct : 100}%` }}
            />
          </div>
          {!busy && lastNote && (
            <span className="last-note">
              {t(lang, 'deployNoteLabel')}: {lastNote}
            </span>
          )}
        </div>
      )}

      <div className="card files-card">
        <div className="files-header">
          <span>
            {t(lang, 'uploadCount', { count: uploadItems.length })} (
            {formatBytes(overview.plan?.uploadBytes ?? 0)}) ·{' '}
            {t(lang, 'deleteCount', { count: deleteItems.length })}
          </span>
          <span>
            {t(lang, 'unchangedCount', { count: overview.plan?.unchangedCount ?? 0 })}
          </span>
        </div>

        {changes.length === 0 ? (
          <div className="uptodate-box">
            <CheckCircle2 size={22} color="var(--green)" />
            <span>{t(lang, 'fileStatusEmpty')}</span>
          </div>
        ) : (
          <div className="files-list">
            {visibleChanges.map((item) => (
              <div className="file-row" key={`${item.kind}:${item.path}`}>
                <div className="file-left">
                  <span className={`change-badge change-${item.kind}`}>
                    {item.kind === 'added' ? '+' : item.kind === 'modified' ? '~' : '-'}
                  </span>
                  <span className="file-path">{item.path}</span>
                </div>
                <span className="file-meta">
                  {t(lang, item.kind)} {item.kind !== 'deleted' ? `· ${formatBytes(item.size)}` : ''}
                </span>
              </div>
            ))}
            {hiddenCount > 0 && (
              <button
                type="button"
                className="history-toggle files-more"
                onClick={() => setVisibleCount((n) => n + LIST_PAGE_SIZE * 5)}
              >
                {t(lang, 'showMoreFiles', { n: hiddenCount })}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
