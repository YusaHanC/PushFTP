import fs from 'node:fs';
import path from 'node:path';
import SftpClient from 'ssh2-sftp-client';
import { normalizeRemotePath } from '../config';
import type { ProjectConfig, RemoteInspectResult, ServerCredentials } from '../types';
import { detectWebRootPath, type RemoteTransport } from './types';

export class SftpTransport implements RemoteTransport {
  private client: SftpClient;
  private ensuredDirs = new Set<string>();
  private initialPwd = '/';
  private resolvedRemoteRoot = '/';

  constructor(
    private readonly config: ProjectConfig,
    private readonly creds: ServerCredentials
  ) {
    this.client = new SftpClient();
  }

  private async openSession(): Promise<void> {
    this.ensuredDirs.clear();
    const connectConfig: SftpClient.ConnectOptions = {
      host: this.config.host,
      port: this.config.port || 22,
      username: this.creds.username,
      readyTimeout: 25_000
    };

    if (this.creds.privateKeyPath && fs.existsSync(this.creds.privateKeyPath)) {
      connectConfig.privateKey = fs.readFileSync(this.creds.privateKeyPath);
      if (this.creds.passphrase) {
        connectConfig.passphrase = this.creds.passphrase;
      }
    } else if (this.creds.password !== undefined) {
      connectConfig.password = this.creds.password;
    }

    await this.client.connect(connectConfig);
    try {
      this.initialPwd = normalizeRemotePath(await this.client.cwd());
    } catch {
      this.initialPwd = '/';
    }
  }

  private async resolveRemoteRoot(): Promise<{ root: string; exists: boolean }> {
    const normalized = normalizeRemotePath(this.config.remotePath);
    if (normalized === '/' && this.initialPwd !== '/') {
      return { root: this.initialPwd, exists: true };
    }
    if (await this.client.exists(normalized)) {
      return { root: normalized, exists: true };
    }
    if (this.initialPwd !== '/') {
      const rel = path.posix.join(this.initialPwd, normalized.replace(/^\/+/, ''));
      if (await this.client.exists(rel)) {
        return { root: rel, exists: true };
      }
    }
    return { root: normalized, exists: false };
  }

  async connect(): Promise<void> {
    await this.openSession();
    const resolved = await this.resolveRemoteRoot();
    this.resolvedRemoteRoot = resolved.root;
  }

  async testConnection(): Promise<RemoteInspectResult> {
    await this.openSession();
    try {
      const entries = await this.client.list(this.initialPwd);
      const directories = entries
        .filter((e) => e.type === 'd' && e.name !== '.' && e.name !== '..')
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));
      const suggestedRemotePath = detectWebRootPath(this.initialPwd, directories);
      const resolved = await this.resolveRemoteRoot();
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
  }

  private async ensureDir(remoteDir: string): Promise<void> {
    const normalized = normalizeRemotePath(remoteDir);
    if (this.ensuredDirs.has(normalized)) return;
    const exists = await this.client.exists(normalized);
    if (!exists) {
      await this.client.mkdir(normalized, true);
    }
    this.ensuredDirs.add(normalized);
  }

  async uploadFile(localFilePath: string, remoteRelativePath: string): Promise<void> {
    const posixRel = remoteRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullRemotePath = path.posix.join(this.resolvedRemoteRoot, posixRel);
    const parentDir = path.posix.dirname(fullRemotePath);
    await this.ensureDir(parentDir);
    await this.client.fastPut(localFilePath, fullRemotePath);
  }

  async deleteFile(remoteRelativePath: string): Promise<void> {
    const posixRel = remoteRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullRemotePath = path.posix.join(this.resolvedRemoteRoot, posixRel);
    await this.client.delete(fullRemotePath, true);
  }

  async disconnect(): Promise<void> {
    await this.client.end();
    this.ensuredDirs.clear();
  }
}
