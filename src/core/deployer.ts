import { exec } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  computeTargetKey,
  isProjectInitialized,
  loadCredentials,
  loadDeployState,
  loadProjectConfig,
  saveDeployState
} from './config';
import { createCommitSnapshot, getGitStatus, type CommitSnapshot } from './git';
import { detectProjectProfile } from './profile';
import { computeDiff, scanLocalFiles } from './scanner';
import { createTransport, type RemoteTransport } from './transports';
import type {
  DeployedFile,
  DeployHistoryEntry,
  DeployPlan,
  DeployProgressEvent,
  DeployResult,
  GitStatusInfo,
  ProjectConfig,
  ProjectOverview,
  RemoteInspectResult,
  ServerCredentials,
  TrackedFileEntry
} from './types';

const execAsync = promisify(exec);

export interface DeployOptions {
  dryRun?: boolean;
  forceAll?: boolean;
  commitRef?: string;
  rolledBackFrom?: string;
  /** Deploy note stored in history, like a commit message */
  message?: string;
  /** Marks deploys started by a file save (watch mode / Auto-Push) */
  auto?: boolean;
  onProgress?: (event: DeployProgressEvent) => void;
  transportFactory?: (config: ProjectConfig, creds: ServerCredentials) => RemoteTransport;
}

/** How many file paths a single history entry keeps (keeps .pushftp.state.json small) */
export const MAX_HISTORY_FILES = 200;
export const MAX_MESSAGE_LENGTH = 500;

export function normalizeDeployMessage(message: string | undefined | null): string | undefined {
  if (!message) return undefined;
  const cleaned = message.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return undefined;
  return cleaned.length > MAX_MESSAGE_LENGTH
    ? cleaned.slice(0, MAX_MESSAGE_LENGTH).trimEnd() + '…'
    : cleaned;
}

export async function testServerConnection(
  config: ProjectConfig,
  creds: ServerCredentials,
  transportFactory: (config: ProjectConfig, creds: ServerCredentials) => RemoteTransport = createTransport
): Promise<RemoteInspectResult> {
  if (!config.host.trim()) {
    throw new Error('Server host is required.');
  }
  if (!creds.username.trim()) {
    throw new Error('Username is required.');
  }
  const transport = transportFactory(config, creds);
  return transport.testConnection();
}

export async function planDeploy(
  projectDir: string,
  options?: { forceAll?: boolean; commitRef?: string; git?: GitStatusInfo }
): Promise<DeployPlan> {
  const resolvedDir = path.resolve(projectDir);
  const config = loadProjectConfig(resolvedDir);
  const git = options?.git ?? (await getGitStatus(resolvedDir));
  const { state, exists } = loadDeployState(resolvedDir, config);

  let snapshot: CommitSnapshot | null = null;
  try {
    let sourceDir = resolvedDir;
    if (options?.commitRef || (config.mode === 'committed' && git.isRepo && git.commitSha)) {
      snapshot = await createCommitSnapshot(resolvedDir, options?.commitRef ?? 'HEAD');
      sourceDir = snapshot.projectSnapshotDir;
    }

    const deployRootCheck = path.resolve(sourceDir, config.localDir || '.');
    let scannedFiles: Record<string, TrackedFileEntry> = {};
    let deployRootDir = deployRootCheck;

    if (fs.existsSync(deployRootCheck)) {
      const scanned = await scanLocalFiles(resolvedDir, config, sourceDir, {
        previous: state.files
      });
      scannedFiles = scanned.files;
      deployRootDir = scanned.deployRootDir;
    } else if (!config.buildCommand) {
      throw new Error(`Local directory does not exist: ${deployRootCheck}`);
    }

    const diff = computeDiff(scannedFiles, state, {
      forceAll: options?.forceAll,
      includeDeletes: config.deleteRemoved
    });

    return {
      projectDir: resolvedDir,
      deployRootDir,
      config,
      git,
      stateExists: exists,
      changes: diff.changes,
      unchangedCount: diff.unchangedCount,
      totalTrackedBytes: diff.totalTrackedBytes,
      uploadBytes: diff.uploadBytes
    };
  } finally {
    snapshot?.cleanup();
  }
}

