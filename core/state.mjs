import fs from 'node:fs';
import path from 'node:path';
import { analyzeWorkspace } from './analyzer.mjs';

const MAX_EVENTS = 100;
const MAX_TRAIL = 5;

export function getStateDir(workspaceDir) {
  return path.join(path.resolve(workspaceDir), '.live-arch');
}

export function getStateFile(workspaceDir) {
  return path.join(getStateDir(workspaceDir), 'state.json');
}

export function inferAgentPhase(event) {
  if (event.phase) return event.phase;
  if (event.status === 'error') return 'recover';
  const t = String(event.type || '').toLowerCase();
  const target = String(event.targetNode || '').toLowerCase();

  if (
    t.includes('read') ||
    t.includes('scan') ||
    t.includes('rescan') ||
    t.includes('search') ||
    target.endsWith('agents.md') ||
    target.endsWith('gemini.md')
  ) {
    return 'context';
  }
  if (t.includes('plan') || t.includes('skill') || t.includes('subagent') || target.endsWith('skill.md')) {
    return 'plan';
  }
  if (t.includes('command') || t.includes('test') || t.includes('verify') || t.includes('lint')) {
    return 'verify';
  }
  if (
    t.includes('write') ||
    t.includes('edit') ||
    t.includes('change') ||
    t.includes('rename') ||
    t.includes('add') ||
    t.includes('delete') ||
    t.includes('cleanup')
  ) {
    return 'execute';
  }
  return 'execute';
}

function computeTouchCounts(events) {
  const counts = {};
  for (const e of events || []) {
    if (e.targetNode) {
      counts[e.targetNode] = (counts[e.targetNode] || 0) + 1;
    }
  }
  return counts;
}

function computeRecentTrail(events) {
  const trail = [];
  for (const e of events || []) {
    if (e.targetNode && trail[trail.length - 1] !== e.targetNode) {
      trail.push(e.targetNode);
      if (trail.length >= MAX_TRAIL) break;
    }
  }
  return trail.reverse();
}

export function createInitialState(workspaceDir) {
  const graph = analyzeWorkspace(workspaceDir, null, {});
  const now = new Date().toISOString();
  const initialState = {
    version: 2,
    updatedAt: now,
    activePhase: 'context',
    activeNode: null,
    errorNode: null,
    recentTrail: [],
    graph,
    events: [
      {
        id: `evt-${Date.now()}`,
        timestamp: now,
        source: 'system',
        phase: 'context',
        type: 'scan',
        title: '워크스페이스 아키텍처 스캔 완료',
        detail: `모듈 ${graph.stats.nodeCount}개 · 의존성 ${graph.stats.edgeCount}개 · ${graph.stats.totalLines}줄`,
        targetNode: null,
        status: 'ok',
      },
    ],
  };
  saveState(workspaceDir, initialState);
  return initialState;
}

export function loadState(workspaceDir) {
  const stateFile = getStateFile(workspaceDir);
  if (fs.existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed && parsed.version >= 2 && parsed.graph) {
        return parsed;
      }
    } catch {
      // Fall through to rebuild v2 state
    }
  }
  return createInitialState(workspaceDir);
}

export function saveState(workspaceDir, state) {
  try {
    const stateDir = getStateDir(workspaceDir);
    fs.mkdirSync(stateDir, { recursive: true });
    const stateFile = getStateFile(workspaceDir);
    const tmpFile = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpFile, stateFile);
  } catch {
    // Ignore write errors on read-only workspaces
  }
}

export function recordEventAndRefresh(workspaceDir, event, resetBaseline = false) {
  const prevState = resetBaseline ? createInitialState(workspaceDir) : loadState(workspaceDir);
  const phase = inferAgentPhase(event);

  const normalizedEvent = {
    id: event.id || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: event.timestamp || new Date().toISOString(),
    source: event.source || 'fs',
    phase,
    type: event.type || 'change',
    title: event.title || '파일 변경 감지',
    detail: event.detail || '',
    targetNode: event.targetNode || null,
    status: event.status || 'ok',
  };

  const nextEvents = [normalizedEvent, ...(prevState.events || [])].slice(0, MAX_EVENTS);
  const touchCounts = computeTouchCounts(nextEvents);
  const nextGraph = analyzeWorkspace(
    workspaceDir,
    resetBaseline ? null : prevState.graph,
    touchCounts,
  );

  const errorNode =
    normalizedEvent.status === 'error'
      ? normalizedEvent.targetNode
      : (normalizedEvent.targetNode === prevState.errorNode && normalizedEvent.status === 'ok'
          ? null
          : prevState.errorNode);

  for (const n of nextGraph.nodes) {
    if (errorNode && n.id === errorNode) {
      n.status = 'error';
    } else if (normalizedEvent.type === 'read_file' && n.id === normalizedEvent.targetNode && n.status === 'stable') {
      n.status = 'reading';
    }
  }

  const nextState = {
    version: 2,
    updatedAt: normalizedEvent.timestamp,
    activePhase: phase,
    activeNode: normalizedEvent.targetNode || prevState.activeNode,
    errorNode,
    recentTrail: computeRecentTrail(nextEvents),
    graph: nextGraph,
    events: nextEvents,
  };

  saveState(workspaceDir, nextState);
  return nextState;
}
