import path from 'node:path';
import { Client } from 'basic-ftp';
import { normalizeRemotePath } from '../config';
import type { ProjectConfig, RemoteInspectResult, ServerCredentials } from '../types';
import { detectWebRootPath, isKnownWebRootName, type RemoteTransport } from './types';

export class FtpTransport implements RemoteTransport {
  private client: Client;
  private initialPwd = '/';
  private resolvedRemoteRoot = '/';
  private currentCwd: string | null = null;
  private allowSeparateTransferHost = true;

  constructor(
    private readonly config: ProjectConfig,
    private readonly creds: ServerCredentials
  ) {
    this.client = new Client(30_000);
  }

  private async openSession(allowSeparateTransferHost: boolean): Promise<void> {
    this.allowSeparateTransferHost = allowSeparateTransferHost;
    this.client = new Client(30_000, { allowSeparateTransferHost });
    this.currentCwd = null;

    await this.client.access({
      host: this.config.host,
      port: this.config.port || 21,
      user: this.creds.username,
      password: this.creds.password ?? '',
      secure: this.config.protocol === 'ftps',
      secureOptions:
        this.config.protocol === 'ftps'
          ? { rejectUnauthorized: !this.config.allowInsecureTls }
          : undefined
    });

    try {
      this.initialPwd = normalizeRemotePath(await this.client.pwd());
    } catch {
      this.initialPwd = '/';
    }
    this.currentCwd = this.initialPwd;
  }

  private async tryCd(targetDir: string): Promise<boolean> {
    try {
      await this.client.cd(targetDir);
      this.currentCwd = targetDir;
      return true;
    } catch {
      this.currentCwd = null;
      return false;
    }
  }

  private async resolveConfiguredRemoteRoot(): Promise<{
    root: string;
    exists: boolean;
  }> {
    const raw = (this.config.remotePath || '/').trim().replace(/\\/g, '/');
    const normalized = normalizeRemotePath(raw);

    if (normalized === '/') {
      if (this.initialPwd !== '/') {
        // User kept '/' while FTP server places user in e.g. /home/u123
        return { root: this.initialPwd, exists: true };
      }
      return { root: '/', exists: true };
    }

    // 1) Try exact configured path
    if (await this.tryCd(normalized)) {
      return { root: normalized, exists: true };
    }

    // 2) If FTP login landed in a subfolder (e.g. /home/u123) and user typed /htdocs or htdocs,
    // check <initialPwd>/htdocs before giving up or touching /
    if (this.initialPwd !== '/') {
      const relativeToHome = path.posix.join(this.initialPwd, normalized.replace(/^\/+/, ''));
      if (await this.tryCd(relativeToHome)) {
        return { root: relativeToHome, exists: true };
      }
      if (!raw.startsWith('/')) {
        return { root: relativeToHome, exists: false };
      }
    }

    return { root: normalized, exists: false };
  }

  private async listDirsAt(dirPath: string): Promise<string[]> {
    await this.client.cd(dirPath);
    this.currentCwd = dirPath;
    const items = await this.client.list();
    return items
      .filter((item) => item.isDirectory && item.name !== '.' && item.name !== '..')
      .map((item) => item.name)
      .sort((a, b) => a.localeCompare(b));
  }

  async connect(): Promise<void> {
    await this.openSession(true);
    try {
      const resolved = await this.resolveConfiguredRemoteRoot();
      this.resolvedRemoteRoot = resolved.root;

      if (!resolved.exists) {
        // Guard: if a top-level folder like /public_html doesn't exist, check whether the server
        // actually uses another standard web root (e.g. /htdocs, /httpdocs, /www) instead of silently creating a wrong folder.
        const baseDir = this.initialPwd !== '/' && this.resolvedRemoteRoot.startsWith(this.initialPwd + '/')
          ? this.initialPwd
          : '/';
        const relSegments = this.resolvedRemoteRoot
          .slice(baseDir === '/' ? 1 : baseDir.length + 1)
          .split('/')
          .filter(Boolean);

        if (relSegments.length === 1 && isKnownWebRootName(relSegments[0])) {
          let existingDirs: string[] = [];
          try {
            existingDirs = await this.listDirsAt(baseDir);
          } catch {
            existingDirs = [];
          }
          const detected = detectWebRootPath(baseDir, existingDirs);
          if (detected !== baseDir && detected !== this.resolvedRemoteRoot) {
            throw new Error(
              `Remote folder "${this.resolvedRemoteRoot}" does not exist on this server (found "${detected}"). Check Remote Path in Settings.`
            );
          }
        }
      }
    } catch (err) {
      await this.disconnect();
      throw err;
    }
  }

