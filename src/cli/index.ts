import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import pc from 'picocolors';
import {
  addRecentProject,
  createDefaultConfig,
  executeDeploy,
  getDefaultPort,
  getProjectOverview,
  installGitHook,
  isProjectInitialized,
  loadCredentials,
  loadPreferences,
  loadProjectConfig,
  planDeploy,
  removeGitHook,
  rollbackToCommit,
  saveCredentials,
  saveProjectConfig,
  setLanguagePreference,
  testServerConnection,
  watchProjectFiles,
  type DeployedFile,
  type FileChange,
  type GitHookType,
  type Language,
  type ProtocolType,
  type RemoteInspectResult
} from '../core';
import { APP_BRAND, t } from '../i18n';
import { startMcpServer } from '../mcp/server';
import { askConfirm, askPassword, askText } from './prompts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getLang(): Language {
  return loadPreferences().language;
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

/**
 * Git Bash (MSYS) rewrites "/htdocs" into "C:/Program Files/Git/htdocs" before Node sees it.
 * A remote FTP path never has a drive letter, so undo that conversion.
 */
function undoMsysPathConversion(value: string | undefined): string | undefined {
  if (!value || !process.env.MSYSTEM || !/^[A-Za-z]:[\\/]/.test(value)) return value;
  const exePath = process.env.EXEPATH;
  const roots = [exePath ? path.dirname(exePath) : '', 'C:\\Program Files\\Git', 'C:\\msys64']
    .filter(Boolean)
    .map((r) => r.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase());
  const normalized = value.replace(/\\/g, '/');
  for (const root of roots) {
    if (normalized.toLowerCase().startsWith(root + '/') || normalized.toLowerCase() === root) {
      return normalized.slice(root.length) || '/';
    }
  }
  return value;
}

function printChanges(changes: FileChange[], lang: Language): void {
  const maxShow = 40;
  const shown = changes.slice(0, maxShow);
  for (const ch of shown) {
    if (ch.kind === 'added') {
      console.log(`  ${pc.green('+')} ${ch.path} ${pc.dim(`(${t(lang, 'added')}, ${formatBytes(ch.size)})`)}`);
    } else if (ch.kind === 'modified') {
      console.log(`  ${pc.yellow('~')} ${ch.path} ${pc.dim(`(${t(lang, 'modified')}, ${formatBytes(ch.size)})`)}`);
    } else {
      console.log(`  ${pc.red('-')} ${ch.path} ${pc.dim(`(${t(lang, 'deleted')})`)}`);
    }
  }
  if (changes.length > maxShow) {
    console.log(pc.dim(`  ... +${changes.length - maxShow} more`));
  }
}

interface InitOptions {
  dir: string;
  yes?: boolean;
  json?: boolean;
  name?: string;
  protocol?: string;
  host?: string;
  port?: string;
  user?: string;
  password?: string;
  key?: string;
  remote?: string;
  local?: string;
  deleteRemoved?: boolean;
  gitignore?: boolean;
  insecureTls?: boolean;
  test?: boolean;
  site?: string;
}

