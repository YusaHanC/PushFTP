import path from 'node:path';
import type { RemoteInspectResult } from '../types';

export interface RemoteTransport {
  connect(): Promise<void>;
  testConnection(): Promise<RemoteInspectResult>;
  uploadFile(localFilePath: string, remoteRelativePath: string): Promise<void>;
  deleteFile(remoteRelativePath: string): Promise<void>;
  disconnect(): Promise<void>;
}

const COMMON_WEB_ROOTS = [
  'htdocs',
  'public_html',
  'httpdocs',
  'www',
  'wwwroot',
  'web',
  'html'
];

export function detectWebRootPath(pwd: string, directories: string[]): string {
  const base = pwd && pwd.startsWith('/') ? pwd : '/';
  const lowerMap = new Map<string, string>();
  for (const dir of directories) {
    lowerMap.set(dir.toLowerCase(), dir);
  }
  for (const candidate of COMMON_WEB_ROOTS) {
    const match = lowerMap.get(candidate);
    if (match) {
      return path.posix.join(base, match);
    }
  }
  return base;
}

export function isKnownWebRootName(name: string): boolean {
  return COMMON_WEB_ROOTS.includes(name.toLowerCase());
}
