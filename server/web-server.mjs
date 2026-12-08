import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadState, recordEventAndRefresh } from '../core/state.mjs';
import { runDemoStep, resetDemoWorkspace } from '../core/simulator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_HTML_PATH = path.resolve(__dirname, '../ui/index.html');

function parseArgs(argv) {
  const args = {
    port: Number(process.env.LIVE_ARCH_PORT || 4321),
    workspace: process.env.LIVE_ARCH_WORKSPACE || path.resolve(__dirname, '../demo-project'),
  };
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--port' || argv[i] === '-p') && argv[i + 1]) {
      args.port = Number(argv[++i]);
    } else if ((argv[i] === '--workspace' || argv[i] === '-w') && argv[i + 1]) {
      args.workspace = path.resolve(argv[++i]);
    }
  }
  return args;
}

const { port, workspace } = parseArgs(process.argv.slice(2));
fs.mkdirSync(workspace, { recursive: true });

let latestState = loadState(workspace);
const sseClients = new Set();
let suppressFsUntil = 0;

function broadcast(state) {
  latestState = state;
  const payload = `data: ${JSON.stringify(state)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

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

let debounceTimer = null;
let pendingFile = null;
let watcher = null;
try {
  watcher = fs.watch(workspace, { recursive: true }, (eventType, filename) => {
    if (Date.now() < suppressFsUntil) return;
    if (!filename || shouldIgnoreRel(filename)) return;
    pendingFile = filename.split(path.sep).join('/');
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (Date.now() < suppressFsUntil) return;
      const target = pendingFile;
      const full = path.join(workspace, target);
      const exists = fs.existsSync(full);
      const next = recordEventAndRefresh(workspace, {
        source: 'fs',
        type: exists ? eventType : 'delete',
        title: exists ? `파일 변경 감지: ${path.posix.basename(target)}` : `파일 삭제 감지: ${path.posix.basename(target)}`,
        detail: target,
        targetNode: exists ? target : null,
        status: 'ok',
      });
      broadcast(next);
    }, 180);
  });
} catch (err) {
  console.error('[live-arch] fs.watch warning:', err.message);
}

let simRunning = false;
async function runFullScenario() {
  if (simRunning) return;
  simRunning = true;
  suppressFsUntil = Date.now() + 6500;
  try {
    for (let step = 1; step <= 5; step++) {
      const next = runDemoStep(workspace, step);
      broadcast(next);
      if (step < 5) {
        await new Promise((r) => setTimeout(r, 950));
      }
    }
  } finally {
    suppressFsUntil = Date.now() + 300;
    simRunning = false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${port}`);

  if (req.method === 'GET' && url.pathname === '/') {
    const rawHtml = fs.readFileSync(UI_HTML_PATH, 'utf8');
    const webHtml = rawHtml.replace('data-mode="mcp"', 'data-mode="web"');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(webHtml);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/snapshot') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(latestState));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(latestState)}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/rescan') {
    const next = recordEventAndRefresh(workspace, {
      source: 'system',
      phase: 'context',
      type: 'rescan',
      title: '수동 아키텍처 재스캔 완료',
      detail: workspace,
      status: 'ok',
    });
    broadcast(next);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(next));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/event') {
    suppressFsUntil = Date.now() + 350;
    const body = await readJsonBody(req);
    const next = recordEventAndRefresh(workspace, body);
    broadcast(next);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/simulate') {
    runFullScenario();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/reset-demo') {
    suppressFsUntil = Date.now() + 600;
    const reset = resetDemoWorkspace(workspace);
    broadcast(reset);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(reset));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[live-arch] Studio running at http://127.0.0.1:${port}`);
  console.log(`[live-arch] Watching workspace: ${workspace}`);
});

process.on('SIGINT', () => {
  watcher?.close();
  server.close(() => process.exit(0));
});