async function runInit(projectDir: string, opts: InitOptions): Promise<void> {
  const lang = getLang();
  const existing = loadProjectConfig(projectDir);
  const defaults = isProjectInitialized(projectDir) ? existing : createDefaultConfig(projectDir);
  const existingCreds = loadCredentials(projectDir);

  const nonInteractive = Boolean(opts.yes || opts.json || (opts.host && (opts.user || process.env.PUSHFTP_USERNAME)));

  if (nonInteractive) {
    const protoRaw = (opts.protocol ?? defaults.protocol).toLowerCase();
    const protocol: ProtocolType =
      protoRaw === 'ftps' || protoRaw === 'sftp' ? protoRaw : 'ftp';
    const host = (opts.host ?? defaults.host).trim();
    const port = Number(opts.port) || (opts.protocol ? getDefaultPort(protocol) : defaults.port || getDefaultPort(protocol));
    const username = (opts.user ?? process.env.PUSHFTP_USERNAME ?? existingCreds?.username ?? '').trim();
    const password = opts.password ?? process.env.PUSHFTP_PASSWORD ?? existingCreds?.password;
    const privateKeyPath = opts.key ?? process.env.PUSHFTP_PRIVATE_KEY ?? existingCreds?.privateKeyPath;

    if (!host) {
      const errMsg = 'Server host is required (--host).';
      if (opts.json) printJson({ ok: false, error: errMsg });
      else console.error(pc.red(errMsg));
      process.exitCode = 1;
      return;
    }

    let remotePath = undoMsysPathConversion(opts.remote) ?? defaults.remotePath;
    let inspected: RemoteInspectResult | undefined;

    if (opts.test || !remotePath) {
      try {
        inspected = await testServerConnection(
          { ...defaults, protocol, host, port, remotePath: remotePath || '/' },
          { username, password, privateKeyPath }
        );
        if (!remotePath && inspected.suggestedRemotePath) {
          remotePath = inspected.suggestedRemotePath;
        }
      } catch (err) {
        if (opts.test) {
          const errMsg = err instanceof Error ? err.message : String(err);
          if (opts.json) printJson({ ok: false, error: errMsg });
          else console.error(pc.red(`${t(lang, 'connectionFailed')}: ${errMsg}`));
          process.exitCode = 1;
          return;
        }
      }
    }

    const nextConfig = {
      ...defaults,
      name: opts.name ?? defaults.name,
      protocol,
      host,
      port,
      remotePath: remotePath || '/',
      localDir: opts.local ?? defaults.localDir,
      deleteRemoved: opts.deleteRemoved ?? defaults.deleteRemoved,
      respectGitignore: opts.gitignore ?? defaults.respectGitignore,
      allowInsecureTls: opts.insecureTls ?? defaults.allowInsecureTls,
      siteUrl: opts.site ?? defaults.siteUrl
    };

    saveProjectConfig(projectDir, nextConfig);
    if (username || password || privateKeyPath) {
      saveCredentials(projectDir, {
        username,
        password,
        privateKeyPath
      });
    }
    addRecentProject(projectDir);

    if (opts.json) {
      printJson({
        ok: true,
        projectDir,
        config: loadProjectConfig(projectDir),
        inspected
      });
    } else {
      console.log(pc.green(`✓ ${t(lang, 'cliSaved')}`));
    }
    return;
  }

  console.log('');
  console.log(pc.bold(pc.cyan(`${APP_BRAND} — ${t(lang, 'cliInitTitle')}`)));
  console.log(pc.dim(t(lang, 'openSourceZeroData')));
  console.log('');

  const name = await askText(t(lang, 'projectName'), defaults.name);
  const protoInput = (await askText(`${t(lang, 'protocol')} [ftp/ftps/sftp]`, defaults.protocol)).toLowerCase();
  const protocol: ProtocolType =
    protoInput === 'ftps' || protoInput === 'sftp' ? protoInput : 'ftp';

  const host = await askText(t(lang, 'host'), defaults.host);
  const portRaw = await askText(t(lang, 'port'), String(getDefaultPort(protocol)));
  const port = Number(portRaw) || getDefaultPort(protocol);

  const username = await askText(t(lang, 'username'), existingCreds?.username ?? '');
  const passwordInput = await askPassword(
    existingCreds?.password
      ? `${t(lang, 'password')} (${t(lang, 'passwordPlaceholderKeep')})`
      : t(lang, 'password')
  );

  let privateKeyPath = existingCreds?.privateKeyPath ?? '';
  if (protocol === 'sftp') {
    privateKeyPath = await askText(t(lang, 'privateKeyPath'), privateKeyPath);
  }

  let detectedRemotePath = defaults.remotePath || '/';
  let detectedDirs: string[] = [];
  const tempCreds = {
    username,
    password: passwordInput || existingCreds?.password,
    privateKeyPath: privateKeyPath || undefined
  };

  if (host.trim() && username.trim()) {
    process.stdout.write(pc.dim(t(lang, 'cliTesting') + ' '));
    try {
      const inspect = await testServerConnection(
        { ...defaults, name, protocol, host, port, remotePath: defaults.remotePath || '/' },
        tempCreds
      );
      if (inspect.ok) {
        console.log(pc.green(t(lang, 'connectionSuccess')));
        detectedDirs = inspect.directories ?? [];
        if (inspect.suggestedRemotePath && !defaults.remotePath) {
          detectedRemotePath = inspect.suggestedRemotePath;
        }
        if (detectedDirs.length > 0) {
          console.log(pc.dim(`  ${t(lang, 'detectedFoldersLabel')}: ${detectedDirs.map((d) => '/' + d).join(', ')}`));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(pc.yellow(`${t(lang, 'connectionFailed')}: ${msg}`));
    }
  }

  const remotePath = await askText(t(lang, 'remotePath'), detectedRemotePath);
  const localDir = await askText(t(lang, 'localDir'), defaults.localDir);
  const siteUrl = await askText(t(lang, 'siteUrl'), defaults.siteUrl ?? '');
  const deleteRemoved = await askConfirm(t(lang, 'deleteRemoved'), defaults.deleteRemoved);
  const respectGitignore = await askConfirm(t(lang, 'respectGitignore'), defaults.respectGitignore);

  let allowInsecureTls = defaults.allowInsecureTls;
  if (protocol === 'ftps') {
    allowInsecureTls = await askConfirm(t(lang, 'allowInsecureTls'), defaults.allowInsecureTls);
  }

  const nextConfig = {
    ...defaults,
    name,
    protocol,
    host,
    port,
    remotePath,
    localDir,
    siteUrl,
    deleteRemoved,
    respectGitignore,
    allowInsecureTls
  };

  saveProjectConfig(projectDir, nextConfig);
  saveCredentials(projectDir, {
    username,
    password: passwordInput || undefined,
    privateKeyPath: privateKeyPath || undefined
  });
  addRecentProject(projectDir);

  console.log(pc.green(`\n✓ ${t(lang, 'cliSaved')}\n`));
}

async function runTest(projectDir: string, asJson?: boolean): Promise<void> {
  const lang = getLang();
  if (!isProjectInitialized(projectDir)) {
    const msg = t(lang, 'cliNotInitialized');
    if (asJson) printJson({ ok: false, error: msg });
    else console.error(pc.red(msg));
    process.exitCode = 1;
    return;
  }

  const config = loadProjectConfig(projectDir);
  const creds = loadCredentials(projectDir);
  if (!creds || !creds.username) {
    const msg = 'Server credentials are missing.';
    if (asJson) printJson({ ok: false, error: msg });
    else console.error(pc.red(msg));
    process.exitCode = 1;
    return;
  }

  try {
    const inspect = await testServerConnection(config, creds);
    if (asJson) {
      printJson(inspect);
      return;
    }
    console.log(pc.green(`✓ ${t(lang, 'connectionSuccess')}`));
    if (inspect.pwd) console.log(pc.dim(`  PWD: ${inspect.pwd}`));
    if (inspect.directories && inspect.directories.length > 0) {
      console.log(pc.dim(`  ${t(lang, 'detectedFoldersLabel')}: ${inspect.directories.map((d) => '/' + d).join(', ')}`));
    }
    if (inspect.remotePathExists === false) {
      console.log(pc.yellow(`  ${t(lang, 'remotePathMissingWarning', { path: config.remotePath })}`));
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (asJson) printJson({ ok: false, error: msg });
    else console.error(pc.red(`${t(lang, 'connectionFailed')}: ${msg}`));
    process.exitCode = 1;
  }
}

async function runStatusOrDiff(projectDir: string, asJson?: boolean): Promise<void> {
  const lang = getLang();
  if (!isProjectInitialized(projectDir)) {
    if (asJson) {
      printJson({ initialized: false, error: t(lang, 'cliNotInitialized') });
    } else {
      console.error(pc.red(t(lang, 'cliNotInitialized')));
    }
    process.exitCode = 1;
    return;
  }

  const overview = await getProjectOverview(projectDir);
  const plan = overview.plan;

  if (asJson) {
    printJson({
      initialized: overview.initialized,
      projectDir: overview.projectDir,
      hasCredentials: overview.hasCredentials,
      config: overview.config,
      git: overview.git,
      lastDeployedAt: overview.lastDeployedAt ?? null,
      changes: plan?.changes ?? [],
      unchangedCount: plan?.unchangedCount ?? 0,
      uploadBytes: plan?.uploadBytes ?? 0
    });
    return;
  }

  console.log('');
  console.log(pc.bold(`${overview.config.name}`) + pc.dim(` (${overview.config.protocol.toUpperCase()}://${overview.config.host}:${overview.config.port}${overview.config.remotePath})`));

  if (overview.git.isRepo) {
    console.log(
      pc.dim(
        `${t(lang, 'branch')}: ${overview.git.branch ?? 'HEAD'} • ${overview.git.commitShort ?? '-'}${overview.git.commitMessage ? ` — ${overview.git.commitMessage}` : ''}`
      )
    );
  } else {
    console.log(pc.dim(t(lang, 'noGitRepo')));
  }

  console.log(
    pc.dim(
      `${t(lang, 'lastDeploy')}: ${overview.lastDeployedAt ? new Date(overview.lastDeployedAt).toLocaleString() : t(lang, 'neverDeployed')}`
    )
  );
  console.log('');

  if (!plan || plan.changes.length === 0) {
    console.log(pc.green(`✓ ${t(lang, 'upToDate')}`));
    console.log('');
    return;
  }

  console.log(pc.bold(t(lang, 'changesWaiting', { count: plan.changes.length })));
  printChanges(plan.changes, lang);
  console.log(pc.dim(`\n${t(lang, 'unchangedCount', { count: plan.unchangedCount })}\n`));
}

async function runPush(
  projectDir: string,
  opts: {
    yes?: boolean;
    dryRun?: boolean;
    force?: boolean;
    commit?: string;
    json?: boolean;
    message?: string;
  }
): Promise<void> {
  const lang = getLang();
  const asJson = Boolean(opts.json);
  let message = opts.message;

  if (!isProjectInitialized(projectDir)) {
    if (asJson) printJson({ success: false, error: t(lang, 'cliNotInitialized') });
    else console.error(pc.red(t(lang, 'cliNotInitialized')));
    process.exitCode = 1;
    return;
  }

  if (!asJson) console.log(pc.dim(t(lang, 'cliCheckingChanges')));
  const plan = await planDeploy(projectDir, {
    forceAll: opts.force,
    commitRef: opts.commit
  });

  if (plan.changes.length === 0) {
    if (asJson) {
      printJson({
        success: true,
        dryRun: Boolean(opts.dryRun),
        uploaded: [],
        deleted: [],
        skipped: plan.unchangedCount,
        bytesTransferred: 0,
        durationMs: 0
      });
    } else {
      console.log(pc.green(`✓ ${t(lang, 'cliNothingToPush')}`));
    }
    return;
  }

  if (!asJson) {
    console.log('');
    console.log(
      pc.bold(`${plan.config.name}`) +
        pc.dim(` -> ${plan.config.protocol.toUpperCase()}://${plan.config.host}:${plan.config.port}${plan.config.remotePath}`)
    );
    printChanges(plan.changes, lang);
    console.log(
      pc.dim(
        `\n${t(lang, 'uploadCount', { count: plan.changes.filter((c) => c.kind !== 'deleted').length })} (${formatBytes(plan.uploadBytes)}), ${t(lang, 'deleteCount', { count: plan.changes.filter((c) => c.kind === 'deleted').length })}`
      )
    );
  }

  if (!opts.dryRun && !opts.yes && !asJson) {
    // Like `git commit`: ask what this push is about (Enter skips it)
    if (message === undefined && process.stdin.isTTY) {
      message = await askText(pc.cyan(t(lang, 'cliMessagePrompt')));
    }
    const ok = await askConfirm(t(lang, 'pushToFtp'), true);
    if (!ok) {
      console.log(pc.dim(t(lang, 'cliCancelled')));
      return;
    }
  } else if (!opts.dryRun && asJson && !opts.yes) {
    printJson({
      success: false,
      error: 'Pass --yes (-y) for non-interactive JSON push.'
    });
    process.exitCode = 1;
    return;
  }

  const result = await executeDeploy(projectDir, {
    dryRun: opts.dryRun,
    forceAll: opts.force,
    commitRef: opts.commit,
    message,
    onProgress: asJson
      ? undefined
      : (ev) => {
          if (ev.phase === 'connecting') {
            console.log(pc.cyan(t(lang, 'progressConnecting')));
          } else if (ev.phase === 'building') {
            console.log(pc.cyan(`${t(lang, 'progressBuilding')} (${ev.message ?? ''})`));
          } else if (ev.phase === 'uploading' && ev.currentFile) {
            console.log(pc.dim(`  [${ev.completedCount + 1}/${ev.totalCount}] ↑ ${ev.currentFile}`));
          } else if (ev.phase === 'deleting' && ev.currentFile) {
            console.log(pc.dim(`  [${ev.completedCount + 1}/${ev.totalCount}] ✕ ${ev.currentFile}`));
          }
        }
  });

  if (result.success) {
    addRecentProject(projectDir);
  } else {
    process.exitCode = 1;
  }

  if (asJson) {
    printJson(result);
    return;
  }

  if (!result.success) {
    console.error(pc.red(`\n✕ ${t(lang, 'deployFailed')}: ${result.error}`));
    return;
  }

  if (result.dryRun) {
    console.log(
      pc.cyan(
        `\n${t(lang, 'progressDryRunDone', {
          uploaded: result.uploaded.length,
          deleted: result.deleted.length
        })}\n`
      )
    );
  } else {
    console.log(
      pc.green(
        `\n✓ ${t(lang, 'progressDone', {
          uploaded: result.uploaded.length,
          deleted: result.deleted.length
        })} (${(result.durationMs / 1000).toFixed(1)}s)`
      )
    );
    if (result.historyEntry?.message) {
      console.log(`  ${pc.dim(t(lang, 'deployNoteLabel') + ':')} ${result.historyEntry.message}`);
    }
    console.log('');
  }
}

function formatHistoryFiles(files: DeployedFile[], max = 6): string {
  const symbol = (kind: DeployedFile['kind']) =>
    kind === 'added' ? pc.green('+') : kind === 'modified' ? pc.yellow('~') : pc.red('-');
  const shown = files.slice(0, max).map((f) => `${symbol(f.kind)} ${f.path}`);
  const extra = files.length > max ? pc.dim(` +${files.length - max}`) : '';
  return shown.join('  ') + extra;
}

async function runHistory(projectDir: string, asJson?: boolean): Promise<void> {
  const lang = getLang();
  const overview = await getProjectOverview(projectDir);
  if (asJson) {
    printJson({ history: overview.history });
    return;
  }

  if (overview.history.length === 0) {
    console.log(pc.dim(t(lang, 'historyEmpty')));
    return;
  }

  console.log('');
  for (const item of overview.history.slice(0, 15)) {
    const time = new Date(item.timestamp).toLocaleString();
    const commitTag = item.commitShort ? pc.cyan(item.commitShort) : pc.dim('local');
    const note = (item.message ?? item.commitMessage ?? '').split('\n')[0];
    const msg = note
      ? ` — ${pc.bold(note)}`
      : item.auto
        ? pc.dim(` — ${t(lang, 'historyAuto')}`)
        : '';
    const autoTag = item.auto && note ? pc.dim(` [${t(lang, 'historyAutoShort')}]`) : '';
    const rb = item.rolledBackFrom ? pc.yellow(` [rollback -> ${item.rolledBackFrom}]`) : '';
    console.log(
      `${time}  ${commitTag}${rb}${msg}${autoTag}  ${pc.dim(`(+${item.uploadedCount} / -${item.deletedCount}, ${formatBytes(item.bytesTransferred)})`)}`
    );
    if (item.files && item.files.length > 0) {
      console.log(`    ${formatHistoryFiles(item.files)}`);
    }
  }
  console.log('');
}

async function runRollback(
  projectDir: string,
  commitRef: string,
  opts: { yes?: boolean; json?: boolean; message?: string }
): Promise<void> {
  const lang = getLang();
  const asJson = Boolean(opts.json);

  if (!isProjectInitialized(projectDir)) {
    if (asJson) printJson({ success: false, error: t(lang, 'cliNotInitialized') });
    else console.error(pc.red(t(lang, 'cliNotInitialized')));
    process.exitCode = 1;
    return;
  }

  if (!opts.yes && !asJson) {
    const ok = await askConfirm(t(lang, 'rollbackConfirm', { commit: commitRef }), false);
    if (!ok) {
      console.log(pc.dim(t(lang, 'cliCancelled')));
      return;
    }
  } else if (asJson && !opts.yes) {
    printJson({ success: false, error: 'Pass --yes (-y) for non-interactive JSON rollback.' });
    process.exitCode = 1;
    return;
  }

  const result = await rollbackToCommit(projectDir, commitRef, {
    message: opts.message,
    onProgress: asJson
      ? undefined
      : (ev) => {
          if (ev.phase === 'uploading' && ev.currentFile) {
            console.log(pc.dim(`  [${ev.completedCount + 1}/${ev.totalCount}] ↑ ${ev.currentFile}`));
          } else if (ev.phase === 'deleting' && ev.currentFile) {
            console.log(pc.dim(`  [${ev.completedCount + 1}/${ev.totalCount}] ✕ ${ev.currentFile}`));
          }
        }
  });

  if (!result.success) {
    process.exitCode = 1;
  }

  if (asJson) {
    printJson(result);
    return;
  }

  if (!result.success) {
    console.error(pc.red(`\n✕ ${t(lang, 'deployFailed')}: ${result.error}`));
    return;
  }

  console.log(pc.green(`\n✓ ${t(lang, 'rollbackSuccess', { commit: commitRef.slice(0, 7) })}\n`));
}

function launchUi(targetDir: string): void {
  const resolvedTarget = path.resolve(targetDir);
  const appRoot = path.resolve(__dirname, '../..');
  const mainEntry = path.join(appRoot, 'dist', 'electron', 'main.js');

  let electronBin: string | null = null;
  try {
    // electron exports the binary path when required inside Node.js
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    electronBin = require('electron') as unknown as string;
  } catch {
    electronBin = null;
  }

  if (!electronBin || typeof electronBin !== 'string' || !fs.existsSync(electronBin)) {
    console.error(
      pc.red('Electron runtime not found. Install dependencies or run from the project root.')
    );
    process.exitCode = 1;
    return;
  }

  const childEnv = { ...process.env };
  delete childEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(electronBin, [mainEntry, `--project=${resolvedTarget}`], {
    detached: true,
    stdio: 'ignore',
    env: childEnv
  });
  child.unref();
}

const program = new Command();

program
  .name('pushftp')
  .description('Push PHP, HTML, CSS, and web projects to FTP/FTPS/SFTP like git push.')
  .version('0.1.0');

program
  .command('init')
  .description('Configure FTP/FTPS/SFTP deployment for the current folder')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('-y, --yes', 'Non-interactive mode (for scripts & AI agents)')
  .option('--json', 'Output JSON')
  .option('--name <name>', 'Project display name')
  .option('--protocol <protocol>', 'Protocol (ftp | ftps | sftp)')
  .option('--host <host>', 'FTP/SFTP host')
  .option('--port <port>', 'Server port')
  .option('--user <username>', 'Username (or set PUSHFTP_USERNAME)')
  .option('--password <password>', 'Password (prefer PUSHFTP_PASSWORD env var)')
  .option('--key <path>', 'SSH private key path for SFTP')
  .option('--remote <path>', 'Remote directory (e.g. /htdocs, /public_html)')
  .option('--local <dir>', 'Local directory to deploy (default .)')
  .option('--delete-removed', 'Delete remote files removed locally')
  .option('--no-gitignore', 'Do not apply .gitignore rules')
  .option('--insecure-tls', 'Allow self-signed FTPS certificates')
  .option('--test', 'Verify connection and auto-detect remote web root')
  .option('--site <url>', 'Public site URL for Live Preview (e.g. https://example.com)')
  .action(async (opts: InitOptions) => {
    await runInit(path.resolve(opts.dir), opts);
  });

program
  .command('test')
  .description('Test FTP/FTPS/SFTP connection and detect server folders (read-only)')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('--json', 'Output JSON')
  .action(async (opts: { dir: string; json?: boolean }) => {
    await runTest(path.resolve(opts.dir), opts.json);
  });

program
  .command('push')
  .alias('deploy')
  .description('Upload changed files to the configured FTP/SFTP server')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('-y, --yes', 'Skip confirmation prompt')
  .option('--dry-run', 'Preview changes without uploading or deleting')
  .option('--force', 'Upload all tracked files regardless of hash')
  .option('--commit <ref>', 'Deploy files from a specific Git commit')
  .option('--json', 'Output structured JSON (requires --yes for live push)')
  .option('-m, --message <text>', 'Deploy note shown in history, like a commit message')
  .action(
    async (opts: {
      dir: string;
      yes?: boolean;
      dryRun?: boolean;
      force?: boolean;
      commit?: string;
      json?: boolean;
      message?: string;
    }) => {
      await runPush(path.resolve(opts.dir), opts);
    }
  );

program
  .command('status')
  .description('Show project status and pending file changes')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('--json', 'Output structured JSON')
  .action(async (opts: { dir: string; json?: boolean }) => {
    await runStatusOrDiff(path.resolve(opts.dir), opts.json);
  });

program
  .command('diff')
  .description('Preview file differences waiting to be pushed')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('--json', 'Output structured JSON')
  .action(async (opts: { dir: string; json?: boolean }) => {
    await runStatusOrDiff(path.resolve(opts.dir), opts.json);
  });

program
  .command('history')
  .description('Show local deployment history')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('--json', 'Output structured JSON')
  .action(async (opts: { dir: string; json?: boolean }) => {
    await runHistory(path.resolve(opts.dir), opts.json);
  });

program
  .command('rollback <commit>')
  .description('Restore a previous Git commit to the FTP server')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('-y, --yes', 'Skip confirmation prompt')
  .option('--json', 'Output structured JSON (requires --yes)')
  .option('-m, --message <text>', 'Deploy note shown in history')
  .action(async (commit: string, opts: { dir: string; yes?: boolean; json?: boolean; message?: string }) => {
    await runRollback(path.resolve(opts.dir), commit, opts);
  });

program
  .command('hook <action> [type]')
  .description('Install, remove, or inspect automatic Git hook (post-commit | pre-push)')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .action(async (action: string, type: string | undefined, opts: { dir: string }) => {
    const lang = getLang();
    const dir = path.resolve(opts.dir);
    if (action === 'install') {
      const hookType: GitHookType = type === 'pre-push' ? 'pre-push' : 'post-commit';
      try {
        await installGitHook(dir, hookType);
        console.log(pc.green(t(lang, 'cliHookInstalled', { hook: hookType })));
      } catch {
        console.error(pc.red(t(lang, 'cliNotGitRepo')));
        process.exitCode = 1;
      }
      return;
    }
    if (action === 'remove') {
      await removeGitHook(dir);
      console.log(pc.green(t(lang, 'cliHookRemoved')));
      return;
    }
    const overview = await getProjectOverview(dir);
    console.log(overview.git.activeHook ?? 'none');
  });

program
  .command('watch')
  .description('Watch files and automatically push to FTP on save (Ctrl+S)')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('-m, --message <text>', 'Note added to every auto-push of this session')
  .action(async (opts: { dir: string; message?: string }) => {
    const lang = getLang();
    const dir = path.resolve(opts.dir);
    if (!isProjectInitialized(dir)) {
      console.error(pc.red(t(lang, 'cliNotInitialized')));
      process.exit(1);
    }

    console.log(pc.cyan(`\n${t(lang, 'cliWatching')}\n`));

    let running = false;
    let queued = false;

    const trigger = async () => {
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        const plan = await planDeploy(dir);
        if (plan.changes.length > 0) {
          console.log(pc.dim(`[${new Date().toLocaleTimeString()}]`), t(lang, 'changesWaiting', { count: plan.changes.length }));
          const res = await executeDeploy(dir, {
            auto: true,
            message: opts.message,
            onProgress: (ev) => {
              if (ev.phase === 'uploading' && ev.currentFile) {
                console.log(pc.dim(`  ↑ ${ev.currentFile}`));
              } else if (ev.phase === 'deleting' && ev.currentFile) {
                console.log(pc.dim(`  ✕ ${ev.currentFile}`));
              }
            }
          });
          if (res.success) {
            console.log(pc.green(`  ✓ ${t(lang, 'progressDone', { uploaded: res.uploaded.length, deleted: res.deleted.length })}`));
          } else {
            console.error(pc.red(`  ✕ ${t(lang, 'deployFailed')}: ${res.error ?? ''}`));
          }
        }
      } finally {
        running = false;
        if (queued) {
          queued = false;
          void trigger();
        }
      }
    };

    await trigger();
    const handle = watchProjectFiles(dir, () => {
      void trigger();
    });

    process.on('SIGINT', () => {
      handle.close();
      console.log('');
      process.exit(0);
    });
  });

program
  .command('mcp')
  .description('Run the PushFTP MCP server (stdio) so AI assistants can call PushFTP as tools')
  .option('-d, --dir <path>', 'Default project directory for tool calls', process.cwd())
  .action((opts: { dir: string }) => {
    startMcpServer({ baseDir: path.resolve(opts.dir) });
  });

program
  .command('ui [dir]')
  .description('Open the minimal PushFTP desktop UI')
  .action((dir?: string) => {
    launchUi(dir ?? process.cwd());
  });

program
  .command('lang [language]')
  .description('Get or set language (tr | en)')
  .action((language?: string) => {
    if (!language) {
      console.log(getLang());
      return;
    }
    const next: Language = language.toLowerCase() === 'en' ? 'en' : 'tr';
    setLanguagePreference(next);
    console.log(pc.green(t(next, 'cliLanguageSet')));
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(pc.red(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
