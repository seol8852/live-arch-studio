import { handleRequest } from './server.js';

export async function fetchWorkflowState() {
  return handleRequest({ route: '/state' });
}
