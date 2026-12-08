import { fetchWorkflowState } from '../api/client.js';
import { applyTheme } from './theme.js';

export async function mountApp() {
  applyTheme('dark');
  const state = await fetchWorkflowState();
  return { mounted: true, state };
}
