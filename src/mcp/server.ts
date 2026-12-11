import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  executeDeploy,
  getProjectOverview,
  isProjectInitialized,
  loadCredentials,
  loadProjectConfig,
  rollbackToCommit,
  testServerConnection,
  type DeployResult,
  type ProjectOverview
} from '../core';

/*
 * PushFTP MCP server (Model Context Protocol, stdio transport).
 *
 * AI assistants such as Claude Code, Cursor, Antigravity, Windsurf or Claude Desktop start
 * `pushftp mcp` as a subprocess and call PushFTP as tools instead of parsing terminal output.
 * Messages are newline-delimited JSON-RPC 2.0 on stdin/stdout; stdout carries nothing else.
 *
 * Both handshakes are supported: the classic `initialize` lifecycle (2024-11-05 … 2025-11-25)
 * and the stateless `server/discover` of 2026-07-28.
 */

const LATEST_VERSION = '2026-07-28';
const SUPPORTED_VERSIONS = [LATEST_VERSION, '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LEGACY_VERSIONS = SUPPORTED_VERSIONS.filter((v) => v !== LATEST_VERSION);

const INSTRUCTIONS = [
  'PushFTP deploys a local website (PHP, HTML, CSS, JS, WordPress, Laravel or a built SPA) to its FTP/FTPS/SFTP hosting, uploading only files that changed since the last deploy.',
  'Workflow: 1) call pushftp_status to see pending added/modified/deleted files; 2) optionally call pushftp_push with dryRun=true to preview; 3) call pushftp_push with a short `message` that says what changed — it is stored in the deploy history like a commit message.',
  'If a project is not configured yet, ask the user to run `pushftp init` or `pushftp ui` themselves. Never ask for FTP passwords in chat and never read or print .pushftp.credentials.json.',
  'Every tool takes an optional `dir` (project folder); it defaults to the folder the server was started in.'
].join(' ');

type JsonValue = unknown;

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

interface ToolResult {
  resultType: 'complete';
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: JsonValue;
  isError?: boolean;
}

const dirProperty = {
  type: 'string',
  description: 'Project folder (absolute, or relative to where the server was started). Optional.'
};

export const TOOLS: ToolDefinition[] = [
  {
    name: 'pushftp_status',
    title: 'Pending changes',
    description:
      'Show which files would be uploaded or deleted on the next push, the server target, project type, Git branch/commit and the last deploy time. Read-only; call it first.',
    inputSchema: { type: 'object', properties: { dir: dirProperty }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: 'pushftp_push',
    title: 'Push changed files',
    description:
      'Upload changed files to the configured FTP/FTPS/SFTP server (only added/modified files; deletes only if the project enables it). A `message` describing the change is required for a real push and is shown in the deploy history like a commit message. Use dryRun=true to preview without touching the server.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: dirProperty,
        message: {
          type: 'string',
          description: 'What changed, e.g. "Fix mobile menu on index.php". Required unless dryRun is true.'
        },
        dryRun: { type: 'boolean', description: 'Only list what would be uploaded/deleted.', default: false },
        force: { type: 'boolean', description: 'Re-upload every tracked file, not just changed ones.', default: false }
      },
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }
  },
  {
    name: 'pushftp_history',
    title: 'Deploy history',
    description:
      'List recent deploys with their message, time, commit, and the files that were uploaded/deleted. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: dirProperty,
        limit: { type: 'integer', minimum: 1, maximum: 40, default: 10, description: 'How many entries to return.' }
      },
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: 'pushftp_test_connection',
    title: 'Test server connection',
    description:
      'Log in to the configured server and list its top-level folders (detects /htdocs, /public_html …) without creating or changing anything.',
    inputSchema: { type: 'object', properties: { dir: dirProperty }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: 'pushftp_rollback',
    title: 'Roll back to a Git commit',
    description:
      'Upload the files of an earlier Git commit to the server so the live site matches that version. The local working folder is not modified. Only for Git projects.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: dirProperty,
        commit: { type: 'string', description: 'Commit SHA or ref to restore, e.g. "a1b2c3d".' },
        message: { type: 'string', description: 'Why the rollback is done (stored in history).' }
      },
      required: ['commit'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }
  }
];

function textResult(text: string, structured?: JsonValue, isError = false): ToolResult {
  const result: ToolResult = { resultType: 'complete', content: [{ type: 'text', text }] };
  if (structured !== undefined) {
    result.structuredContent = structured;
    // Clients without structuredContent support still get the data as text
    result.content.push({ type: 'text', text: JSON.stringify(structured, null, 2) });
  }
  if (isError) result.isError = true;
  return result;
}

function errorResult(message: string): ToolResult {
  return textResult(message, undefined, true);
}

function describeTarget(overview: ProjectOverview): string {
  const c = overview.config;
  return `${c.protocol}://${c.host || '?'}:${c.port}${c.remotePath || '/'}`;
}

