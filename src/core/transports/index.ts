import type { ProjectConfig, ServerCredentials } from '../types';
import { FtpTransport } from './ftp';
import { SftpTransport } from './sftp';
import type { RemoteTransport } from './types';

export type { RemoteTransport } from './types';

export function createTransport(
  config: ProjectConfig,
  creds: ServerCredentials
): RemoteTransport {
  if (config.protocol === 'sftp') {
    return new SftpTransport(config, creds);
  }
  return new FtpTransport(config, creds);
}
