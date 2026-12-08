import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadState, recordEventAndRefresh } from '../core/state.mjs';
import { runDemoStep, resetDemoWorkspace } from '../core/simulator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://live-arch/app.html';
const UI_HTML_PATH = process.env.LIVE_ARCH_HTML || path.resolve(__dirname, '../ui/index.html');
const DEFAULT_WORKSPACE = process.env.LIVE_ARCH_WORKSPACE || path.resolve(__dirname, '../demo-project');

let currentWorkspace = path.resolve(DEFAULT_WORKSPACE);
let watcher = null;
let debounceTimer = null;
let pendingFile = null;
let suppressFsUntil = 0;

function shouldIgnoreRel(rel) {
  if (!rel) return true;
  const norm = rel.split(path.sep).join('/');
  return (
    norm.startsWith('.live-arch') ||
    norm.startsWith('.git') ||
    norm.includes('node_modules') ||
    norm.endsWith('.tmp')
  );
}

function attachWorkspaceWatcher(workspaceDir) {
  if (watcher) {
    try { watcher.close(); } catch {}
    watcher = null;
  }
  if (!fs.existsSync(workspaceDir)) return;
  try {
    watcher = fs.watch(workspaceDir, { recursive: true }, (eventType, filename) => {
      if (Date.now() < suppressFsUntil) return;
      if (!filename || shouldIgnoreRel(filename)) return;
      pendingFile = filename.split(path.sep).join('/');
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (Date.now() < suppressFsUntil) return;
        const target = pendingFile;
        const full = path.join(workspaceDir, target);
        const exists = fs.existsSync(full);
        try {
          recordEventAndRefresh(workspaceDir, {
            source: 'fs',
            type: exists ? eventType : 'delete',
            title: exists ? `파일 변경 감지: ${path.posix.basename(target)}` : `파일 삭제 감지: ${path.posix.basename(target)}`,
            detail: target,
            targetNode: exists ? target : null,
            status: 'ok',
          });
        } catch {}
      }, 200);
    });
  } catch {}
}

attachWorkspaceWatcher(currentWorkspace);

function switchWorkspace(newDir) {
  const resolved = path.resolve(newDir);
  if (!fs.existsSync(resolved)) return false;
  if (resolved !== currentWorkspace) {
    currentWorkspace = resolved;
    attachWorkspaceWatcher(currentWorkspace);
  }
  return true;
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const TOOLS = [
  {
    name: 'open_live_arch',
    title: 'Live Arch',
    description: 'Open the real-time codebase architecture and agent harness flow studio in the side pane. Optionally pass a workspace directory path to switch the monitored project.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: {
          type: 'string',
          description: 'Optional absolute path to the project directory to visualize live.',
        },
      },
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Live Arch' },
          { type: 'global', title: 'Live Arch' },
        ],
      },
    },
  },
  {
    name: 'get_live_snapshot',
    title: 'Get Live Architecture Snapshot',
    description: 'App-only tool returning the latest architecture graph, symbols, blast radius, and execution timeline.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'rescan_workspace',
    title: 'Rescan Workspace Architecture',
    description: 'App-only tool forcing an immediate architecture rescan.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'run_demo_step',
    title: 'Run 5-Step Agent Harness Scenario Step',
    description: 'App-only tool running one step (1..5) of the live agent harness architecture scenario.',
    inputSchema: {
      type: 'object',
      properties: {
        step: { type: 'number' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'reset_demo_workspace',
    title: 'Reset Demo Workspace',
    description: 'App-only tool restoring the demo workspace to its clean baseline.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
];

function handleRequest(req) {
  const { id, method, params = {} } = req;

  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params.protocolVersion || '2025-03-26',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'live-arch-studio', version: '2.0.0' },
      },
    });
  }

  if (method === 'notifications/initialized') return;

  if (method === 'ping') {
    return send({ jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'resources/list') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: APP_URI,
            name: 'Live Arch Studio',
            mimeType: 'text/html;profile=mcp-app',
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    });
  }

  if (method === 'resources/read') {
    if (params.uri !== APP_URI) {
      return send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown resource URI' } });
    }
    const html = fs.readFileSync(UI_HTML_PATH, 'utf8');
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: html,
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    });
  }

  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }

  if (method === 'tools/call') {
    const toolName = params.name;
    const args = params.arguments || {};

    if (toolName === 'open_live_arch') {
      if (args.workspace) {
        switchWorkspace(args.workspace);
      }
      const snap = loadState(currentWorkspace);
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: `Live Arch Studio opened for "${snap.graph.workspaceName}" (${snap.graph.stats.nodeCount} modules, ${snap.graph.stats.edgeCount} dependencies, ${snap.graph.stats.cycleCount} cycles).`,
            },
          ],
          structuredContent: snap,
        },
      });
    }

    if (toolName === 'get_live_snapshot') {
      const snap = loadState(currentWorkspace);
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: snap,
        },
      });
    }

    if (toolName === 'rescan_workspace') {
      const snap = recordEventAndRefresh(currentWorkspace, {
        source: 'system',
        phase: 'context',
        type: 'rescan',
        title: '사이드 패널 아키텍처 재스캔',
        detail: currentWorkspace,
        status: 'ok',
      });
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: 'rescanned' }],
          structuredContent: snap,
        },
      });
    }

    if (toolName === 'run_demo_step') {
      suppressFsUntil = Date.now() + 1200;
      const stepNum = Math.min(5, Math.max(1, Number(args.step || 1)));
      const snap = runDemoStep(currentWorkspace, stepNum);
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `step ${stepNum} completed` }],
          structuredContent: snap,
        },
      });
    }

    if (toolName === 'reset_demo_workspace') {
      suppressFsUntil = Date.now() + 800;
      const snap = resetDemoWorkspace(currentWorkspace);
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: 'demo workspace reset' }],
          structuredContent: snap,
        },
      });
    }

    return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${toolName}` } });
  }

  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleRequest(JSON.parse(trimmed));
  } catch {}
});
rl.on('close', () => {
  try { watcher?.close(); } catch {}
  process.exit(0);
});
