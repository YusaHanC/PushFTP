import React, { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { DeployHistoryEntry, Language } from '../../core/types';
import { t } from '../../i18n';
import { formatBytes } from '../utils';

interface HistoryViewProps {
  lang: Language;
  history: DeployHistoryEntry[];
  busy: boolean;
  onRollback: (commitSha: string) => void;
}

/** Files shown before the "show all" toggle */
const INLINE_FILES = 3;

function entryTitle(entry: DeployHistoryEntry, lang: Language): { text: string; muted: boolean } {
  if (entry.message) return { text: entry.message, muted: false };
  if (entry.commitMessage) return { text: entry.commitMessage, muted: false };
  if (entry.auto) return { text: t(lang, 'historyAuto'), muted: true };
  return { text: t(lang, 'historyNoNote'), muted: true };
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  lang,
  history,
  busy,
  onRollback
}) => {
  const [confirmSha, setConfirmSha] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  if (history.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon">
          <History size={20} />
        </div>
        <p className="empty-desc" style={{ marginBottom: 0 }}>
          {t(lang, 'historyEmpty')}
        </p>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="card files-card">
        {history.map((entry) => {
          const title = entryTitle(entry, lang);
          const files = entry.files ?? [];
          const isOpen = Boolean(expanded[entry.id]);
          const visibleFiles = isOpen ? files : files.slice(0, INLINE_FILES);

          return (
            <div className="history-item" key={entry.id}>
              <div className="history-left">
                <div className="history-top">
                  <span className={`history-msg ${title.muted ? 'is-muted' : ''}`}>{title.text}</span>
                  {entry.auto && entry.message && (
                    <span className="pill">{t(lang, 'historyAutoShort')}</span>
                  )}
                  {entry.rolledBackFrom && (
                    <span className="pill pill-amber">rollback → {entry.rolledBackFrom}</span>
                  )}
                </div>

                <div className="history-sub">
                  <span>{new Date(entry.timestamp).toLocaleString()}</span>
                  {entry.commitShort ? (
                    <span className="pill pill-mono">{entry.commitShort}</span>
                  ) : null}
                  {entry.branch && <span>{entry.branch}</span>}
                  <span>
                    +{entry.uploadedCount} / -{entry.deletedCount}{' '}
                    {t(lang, 'filesShort', { n: entry.uploadedCount + entry.deletedCount })}
                  </span>
                  <span>{formatBytes(entry.bytesTransferred)}</span>
                  <span>{(entry.durationMs / 1000).toFixed(1)}s</span>
                </div>

                {visibleFiles.length > 0 && (
                  <div className="history-files">
                    {visibleFiles.map((file) => (
                      <div className="history-file" key={`${file.kind}:${file.path}`}>
                        <span className={`change-badge change-${file.kind}`}>
                          {file.kind === 'added' ? '+' : file.kind === 'modified' ? '~' : '-'}
                        </span>
                        <span className="file-path">{file.path}</span>
                      </div>
                    ))}
                  </div>
                )}

                {files.length > INLINE_FILES && (
                  <button
                    type="button"
                    className="history-toggle"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded((prev) => ({ ...prev, [entry.id]: !isOpen }))}
                  >
                    {isOpen ? t(lang, 'historyHideFiles') : t(lang, 'historyShowFiles', { n: files.length })}
                  </button>
                )}
              </div>

              {entry.commitSha && (
                <div>
                  {confirmSha === entry.commitSha ? (
                    <div className="status-actions">
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() => {
                          setConfirmSha(null);
                          onRollback(entry.commitSha!);
                        }}
                      >
                        {t(lang, 'rollback')}
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => setConfirmSha(null)}
                        aria-label="×"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => setConfirmSha(entry.commitSha!)}
                    >
                      <RotateCcw size={13} />
                      {t(lang, 'rollback')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
