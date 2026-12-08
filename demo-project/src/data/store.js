import config from './config.json' with { type: 'json' };

export function loadRecords() {
  return [{ id: 1, env: config.env, status: 'ready' }];
}
