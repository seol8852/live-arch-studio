import fs from 'node:fs';
import path from 'node:path';
import { createInitialState, recordEventAndRefresh } from './state.mjs';

export function runDemoStep(workspaceDir, stepNumber) {
  const cacheRel = 'src/core/cache.js';
  const cacheAbs = path.join(workspaceDir, cacheRel);
  const engineRel = 'src/core/engine.js';
  const engineAbs = path.join(workspaceDir, engineRel);
  const limiterRel = 'src/api/rateLimiter.js';
  const limiterAbs = path.join(workspaceDir, limiterRel);
  const serverRel = 'src/api/server.js';
  const serverAbs = path.join(workspaceDir, serverRel);

  if (stepNumber === 1) {
    return recordEventAndRefresh(workspaceDir, {
      source: 'agent',
      phase: 'context',
      type: 'read_file',
      title: '컨텍스트 & API 엔트리포인트 분석',
      detail: 'AGENTS.md 규칙 확인 및 src/api/server.js 의존성 스캔',
      targetNode: fs.existsSync(serverAbs) ? serverRel : null,
      status: 'ok',
    });
  }

  if (stepNumber === 2) {
    fs.mkdirSync(path.dirname(cacheAbs), { recursive: true });
    fs.writeFileSync(
      cacheAbs,
      `// In-memory TTL cache layer\nexport const memoryCache = new Map();\n\nexport function getCached(key, compute) {\n  if (!memoryCache.has(key)) {\n    memoryCache.set(key, { value: compute(), ts: Date.now() });\n  }\n  return memoryCache.get(key).value;\n}\n\nexport function invalidateCache(prefix = '') {\n  for (const k of memoryCache.keys()) {\n    if (k.startsWith(prefix)) memoryCache.delete(k);\n  }\n}\n`,
      'utf8',
    );
    if (fs.existsSync(engineAbs)) {
      const cur = fs.readFileSync(engineAbs, 'utf8');
      if (!cur.includes('./cache.js')) {
        fs.writeFileSync(engineAbs, `import { getCached } from './cache.js';\n${cur}`, 'utf8');
      }
    }
    return recordEventAndRefresh(workspaceDir, {
      source: 'agent',
      phase: 'execute',
      type: 'write_file',
      title: '신규 캐시 모듈 생성 및 엔진 연결',
      detail: 'src/core/cache.js 추가 · engine.js → cache.js 의존성 생성',
      targetNode: cacheRel,
      status: 'ok',
    });
  }

  if (stepNumber === 3) {
    fs.mkdirSync(path.dirname(limiterAbs), { recursive: true });
    fs.writeFileSync(
      limiterAbs,
      `// Sliding-window API rate limiter (initial draft)\nexport const requestBuckets = new Map();\n\nexport function checkRateLimit(clientId, limit = 0) {\n  const count = (requestBuckets.get(clientId) || 0) + 1;\n  requestBuckets.set(clientId, count);\n  return count <= limit;\n}\n`,
      'utf8',
    );
    if (fs.existsSync(serverAbs)) {
      const cur = fs.readFileSync(serverAbs, 'utf8');
      if (!cur.includes('./rateLimiter.js')) {
        fs.writeFileSync(serverAbs, `import { checkRateLimit } from './rateLimiter.js';\n${cur}`, 'utf8');
      }
    }
    return recordEventAndRefresh(workspaceDir, {
      source: 'agent',
      phase: 'execute',
      type: 'write_file',
      title: 'API 레이트 리미터 모듈 추가',
      detail: 'src/api/rateLimiter.js 생성 · server.js 라우터에 연결',
      targetNode: limiterRel,
      status: 'ok',
    });
  }

  if (stepNumber === 4) {
    return recordEventAndRefresh(workspaceDir, {
      source: 'agent',
      phase: 'recover',
      type: 'run_command',
      title: '하네스 검증 실패: rateLimiter 기본 임계값 오류',
      detail: 'AssertionError: checkRateLimit("client-1") returned false (limit=0) → Auto-Fix 루프 진입',
      targetNode: limiterRel,
      status: 'error',
    });
  }

  if (fs.existsSync(limiterAbs)) {
    fs.writeFileSync(
      limiterAbs,
      `// Sliding-window API rate limiter (verified & fixed)\nexport const requestBuckets = new Map();\n\nexport function checkRateLimit(clientId, limit = 60) {\n  const count = (requestBuckets.get(clientId) || 0) + 1;\n  requestBuckets.set(clientId, count);\n  return count <= limit;\n}\n\nexport function resetRateLimits() {\n  requestBuckets.clear();\n}\n`,
      'utf8',
    );
  }
  return recordEventAndRefresh(workspaceDir, {
    source: 'agent',
    phase: 'verify',
    type: 'run_command',
    title: '자동 복구 완료 & 하네스 테스트 통과',
    detail: 'rateLimiter.js 임계값(limit=60) 패치 후 12/12 테스트 통과',
    targetNode: limiterRel,
    status: 'ok',
  });
}

export function resetDemoWorkspace(workspaceDir) {
  const cacheAbs = path.join(workspaceDir, 'src/core/cache.js');
  const limiterAbs = path.join(workspaceDir, 'src/api/rateLimiter.js');
  const engineAbs = path.join(workspaceDir, 'src/core/engine.js');
  const serverAbs = path.join(workspaceDir, 'src/api/server.js');

  if (fs.existsSync(engineAbs)) {
    const cur = fs.readFileSync(engineAbs, 'utf8');
    fs.writeFileSync(engineAbs, cur.replace(`import { getCached } from './cache.js';\n`, ''), 'utf8');
  }
  if (fs.existsSync(serverAbs)) {
    const cur = fs.readFileSync(serverAbs, 'utf8');
    fs.writeFileSync(serverAbs, cur.replace(`import { checkRateLimit } from './rateLimiter.js';\n`, ''), 'utf8');
  }
  if (fs.existsSync(cacheAbs)) fs.unlinkSync(cacheAbs);
  if (fs.existsSync(limiterAbs)) fs.unlinkSync(limiterAbs);

  return createInitialState(workspaceDir);
}
