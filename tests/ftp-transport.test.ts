import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultConfig } from '../src/core/config';
import { detectWebRootPath } from '../src/core/transports/types';
import { FtpTransport } from '../src/core/transports/ftp';

interface MockFtpServer {
  port: number;
  commands: string[];
  storedFiles: Map<string, string>;
  createdDirs: string[];
  close: () => Promise<void>;
}

/**
 * Minimal real RFC-959 FTP server over localhost TCP to verify exact wire commands
 * sent by FtpTransport (PWD, CWD, MKD, PASV, LIST, STOR, DELE).
 */
async function startMockFtpServer(options: {
  initialPwd: string;
  existingDirs: string[];
}): Promise<MockFtpServer> {
  const commands: string[] = [];
  const storedFiles = new Map<string, string>();
  const createdDirs: string[] = [];
  const dirs = new Set<string>(['/', options.initialPwd, ...options.existingDirs]);
  const openSockets = new Set<net.Socket>();

  const controlServer = net.createServer((socket) => {
    openSockets.add(socket);
    socket.on('error', () => undefined);
    let cwd = options.initialPwd;
    let pasvServer: net.Server | null = null;
    let activeDataSock: net.Socket | null = null;
    let dataSockWaiter: ((sock: net.Socket) => void) | null = null;

    const sendLine = (line: string) => {
      socket.write(line + '\r\n');
    };

    const resolvePath = (arg: string): string => {
      if (arg.startsWith('/')) return path.posix.normalize(arg);
      return path.posix.normalize(path.posix.join(cwd, arg));
    };

    const getDataSocket = (): Promise<net.Socket> => {
      if (activeDataSock && !activeDataSock.destroyed) {
        const s = activeDataSock;
        activeDataSock = null;
        return Promise.resolve(s);
      }
      return new Promise((resolve) => {
        dataSockWaiter = resolve;
      });
    };

    const openDataPort = async (): Promise<number> => {
      if (pasvServer) {
        pasvServer.close();
      }
      activeDataSock = null;
      dataSockWaiter = null;

      return new Promise((resolve) => {
        pasvServer = net.createServer((dataSock) => {
          openSockets.add(dataSock);
          dataSock.on('error', () => undefined);
          dataSock.on('close', () => openSockets.delete(dataSock));
          if (dataSockWaiter) {
            const w = dataSockWaiter;
            dataSockWaiter = null;
            w(dataSock);
          } else {
            activeDataSock = dataSock;
          }
        });
        pasvServer.listen(0, '127.0.0.1', () => {
          const addr = pasvServer!.address() as net.AddressInfo;
          resolve(addr.port);
        });
      });
    };

    sendLine('220 MockFTP Ready');

    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf('\n');
        if (!line) continue;
        commands.push(line);
        void handleCommand(line);
      }
    });

    const handleCommand = async (line: string) => {
      const space = line.indexOf(' ');
      const cmd = (space === -1 ? line : line.slice(0, space)).toUpperCase();
      const arg = space === -1 ? '' : line.slice(space + 1);

      if (cmd === 'USER') return sendLine('331 Password required');
      if (cmd === 'PASS') return sendLine('230 Logged in');
      if (cmd === 'TYPE' || cmd === 'OPTS' || cmd === 'FEAT') return sendLine('200 OK');
      if (cmd === 'PWD') return sendLine(`257 "${cwd}" is current directory`);
      if (cmd === 'QUIT') {
        sendLine('221 Bye');
        socket.end();
        return;
      }
      if (cmd === 'CWD') {
        const target = resolvePath(arg || '/');
        if (dirs.has(target)) {
          cwd = target;
          return sendLine(`250 CWD command successful (${cwd})`);
        }
        return sendLine(`550 ${target}: No such directory`);
      }
      if (cmd === 'MKD') {
        const target = resolvePath(arg);
        dirs.add(target);
        createdDirs.push(target);
        return sendLine(`257 "${target}" created`);
      }
      if (cmd === 'EPSV') {
        return sendLine('500 EPSV not supported');
      }
      if (cmd === 'PASV') {
        const p = await openDataPort();
        const p1 = (p >> 8) & 255;
        const p2 = p & 255;
        return sendLine(`227 Entering Passive Mode (127,0,0,1,${p1},${p2})`);
      }
      if (cmd === 'LIST') {
        const listLines: string[] = [];
        for (const d of dirs) {
          if (d !== cwd && path.posix.dirname(d) === cwd) {
            listLines.push(`drwxr-xr-x 1 owner group 0 Jan 01 00:00 ${path.posix.basename(d)}`);
          }
        }
        const payload = listLines.join('\r\n') + (listLines.length ? '\r\n' : '');
        const dataSock = await getDataSocket();
        sendLine('150 Opening ASCII mode data connection');
        dataSock.end(payload, () => sendLine('226 Transfer complete'));
        return;
      }
      if (cmd === 'STOR') {
        const fullTarget = resolvePath(arg);
        const dataSock = await getDataSocket();
        const chunks: Buffer[] = [];
        dataSock.on('data', (c) => chunks.push(c));
        dataSock.on('end', () => {
          storedFiles.set(fullTarget, Buffer.concat(chunks).toString('utf8'));
          sendLine('226 Transfer complete');
        });
        sendLine('150 Ok to send data');
        return;
      }
      if (cmd === 'DELE') {
        const fullTarget = resolvePath(arg);
        if (storedFiles.has(fullTarget)) {
          storedFiles.delete(fullTarget);
          return sendLine('250 Deleted');
        }
        return sendLine('550 File not found');
      }
      sendLine('502 Command not implemented');
    };

    socket.on('close', () => {
      openSockets.delete(socket);
      pasvServer?.close();
    });
  });

  await new Promise<void>((resolve) => controlServer.listen(0, '127.0.0.1', resolve));
  const address = controlServer.address() as net.AddressInfo;

  return {
    port: address.port,
    commands,
    storedFiles,
    createdDirs,
    close: () =>
      new Promise((resolve) => {
        for (const s of openSockets) {
          s.destroy();
        }
        openSockets.clear();
        controlServer.close(() => resolve());
      })
  };
}

