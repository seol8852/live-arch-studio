import { validatePayload } from './validator.js';
import { loadRecords } from '../data/store.js';

export function runPipeline(input) {
  const valid = validatePayload(input);
  const records = loadRecords();
  return { valid, count: records.length };
}