  async testConnection(): Promise<RemoteInspectResult> {
    const attemptInspect = async (allowSeparateHost: boolean): Promise<RemoteInspectResult> => {
      await this.openSession(allowSeparateHost);
      try {
        const directories = await this.listDirsAt(this.initialPwd);
        const suggestedRemotePath = detectWebRootPath(this.initialPwd, directories);
        const resolved = await this.resolveConfiguredRemoteRoot();
        return {
          ok: true,
          pwd: this.initialPwd,
          directories,
          suggestedRemotePath,
          remotePathExists: resolved.exists
        };
      } finally {
        await this.disconnect();
      }
    };

    try {
      return await attemptInspect(true);
    } catch (firstErr) {
      // Some FTP servers behind NAT advertise an unreachable PASV IP; retry forcing control host IP
      try {
        return await attemptInspect(false);
      } catch {
        throw firstErr;
      }
    }
  }

  private async cdEnsuringDir(targetDir: string): Promise<void> {
    const normalizedTarget = normalizeRemotePath(targetDir);
    if (this.currentCwd === normalizedTarget) {
      return;
    }

    if (await this.tryCd(normalizedTarget)) {
      return;
    }

    // Create missing subdirectories step-by-step from the deepest reachable base
    const base =
      this.resolvedRemoteRoot !== '/' && normalizedTarget.startsWith(this.resolvedRemoteRoot + '/')
        ? this.resolvedRemoteRoot
        : '/';

    let walked = base;
    if (base !== '/' && !(await this.tryCd(base))) {
      // Create base relative to / if needed
      await this.client.cd('/');
      walked = '/';
      for (const seg of base.split('/').filter(Boolean)) {
        await this.client.sendIgnoringError(`MKD ${seg}`);
        await this.client.cd(seg);
        walked = path.posix.join(walked, seg);
      }
    } else if (base === '/') {
      await this.client.cd('/');
    }

    const remaining = normalizedTarget
      .slice(walked === '/' ? 1 : walked.length + 1)
      .split('/')
      .filter(Boolean);

    for (const seg of remaining) {
      await this.client.sendIgnoringError(`MKD ${seg}`);
      await this.client.cd(seg);
    }
    this.currentCwd = normalizedTarget;
  }

  async uploadFile(localFilePath: string, remoteRelativePath: string): Promise<void> {
    const posixRel = remoteRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const relDir = path.posix.dirname(posixRel);
    const fileName = path.posix.basename(posixRel);
    const targetDir =
      relDir === '.' ? this.resolvedRemoteRoot : path.posix.join(this.resolvedRemoteRoot, relDir);

    const runUpload = async (): Promise<void> => {
      await this.cdEnsuringDir(targetDir);
      await this.client.uploadFrom(localFilePath, fileName);
    };

    try {
      await runUpload();
    } catch (err) {
      this.currentCwd = null;
      // Fallback once if passive data socket failed due to NAT PASV IP mismatch
      if (this.allowSeparateTransferHost) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('passive mode') ||
          msg.includes('data connection') ||
          msg.includes('ECONNREFUSED')
        ) {
          await this.disconnect();
          await this.openSession(false);
          const resolved = await this.resolveConfiguredRemoteRoot();
          this.resolvedRemoteRoot = resolved.root;
          await runUpload();
          return;
        }
      }
      throw err;
    }
  }

  async deleteFile(remoteRelativePath: string): Promise<void> {
    const posixRel = remoteRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const relDir = path.posix.dirname(posixRel);
    const fileName = path.posix.basename(posixRel);
    const targetDir =
      relDir === '.' ? this.resolvedRemoteRoot : path.posix.join(this.resolvedRemoteRoot, relDir);

    try {
      if (!(await this.tryCd(targetDir))) {
        return;
      }
      await this.client.remove(fileName);
    } catch (err) {
      this.currentCwd = null;
      const code = (err as { code?: number })?.code;
      // 550 means file does not exist on server — treat delete as idempotent
      if (code !== 550) {
        throw err;
      }
    }
  }

  async disconnect(): Promise<void> {
    this.client.close();
    this.currentCwd = null;
  }
}
