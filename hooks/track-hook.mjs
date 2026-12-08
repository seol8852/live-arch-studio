import path from 'node:path';
import http from 'node:http';
import { recordEventAndRefresh } from '../core/state.mjs';

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
    setTimeout(() => resolve(data), 400);
  });
}

function extractTargetRel(workspaceDir, toolCall) {
  const args = toolCall?.args || {};
  const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || '';
  if (!rawPath || typeof rawPath !== 'string') return null;
  const abs = path.isAbsolute(rawPath) ? rawPath : path.resolve(workspaceDir, rawPath);
  const rel = path.relative(workspaceDir, abs).split(path.sep).join('/');
  return rel.startsWith('..') ? null : rel;
}

function notifyServer(event) {
  return new Promise((resolve) => {
    const port = Number(process.env.LIVE_ARCH_PORT || 4321);
    const body = JSON.stringify(event);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/event',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: 300,
      },
      (res) => {
        res.resume();
        resolve();
      },
    );
    req.on('error', () => resolve());
    req.on('timeout', () => { req.destroy(); resolve(); });
    req.write(body);
    req.end();
  });
}

async function main() {
  const raw = await readStdin();
  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }

  const hookEventName = payload.hookEventName || 'PostToolUse';
  const workspaceDir = (payload.workspacePaths && payload.workspacePaths[0]) || payload.cwd || process.cwd();
  const toolCall = payload.toolCall || {};
  const toolName = toolCall.name || hookEventName;
  const targetNode = extractTargetRel(workspaceDir, toolCall);

  const event = {
    source: 'agent',
    type: toolName,
    title: payload.error
      ? `에러 발생 (${toolName})`
      : targetNode
        ? `${toolName} → ${path.posix.basename(targetNode)}`
        : `에이전트 작업: ${toolName}`,
    detail: payload.error || targetNode || toolCall?.args?.CommandLine || hookEventName,
    targetNode,
    status: payload.error ? 'error' : 'ok',
  };

  try {
    recordEventAndRefresh(workspaceDir, event);
    await notifyServer(event);
  } catch {
    // Never block the agent on visualizer errors
  }

  if (hookEventName === 'PreToolUse') {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
  } else {
    process.stdout.write(JSON.stringify({}));
  }
}

main();