const cleanupPaths: string[] = [];
const activeServers: MockFtpServer[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    await activeServers.pop()!.close();
  }
  while (cleanupPaths.length > 0) {
    fs.rmSync(cleanupPaths.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('FTP transport & hosting compatibility', () => {
  it('detects common shared-hosting web roots accurately', () => {
    expect(detectWebRootPath('/', ['htdocs', 'logs'])).toBe('/htdocs');
    expect(detectWebRootPath('/home/u123', ['mail', 'public_html'])).toBe('/home/u123/public_html');
    expect(detectWebRootPath('/', ['httpdocs'])).toBe('/httpdocs');
    expect(detectWebRootPath('/', ['index.php', 'assets'])).toBe('/');
  });

  it('never creates directories during testConnection and detects /htdocs', async () => {
    const server = await startMockFtpServer({
      initialPwd: '/',
      existingDirs: ['/htdocs']
    });
    activeServers.push(server);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-ftp-'));
    cleanupPaths.push(tmpDir);

    const cfg = {
      ...createDefaultConfig(tmpDir),
      host: '127.0.0.1',
      port: server.port,
      remotePath: '/public_html'
    };

    const transport = new FtpTransport(cfg, { username: 'u', password: 'p' });
    const res = await transport.testConnection();

    expect(res.ok).toBe(true);
    expect(res.directories).toEqual(['htdocs']);
    expect(res.suggestedRemotePath).toBe('/htdocs');
    expect(res.remotePathExists).toBe(false);
    // Crucial check: testConnection must NOT MKD /public_html
    expect(server.createdDirs).toEqual([]);
  });

  it('guards against creating /public_html when server has /htdocs', async () => {
    const server = await startMockFtpServer({
      initialPwd: '/',
      existingDirs: ['/htdocs']
    });
    activeServers.push(server);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-ftp-'));
    cleanupPaths.push(tmpDir);

    const cfg = {
      ...createDefaultConfig(tmpDir),
      host: '127.0.0.1',
      port: server.port,
      remotePath: '/public_html'
    };

    const transport = new FtpTransport(cfg, { username: 'u', password: 'p' });
    await expect(transport.connect()).rejects.toThrow('/htdocs');
    expect(server.createdDirs).toEqual([]);
  });

  it('uploads nested and root files via CWD + basename even when home pwd is non-root', async () => {
    const server = await startMockFtpServer({
      initialPwd: '/home/site1',
      existingDirs: ['/home/site1/htdocs']
    });
    activeServers.push(server);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushftp-ftp-'));
    cleanupPaths.push(tmpDir);
    fs.mkdirSync(path.join(tmpDir, 'css'));
    fs.writeFileSync(path.join(tmpDir, 'css', 'a.css'), 'a{}');
    fs.writeFileSync(path.join(tmpDir, 'index.php'), '<?php ?>');
    fs.writeFileSync(path.join(tmpDir, 'css', 'b.css'), 'b{}');

    const cfg = {
      ...createDefaultConfig(tmpDir),
      host: '127.0.0.1',
      port: server.port,
      remotePath: '/htdocs'
    };

    const transport = new FtpTransport(cfg, { username: 'u', password: 'p' });
    await transport.connect();
    await transport.uploadFile(path.join(tmpDir, 'css', 'a.css'), 'css/a.css');
    await transport.uploadFile(path.join(tmpDir, 'index.php'), 'index.php');
    await transport.uploadFile(path.join(tmpDir, 'css', 'b.css'), 'css/b.css');
    await transport.disconnect();

    expect(server.storedFiles.get('/home/site1/htdocs/css/a.css')).toBe('a{}');
    expect(server.storedFiles.get('/home/site1/htdocs/index.php')).toBe('<?php ?>');
    expect(server.storedFiles.get('/home/site1/htdocs/css/b.css')).toBe('b{}');
    // Verify STOR used bare filenames inside CWD rather than absolute paths
    expect(server.commands).toContain('STOR a.css');
    expect(server.commands).toContain('STOR index.php');
    expect(server.commands).toContain('STOR b.css');
  });
});
