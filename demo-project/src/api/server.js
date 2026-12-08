import { runPipeline } from '../core/engine.js';
import config from '../data/config.json' with { type: 'json' };

export function handleRequest(req) {
  return {
    env: config.env,
    route: req.route,
    result: runPipeline(req),
  };
}
