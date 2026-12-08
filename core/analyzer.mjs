import fs from 'node:fs';
import path from 'node:path';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.live-arch',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.vscode',
]);

const CODE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.jsx',
  '.ts', '.tsx',
  '.py',
  '.json', '.md', '.html', '.css', '.sql', '.yaml', '.yml',
]);

export const LAYER_ORDER = [
  'ui',
  'api',
  'core',
  'data',
  'agent',
  'other',
];

export const LAYER_META = {
  ui: { id: 'ui', label: 'UI / Frontend', short: 'UI', color: '#38bdf8' },
  api: { id: 'api', label: 'API / Server', short: 'API', color: '#a78bfa' },
  core: { id: 'core', label: 'Core / Domain', short: 'CORE', color: '#34d399' },
  data: { id: 'data', label: 'Data / Config', short: 'DATA', color: '#fbbf24' },
  agent: { id: 'agent', label: 'Agent / Harness', short: 'AGENT', color: '#f472b6' },
  other: { id: 'other', label: 'Shared / Docs', short: 'DOCS', color: '#94a3b8' },
};

function normalizeRelPath(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function classifyLayer(relPath) {
  const lower = relPath.toLowerCase();
  if (
    lower.startsWith('.agents/') ||
    lower.startsWith('.agent/') ||
    lower.includes('/hooks') ||
    lower.endsWith('agents.md') ||
    lower.endsWith('gemini.md') ||
    lower.endsWith('claude.md') ||
    lower.endsWith('skill.md') ||
    lower.endsWith('hooks.json') ||
    lower.endsWith('mcp_config.json') ||
    lower.endsWith('plugin.json')
  ) {
    return 'agent';
  }
  if (
    lower.includes('/ui/') ||
    lower.includes('/web/') ||
    lower.includes('/components/') ||
    lower.includes('/pages/') ||
    lower.includes('/views/') ||
    lower.endsWith('.html') ||
    lower.endsWith('.css') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.tsx')
  ) {
    return 'ui';
  }
  if (
    lower.includes('/api/') ||
    lower.includes('/server/') ||
    lower.includes('/routes/') ||
    lower.includes('/controllers/') ||
    lower.includes('server.') ||
    lower.includes('client.')
  ) {
    return 'api';
  }
  if (
    lower.includes('/core/') ||
    lower.includes('/services/') ||
    lower.includes('/domain/') ||
    lower.includes('/engine/') ||
    lower.includes('/lib/') ||
    lower.includes('/utils/')
  ) {
    return 'core';
  }
  if (
    lower.includes('/data/') ||
    lower.includes('/db/') ||
    lower.includes('/models/') ||
    lower.includes('/store/') ||
    lower.includes('/config/') ||
    lower.endsWith('.sql') ||
    lower.endsWith('.json') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  ) {
    return 'data';
  }
  return 'other';
}

function extractImports(content, ext) {
  const imports = new Set();
  if (['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx'].includes(ext)) {
    const esmRegex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    const reqRegex = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    const dynRegex = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const regex of [esmRegex, reqRegex, dynRegex]) {
      let match;
      while ((match = regex.exec(content)) !== null) {
        if (match[1].startsWith('.')) {
          imports.add(match[1]);
        }
      }
    }
  } else if (ext === '.py') {
    const fromRegex = /^\s*from\s+(\.[.\w]*)\s+import\s+/gm;
    let match;
    while ((match = fromRegex.exec(content)) !== null) {
      imports.add(match[1]);
    }
  } else if (ext === '.html') {
    const srcRegex = /(?:src|href)=['"](\.\/[^'"]+|\.\.\/[^'"]+)['"]/g;
    let match;
    while ((match = srcRegex.exec(content)) !== null) {
      imports.add(match[1]);
    }
  }
  return [...imports];
}

function extractSymbols(content, ext) {
  const symbols = [];
  const seen = new Set();
  const pushSym = (kind, name) => {
    if (!name || seen.has(name) || symbols.length >= 8) return;
    seen.add(name);
    symbols.push({ kind, name });
  };

  if (['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx'].includes(ext)) {
    let m;
    const fnRe = /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g;
    while ((m = fnRe.exec(content)) !== null) pushSym('fn', m[1]);

    const clsRe = /export\s+(?:default\s+)?class\s+([A-Za-z0-9_$]+)/g;
    while ((m = clsRe.exec(content)) !== null) pushSym('class', m[1]);

    const constRe = /export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/g;
    while ((m = constRe.exec(content)) !== null) pushSym('const', m[1]);

    const typeRe = /export\s+(?:interface|type)\s+([A-Za-z0-9_$]+)/g;
    while ((m = typeRe.exec(content)) !== null) pushSym('type', m[1]);

    if (symbols.length === 0) {
      const localFnRe = /(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g;
      while ((m = localFnRe.exec(content)) !== null) pushSym('fn', m[1]);
    }
  } else if (ext === '.py') {
    let m;
    const clsRe = /^class\s+([A-Za-z0-9_]+)/gm;
    while ((m = clsRe.exec(content)) !== null) pushSym('class', m[1]);
    const defRe = /^(?:async\s+)?def\s+([A-Za-z0-9_]+)/gm;
    while ((m = defRe.exec(content)) !== null) {
      if (!m[1].startsWith('_')) pushSym('fn', m[1]);
    }
  } else if (ext === '.json') {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const k of Object.keys(parsed).slice(0, 6)) {
          pushSym('key', k);
        }
      }
    } catch {
      // ignore invalid JSON during live edits
    }
  } else if (ext === '.md') {
    let m;
    const hRe = /^#{1,2}\s+(.+)$/gm;
    while ((m = hRe.exec(content)) !== null) {
      pushSym('doc', m[1].trim().slice(0, 26));
    }
  }
  return symbols;
}