export async function executeDeploy(
  projectDir: string,
  options?: DeployOptions
): Promise<DeployResult> {
  const startedAt = Date.now();
  const resolvedDir = path.resolve(projectDir);
  const dryRun = Boolean(options?.dryRun);
  const emit = options?.onProgress ?? (() => undefined);

  if (!isProjectInitialized(resolvedDir)) {
    throw new Error('Project is not initialized. Missing pushftp.json.');
  }

  const config = loadProjectConfig(resolvedDir);
  const git = await getGitStatus(resolvedDir);
  const { state } = loadDeployState(resolvedDir, config);
  const creds = loadCredentials(resolvedDir);

  if (!dryRun) {
    if (!config.host.trim()) {
      throw new Error('Server host is not configured.');
    }
    if (!creds || !creds.username.trim()) {
      throw new Error('Server credentials are missing.');
    }
  }

  let snapshot: CommitSnapshot | null = null;
  let transport: RemoteTransport | null = null;

  const uploaded: string[] = [];
  const deleted: string[] = [];
  const deployedFiles: DeployedFile[] = [];
  const nextFiles: Record<string, TrackedFileEntry> = { ...(state.files ?? {}) };
  let bytesTransferred = 0;

  try {
    let sourceDir = resolvedDir;
    if (options?.commitRef || (config.mode === 'committed' && git.isRepo && git.commitSha)) {
      snapshot = await createCommitSnapshot(resolvedDir, options?.commitRef ?? 'HEAD');
      sourceDir = snapshot.projectSnapshotDir;
    }

    if (config.buildCommand && config.buildCommand.trim().length > 0) {
      emit({
        phase: 'building',
        completedCount: 0,
        totalCount: 0,
        bytesTransferred: 0,
        totalBytes: 0,
        message: config.buildCommand
      });
      await execAsync(config.buildCommand, { cwd: sourceDir, maxBuffer: 10 * 1024 * 1024 });
    }

    emit({
      phase: 'scanning',
      completedCount: 0,
      totalCount: 0,
      bytesTransferred: 0,
      totalBytes: 0
    });

    const scanned = await scanLocalFiles(resolvedDir, config, sourceDir, {
      previous: state.files
    });
    const diff = computeDiff(scanned.files, state, {
      forceAll: options?.forceAll,
      includeDeletes: config.deleteRemoved
    });

    const uploads = diff.changes.filter((c) => c.kind === 'added' || c.kind === 'modified');
    const deletions = diff.changes.filter((c) => c.kind === 'deleted');
    const totalCount = uploads.length + deletions.length;
    const totalBytes = diff.uploadBytes;

    if (totalCount === 0) {
      emit({
        phase: 'done',
        completedCount: 0,
        totalCount: 0,
        bytesTransferred: 0,
        totalBytes: 0
      });
      return {
        success: true,
        dryRun,
        uploaded: [],
        deleted: [],
        skipped: diff.unchangedCount,
        bytesTransferred: 0,
        durationMs: Date.now() - startedAt
      };
    }

    if (dryRun) {
      emit({
        phase: 'done',
        completedCount: totalCount,
        totalCount,
        bytesTransferred: totalBytes,
        totalBytes
      });
      return {
        success: true,
        dryRun: true,
        uploaded: uploads.map((u) => u.path),
        deleted: deletions.map((d) => d.path),
        skipped: diff.unchangedCount,
        bytesTransferred: totalBytes,
        durationMs: Date.now() - startedAt
      };
    }

    emit({
      phase: 'connecting',
      completedCount: 0,
      totalCount,
      bytesTransferred: 0,
      totalBytes
    });

    const factory = options?.transportFactory ?? createTransport;
    transport = factory(config, creds!);
    await transport.connect();

    let completedCount = 0;

    for (const item of uploads) {
      emit({
        phase: 'uploading',
        currentFile: item.path,
        completedCount,
        totalCount,
        bytesTransferred,
        totalBytes
      });

      const localFile = path.join(scanned.deployRootDir, ...item.path.split('/'));
      await transport.uploadFile(localFile, item.path);

      nextFiles[item.path] = scanned.files[item.path];
      uploaded.push(item.path);
      deployedFiles.push({ path: item.path, kind: item.kind });
      completedCount += 1;
      bytesTransferred += item.size;
    }

    for (const item of deletions) {
      emit({
        phase: 'deleting',
        currentFile: item.path,
        completedCount,
        totalCount,
        bytesTransferred,
        totalBytes
      });

      await transport.deleteFile(item.path);
      delete nextFiles[item.path];
      deleted.push(item.path);
      deployedFiles.push({ path: item.path, kind: 'deleted' });
      completedCount += 1;
    }

    const durationMs = Date.now() - startedAt;
    const commitSha = snapshot?.commitSha ?? git.commitSha;
    const commitShort = snapshot?.commitShort ?? git.commitShort;
    const commitMessage = snapshot?.commitMessage ?? git.commitMessage;

    const historyEntry: DeployHistoryEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      commitSha,
      commitShort,
      commitMessage,
      branch: git.branch,
      uploadedCount: uploaded.length,
      deletedCount: deleted.length,
      bytesTransferred,
      durationMs,
      rolledBackFrom: options?.rolledBackFrom,
      message: normalizeDeployMessage(options?.message),
      auto: options?.auto ? true : undefined,
      files: deployedFiles.slice(0, MAX_HISTORY_FILES)
    };

    emit({
      phase: 'saving',
      completedCount,
      totalCount,
      bytesTransferred,
      totalBytes
    });

    saveDeployState(resolvedDir, {
      version: 1,
      targetKey: computeTargetKey(config),
      lastDeployedAt: historyEntry.timestamp,
      lastCommitSha: commitSha,
      lastBranch: git.branch,
      files: nextFiles,
      history: [historyEntry, ...(state.history ?? [])]
    });

    emit({
      phase: 'done',
      completedCount,
      totalCount,
      bytesTransferred,
      totalBytes
    });

    return {
      success: true,
      dryRun: false,
      uploaded,
      deleted,
      skipped: diff.unchangedCount,
      bytesTransferred,
      durationMs,
      historyEntry
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    // Persist partial progress so a retry does not re-upload already succeeded files
    if (!dryRun && (uploaded.length > 0 || deleted.length > 0)) {
      saveDeployState(resolvedDir, {
        ...state,
        version: 1,
        targetKey: computeTargetKey(config),
        files: nextFiles
      });
    }

    emit({
      phase: 'error',
      completedCount: uploaded.length + deleted.length,
      totalCount: uploaded.length + deleted.length,
      bytesTransferred,
      totalBytes: bytesTransferred,
      message
    });

    return {
      success: false,
      dryRun,
      uploaded,
      deleted,
      skipped: 0,
      bytesTransferred,
      durationMs: Date.now() - startedAt,
      error: message
    };
  } finally {
    if (transport) {
      await transport.disconnect().catch(() => undefined);
    }
    snapshot?.cleanup();
  }
}