function summarizeDeploy(result: DeployResult, label: string): string {
  if (!result.success) return `${label} failed: ${result.error ?? 'unknown error'}`;
  if (result.uploaded.length === 0 && result.deleted.length === 0) {
    return `Nothing to push — the server is already up to date (${result.skipped} unchanged files).`;
  }
  const verb = result.dryRun ? 'Would upload' : 'Uploaded';
  const delVerb = result.dryRun ? 'would delete' : 'deleted';
  const lines = [
    `${verb} ${result.uploaded.length} file(s), ${delVerb} ${result.deleted.length}, skipped ${result.skipped} unchanged in ${(result.durationMs / 1000).toFixed(1)}s.`
  ];
  if (result.historyEntry?.message) lines.push(`Note: ${result.historyEntry.message}`);
  return lines.join('\n');
}

export function createToolHandler(baseDir: string) {
  const resolveDir = (args: Record<string, unknown>): string => {
    const raw = typeof args.dir === 'string' && args.dir.trim() ? args.dir.trim() : '';
    return raw ? path.resolve(baseDir, raw) : baseDir;
  };

  const requireProject = (dir: string): string | null => {
    if (!fs.existsSync(dir)) return `Folder not found: ${dir}`;
    if (!isProjectInitialized(dir)) {
      return `PushFTP is not set up in ${dir} (no pushftp.json). Ask the user to run "pushftp init" or "pushftp ui" in that folder.`;
    }
    return null;
  };

  return async function callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const dir = resolveDir(args);

    switch (name) {
      case 'pushftp_status': {
        if (!fs.existsSync(dir)) return errorResult(`Folder not found: ${dir}`);
        const overview = await getProjectOverview(dir);
        const changes = overview.plan?.changes ?? [];
        const data = {
          projectDir: overview.projectDir,
          initialized: overview.initialized,
          projectType: overview.profile.label,
          target: overview.initialized ? describeTarget(overview) : null,
          siteUrl: overview.config.siteUrl || null,
          hasCredentials: overview.hasCredentials,
          git: overview.git,
          lastDeployedAt: overview.lastDeployedAt ?? null,
          changes,
          unchangedCount: overview.plan?.unchangedCount ?? 0,
          uploadBytes: overview.plan?.uploadBytes ?? 0
        };
        if (!overview.initialized) {
          return textResult(
            `PushFTP is not set up in this folder yet (looks like a ${overview.profile.label} project). Ask the user to run "pushftp init" or "pushftp ui".`,
            data
          );
        }
        const summary =
          changes.length === 0
            ? `Server ${describeTarget(overview)} is up to date.`
            : `${changes.length} change(s) waiting for ${describeTarget(overview)}: ` +
              changes
                .slice(0, 20)
                .map((c) => `${c.kind === 'added' ? '+' : c.kind === 'modified' ? '~' : '-'}${c.path}`)
                .join(', ') +
              (changes.length > 20 ? ` … (+${changes.length - 20})` : '');
        return textResult(summary, data);
      }

      case 'pushftp_push': {
        const problem = requireProject(dir);
        if (problem) return errorResult(problem);
        const dryRun = args.dryRun === true;
        const message = typeof args.message === 'string' ? args.message.trim() : '';
        if (!dryRun && !message) {
          return errorResult('A `message` describing the change is required for a real push (or set dryRun=true).');
        }
        if (!dryRun) {
          const config = loadProjectConfig(dir);
          const creds = loadCredentials(dir);
          if (!config.host.trim() || !creds?.username) {
            return errorResult('Server host or credentials are missing. Ask the user to finish setup with "pushftp init" or "pushftp ui".');
          }
        }
        const result = await executeDeploy(dir, {
          dryRun,
          forceAll: args.force === true,
          message: message || undefined
        });
        return textResult(summarizeDeploy(result, 'Push'), result, !result.success);
      }

      case 'pushftp_history': {
        const problem = requireProject(dir);
        if (problem) return errorResult(problem);
        const limitRaw = Number(args.limit);
        const limit = Number.isFinite(limitRaw) ? Math.min(40, Math.max(1, Math.floor(limitRaw))) : 10;
        const overview = await getProjectOverview(dir);
        const history = overview.history.slice(0, limit);
        const text =
          history.length === 0
            ? 'No deploys yet.'
            : history
                .map((h) => {
                  const note = h.message ?? h.commitMessage ?? (h.auto ? 'Auto-push (on save)' : 'No note');
                  return `${h.timestamp}  ${note}  (+${h.uploadedCount} / -${h.deletedCount})`;
                })
                .join('\n');
        return textResult(text, { history });
      }

      case 'pushftp_test_connection': {
        const problem = requireProject(dir);
        if (problem) return errorResult(problem);
        const config = loadProjectConfig(dir);
        const creds = loadCredentials(dir);
        if (!creds?.username) return errorResult('Server credentials are missing.');
        try {
          const inspect = await testServerConnection(config, creds);
          const folders = (inspect.directories ?? []).map((d) => '/' + d).join(', ');
          return textResult(
            `Connected to ${config.host}. Folders: ${folders || '(none listed)'}` +
              (inspect.remotePathExists === false ? `. Warning: ${config.remotePath} does not exist on the server.` : ''),
            inspect
          );
        } catch (err) {
          return errorResult(`Connection failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      case 'pushftp_rollback': {
        const problem = requireProject(dir);
        if (problem) return errorResult(problem);
        const commit = typeof args.commit === 'string' ? args.commit.trim() : '';
        if (!commit) return errorResult('`commit` is required.');
        const message = typeof args.message === 'string' && args.message.trim() ? args.message.trim() : `Rollback to ${commit.slice(0, 7)}`;
        const result = await rollbackToCommit(dir, commit, { message });
        return textResult(summarizeDeploy(result, 'Rollback'), result, !result.success);
      }

      default:
        throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
    }
  };
}

export function startMcpServer(options: { baseDir: string }): void {
  const baseDir = path.resolve(options.baseDir);
  const callTool = createToolHandler(baseDir);
  let version = '0.0.0';
  try {
    version = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version;
  } catch {
    // keep default
  }
  const serverInfo = { name: 'pushftp', title: 'PushFTP', version };

  // stdout is reserved for protocol messages: route any stray logging to stderr
  const toStderr = (...args: unknown[]) => process.stderr.write(args.map(String).join(' ') + '\n');
  console.log = toStderr;
  console.info = toStderr;
  console.warn = toStderr;

  const send = (message: Record<string, unknown>) => {
    process.stdout.write(JSON.stringify(message) + '\n');
  };
  const reply = (id: JsonRpcRequest['id'], result: unknown) => send({ jsonrpc: '2.0', id, result });
  const fail = (id: JsonRpcRequest['id'], code: number, message: string, data?: unknown) =>
    send({ jsonrpc: '2.0', id: id ?? null, error: data === undefined ? { code, message } : { code, message, data } });

  // Deploys touch the same state file: run tool calls one after another
  let queue: Promise<void> = Promise.resolve();

  const handle = async (req: JsonRpcRequest): Promise<void> => {
    const isNotification = req.id === undefined;
    const params = req.params ?? {};
    const meta = (params._meta ?? {}) as Record<string, unknown>;
    const requested = meta['io.modelcontextprotocol/protocolVersion'];
    if (typeof requested === 'string' && !SUPPORTED_VERSIONS.includes(requested)) {
      if (!isNotification) {
        fail(req.id, -32022, 'Unsupported protocol version', { supported: SUPPORTED_VERSIONS, requested });
      }
      return;
    }

    switch (req.method) {
      case 'initialize': {
        const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        reply(req.id, {
          protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo,
          instructions: INSTRUCTIONS
        });
        return;
      }
      case 'server/discover':
        reply(req.id, {
          resultType: 'complete',
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: { tools: { listChanged: false } },
          instructions: INSTRUCTIONS,
          _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
          ttlMs: 3_600_000,
          cacheScope: 'public'
        });
        return;
      case 'ping':
        if (!isNotification) reply(req.id, { resultType: 'complete' });
        return;
      case 'tools/list':
        reply(req.id, { resultType: 'complete', tools: TOOLS });
        return;
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        if (!TOOLS.some((tool) => tool.name === name)) {
          fail(req.id, -32602, `Unknown tool: ${name}`);
          return;
        }
        queue = queue.then(async () => {
          try {
            reply(req.id, await callTool(name, args));
          } catch (err) {
            // Tool failures go back as results so the model can read them and self-correct
            reply(req.id, errorResult(err instanceof Error ? err.message : String(err)));
          }
        });
        await queue;
        return;
      }
      default:
        if (isNotification) return; // notifications/initialized, notifications/cancelled …
        fail(req.id, -32601, `Method not found: ${req.method}`);
    }
  };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      fail(null, -32700, 'Parse error');
      return;
    }
    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of messages) {
      if (!msg || typeof msg !== 'object' || typeof (msg as JsonRpcRequest).method !== 'string') {
        // Responses from the client (we never send requests) or invalid objects
        if (msg && typeof msg === 'object' && 'id' in msg && !('result' in msg) && !('error' in msg)) {
          fail((msg as JsonRpcRequest).id, -32600, 'Invalid Request');
        }
        continue;
      }
      void handle(msg as JsonRpcRequest).catch((err) => {
        const req = msg as JsonRpcRequest;
        if (req.id !== undefined) fail(req.id, -32603, err instanceof Error ? err.message : String(err));
      });
    }
  });
  rl.on('close', () => {
    void queue.finally(() => process.exit(0));
  });
}