function resolveImportTarget(fromRelPath, specifier, allRelPathsSet) {
  const fromDir = path.posix.dirname(fromRelPath);
  let base;
  if (specifier.startsWith('.')) {
    if (!specifier.includes('/') && specifier.startsWith('.')) {
      const dotsMatch = specifier.match(/^(\.+)(.*)$/);
      if (dotsMatch) {
        const upCount = dotsMatch[1].length - 1;
        const modPath = dotsMatch[2].replace(/\./g, '/');
        const upPrefix = upCount > 0 ? '../'.repeat(upCount) : './';
        base = path.posix.normalize(path.posix.join(fromDir, upPrefix + modPath));
      }
    } else {
      base = path.posix.normalize(path.posix.join(fromDir, specifier));
    }
  }
  if (!base) return null;

  const candidates = [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.cjs`,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.jsx`,
    `${base}.py`,
    `${base}.json`,
    `${base}/index.js`,
    `${base}/index.mjs`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/__init__.py`,
  ];

  for (const cand of candidates) {
    if (allRelPathsSet.has(cand)) return cand;
  }
  return null;
}

function walkFiles(rootDir, currentDir = rootDir, results = []) {
  let entries;
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(rootDir, fullPath, results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!CODE_EXTENSIONS.has(ext)) continue;
      results.push(fullPath);
    }
  }
  return results;
}

function detectCycles(nodes, edges) {
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (adj.has(e.source)) adj.get(e.source).push(e.target);
  }

  const visited = new Set();
  const inStack = new Set();
  const stack = [];
  const cycleEdgeIds = new Set();
  const cycles = [];

  function dfs(u) {
    visited.add(u);
    inStack.add(u);
    stack.push(u);

    for (const v of adj.get(u) || []) {
      if (!visited.has(v)) {
        dfs(v);
      } else if (inStack.has(v)) {
        const idx = stack.indexOf(v);
        if (idx !== -1) {
          const cyclePath = [...stack.slice(idx), v];
          cycles.push(cyclePath);
          for (let i = 0; i < cyclePath.length - 1; i++) {
            cycleEdgeIds.add(`${cyclePath[i]}->${cyclePath[i + 1]}`);
          }
        }
      }
    }

    stack.pop();
    inStack.delete(u);
  }

  for (const n of nodes) {
    if (!visited.has(n.id)) dfs(n.id);
  }

  return { cycles, cycleEdgeIds };
}

function computeTransitiveImpact(nodes, edges) {
  const revAdj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (revAdj.has(e.target)) revAdj.get(e.target).push(e.source);
  }

  const impactMap = new Map();
  for (const n of nodes) {
    const seen = new Set();
    const queue = [...(revAdj.get(n.id) || [])];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === n.id || seen.has(cur)) continue;
      seen.add(cur);
      for (const next of revAdj.get(cur) || []) {
        if (!seen.has(next)) queue.push(next);
      }
    }
    impactMap.set(n.id, [...seen]);
  }
  return impactMap;
}

export function analyzeWorkspace(rootDir, previousGraph = null, touchCounts = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const fullPaths = walkFiles(resolvedRoot);
  const relPaths = fullPaths.map((fp) => normalizeRelPath(resolvedRoot, fp)).sort();
  const relSet = new Set(relPaths);

  const prevNodeMap = new Map();
  if (previousGraph?.nodes) {
    for (const n of previousGraph.nodes) {
      prevNodeMap.set(n.id, n);
    }
  }

  const nodes = [];
  const edges = [];
  const edgeSet = new Set();

  for (let i = 0; i < fullPaths.length; i++) {
    const fullPath = fullPaths[i];
    const relPath = relPaths[i];
    const ext = path.extname(relPath).toLowerCase();

    let stat;
    let content = '';
    try {
      stat = fs.statSync(fullPath);
      if (stat.size <= 256 * 1024) {
        content = fs.readFileSync(fullPath, 'utf8');
      }
    } catch {
      continue;
    }

    const lines = content ? content.split(/\r?\n/).length : 0;
    const layer = classifyLayer(relPath);
    const prev = prevNodeMap.get(relPath);

    let status = 'stable';
    if (previousGraph && !prev) {
      status = 'added';
    } else if (prev && prev.mtimeMs !== stat.mtimeMs) {
      status = 'modified';
    } else if (prev && prev.status && prev.status !== 'stable') {
      status = prev.status;
    }

    const rawImports = extractImports(content, ext);
    const symbols = extractSymbols(content, ext);
    const resolvedDeps = [];

    for (const spec of rawImports) {
      const target = resolveImportTarget(relPath, spec, relSet);
      if (target && target !== relPath) {
        if (!resolvedDeps.includes(target)) resolvedDeps.push(target);
        const edgeId = `${relPath}->${target}`;
        if (!edgeSet.has(edgeId)) {
          edgeSet.add(edgeId);
          edges.push({
            id: edgeId,
            source: relPath,
            target,
            kind: 'import',
            isCycle: false,
          });
        }
      }
    }

    nodes.push({
      id: relPath,
      label: path.posix.basename(relPath),
      dir: path.posix.dirname(relPath) === '.' ? '/' : path.posix.dirname(relPath),
      ext: ext.replace('.', '').toUpperCase() || 'FILE',
      layer,
      lines,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      status,
      symbols,
      imports: resolvedDeps,
      importedBy: [],
      impactedNodes: [],
      touchCount: touchCounts[relPath] || 0,
      heatScore: 0,
    });
  }

  const importedByMap = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (importedByMap.has(e.target)) {
      importedByMap.get(e.target).push(e.source);
    }
  }

  const { cycles, cycleEdgeIds } = detectCycles(nodes, edges);
  for (const e of edges) {
    if (cycleEdgeIds.has(e.id)) e.isCycle = true;
  }
  const impactMap = computeTransitiveImpact(nodes, edges);

  let maxRawHeat = 1;
  for (const n of nodes) {
    n.importedBy = importedByMap.get(n.id) || [];
    n.impactedNodes = impactMap.get(n.id) || [];
    const coupling = n.imports.length + n.importedBy.length * 1.5 + n.impactedNodes.length * 0.6;
    const activity = n.touchCount * 2.2 + (n.status === 'added' ? 3 : n.status === 'modified' ? 2 : 0);
    n._rawHeat = coupling + activity;
    if (n._rawHeat > maxRawHeat) maxRawHeat = n._rawHeat;
  }

  for (const n of nodes) {
    n.heatScore = Number((n._rawHeat / maxRawHeat).toFixed(2));
    delete n._rawHeat;
  }

  const layerIndex = new Map();
  for (const lid of LAYER_ORDER) {
    const lNodes = nodes.filter((n) => n.layer === lid);
    lNodes.forEach((n, idx) => layerIndex.set(n.id, idx));
  }
  for (const lid of LAYER_ORDER) {
    const lNodes = nodes.filter((n) => n.layer === lid);
    lNodes.sort((a, b) => {
      const aNeighbors = [...a.imports, ...a.importedBy];
      const bNeighbors = [...b.imports, ...b.importedBy];
      const aAvg = aNeighbors.length
        ? aNeighbors.reduce((s, id) => s + (layerIndex.get(id) ?? 0), 0) / aNeighbors.length
        : 999;
      const bAvg = bNeighbors.length
        ? bNeighbors.reduce((s, id) => s + (layerIndex.get(id) ?? 0), 0) / bNeighbors.length
        : 999;
      if (Math.abs(aAvg - bAvg) > 0.25) return aAvg - bAvg;
      return a.id.localeCompare(b.id);
    });
    lNodes.forEach((n, idx) => {
      n.order = idx;
      layerIndex.set(n.id, idx);
    });
  }
  nodes.sort((a, b) => {
    const la = LAYER_ORDER.indexOf(a.layer);
    const lb = LAYER_ORDER.indexOf(b.layer);
    if (la !== lb) return la - lb;
    return (a.order ?? 0) - (b.order ?? 0);
  });

  const layers = LAYER_ORDER
    .map((id) => ({
      ...LAYER_META[id],
      count: nodes.filter((n) => n.layer === id).length,
      lines: nodes.filter((n) => n.layer === id).reduce((s, n) => s + n.lines, 0),
    }))
    .filter((l) => l.count > 0);

  const hotspots = [...nodes]
    .sort((a, b) => b.heatScore - a.heatScore)
    .slice(0, 4)
    .map((n) => ({
      id: n.id,
      label: n.label,
      layer: n.layer,
      heatScore: n.heatScore,
      impactCount: n.impactedNodes.length,
      touchCount: n.touchCount,
    }));

  const orphans = nodes
    .filter((n) => n.layer !== 'agent' && n.layer !== 'other' && n.imports.length === 0 && n.importedBy.length === 0)
    .map((n) => n.id);

  const removedNodes = [];
  if (previousGraph?.nodes) {
    for (const oldNode of previousGraph.nodes) {
      if (!relSet.has(oldNode.id)) removedNodes.push(oldNode.id);
    }
  }

  return {
    workspaceName: path.basename(resolvedRoot),
    workspacePath: resolvedRoot,
    scannedAt: new Date().toISOString(),
    layers,
    nodes,
    edges,
    insights: {
      cycles,
      hotspots,
      orphans,
      removedNodes,
    },
    stats: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      cycleCount: cycles.length,
      totalLines: nodes.reduce((sum, n) => sum + n.lines, 0),
    },
  };
}