export async function rollbackToCommit(
  projectDir: string,
  commitRef: string,
  options?: Omit<DeployOptions, 'commitRef' | 'rolledBackFrom'>
): Promise<DeployResult> {
  return executeDeploy(projectDir, {
    ...options,
    commitRef,
    rolledBackFrom: commitRef.slice(0, 7)
  });
}

export async function getProjectOverview(projectDir: string): Promise<ProjectOverview> {
  const resolvedDir = path.resolve(projectDir);
  const initialized = isProjectInitialized(resolvedDir);
  const config = loadProjectConfig(resolvedDir);
  const creds = loadCredentials(resolvedDir);
  const git = await getGitStatus(resolvedDir);
  const { state } = loadDeployState(resolvedDir, config);

  let plan: DeployPlan | undefined;
  if (initialized) {
    try {
      // Reuse the git status read above instead of spawning the same git commands twice
      plan = await planDeploy(resolvedDir, { git });
    } catch {
      plan = undefined;
    }
  }

  return {
    projectDir: resolvedDir,
    initialized,
    hasCredentials: Boolean(creds && creds.username),
    config,
    credentialsMeta: {
      username: creds?.username ?? '',
      hasPassword: Boolean(creds?.password),
      privateKeyPath: creds?.privateKeyPath,
      hasPassphrase: Boolean(creds?.passphrase)
    },
    git,
    plan,
    history: state.history ?? [],
    lastDeployedAt: state.lastDeployedAt,
    lastCommitShort: state.lastCommitSha?.slice(0, 7),
    profile: detectProjectProfile(resolvedDir)
  };
}
