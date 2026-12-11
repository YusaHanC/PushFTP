import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GLOBAL_DIR = path.join(os.homedir(), '.pushftp');
const KEY_FILE = path.join(GLOBAL_DIR, 'local.key');

interface EncryptedPayload {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

/**
 * Ensures the global ~/.pushftp directory and a local machine AES-256 key exist.
 * Used purely for local encryption at rest — nothing is ever transmitted externally.
 */
function getOrCreateLocalKey(): Buffer {
  fs.mkdirSync(GLOBAL_DIR, { recursive: true, mode: 0o700 });
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

export function getGlobalPushFtpDir(): string {
  fs.mkdirSync(GLOBAL_DIR, { recursive: true, mode: 0o700 });
  return GLOBAL_DIR;
}

export function encryptSecretJson(value: unknown): string {
  const key = getOrCreateLocalKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const payload: EncryptedPayload = {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64')
  };
  return JSON.stringify(payload, null, 2);
}

export function decryptSecretJson<T>(raw: string): T | null {
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedPayload>;
    if (parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.data) {
      return parsed as T;
    }
    const key = getOrCreateLocalKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final()
    ]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}
