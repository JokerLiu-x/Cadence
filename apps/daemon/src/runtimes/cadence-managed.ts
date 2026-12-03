// Cadence's managed service policy for the desktop daemon.
import type { Express } from 'express';
import { randomBytes } from 'node:crypto';
import { sendApiError } from '../http/api-errors.js';

export const CADENCE_AGENT = 'pi';
export const CADENCE_PROVIDER = 'cadence';
export const CADENCE_MODEL_ID = 'design';
export const CADENCE_MODEL = `${CADENCE_PROVIDER}/${CADENCE_MODEL_ID}`;
export const CADENCE_ONLY_MESSAGE = 'Cadence requires its managed model service.';
export const CADENCE_INACTIVE_MESSAGE = 'Cadence generation is unavailable until the Cadence service is activated.';
export const CADENCE_MEDIA_UNAVAILABLE = 'Standalone image, video and audio generation is unavailable in Cadence. Use supplied assets or create editable design elements.';
const cadencePaymentErrors = {
  CADENCE_TASK_BUDGET: 'This task reached its model budget. Project files are available. Adjust the budget in Cadence Usage before starting a new task.',
  CADENCE_WALLET_BALANCE: 'The available account balance cannot cover the next model request. Check the balance in Cadence Usage.',
} as const;

export function cadencePaymentError(text: string) {
  for (const code of ['CADENCE_TASK_BUDGET', 'CADENCE_WALLET_BALANCE'] as const) {
    if (text.includes(code)) return { code, message: cadencePaymentErrors[code] };
  }
  return null;
}

export function cadenceManaged(): boolean {
  return process.env.CADENCE_MANAGED_MODE === '1';
}

let customerSession: string | undefined;

export function cadenceCustomerEnabled(): boolean {
  return Boolean(cadenceGatewayEndpoint()) && !process.env.CADENCE_GATEWAY_TOKEN?.trim();
}

export function setCadenceCustomerSession(token: string | undefined): void {
  customerSession = token;
}

function cadenceAccountToken() {
  return process.env.CADENCE_GATEWAY_TOKEN?.trim() || customerSession;
}

function cadenceGatewayEndpoint(): string | null {
  const raw = process.env.CADENCE_GATEWAY_URL?.trim();
  if (!raw) return null;
  const url = URL.parse(raw);
  if (!url || url.username || url.password || url.search || url.hash) return null;
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) return null;
  return url.href.replace(/\/+$/, '').endsWith('/v1') ? url.href.replace(/\/+$/, '') : null;
}

export function cadenceServiceEndpoint(): string | null {
  return cadenceAccountToken() ? cadenceGatewayEndpoint() : null;
}

function fetchCadence(path: string, body: Record<string, unknown> | undefined, token: string | undefined, signal?: AbortSignal, timeoutMs = 5_000) {
  const endpoint = cadenceGatewayEndpoint();
  if (!endpoint) throw new Error(CADENCE_INACTIVE_MESSAGE);
  return fetch(endpoint.slice(0, -3) + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
}

export function cadenceCustomerRequest(path: string, body?: Record<string, unknown>): Promise<Response> {
  return fetchCadence('/customer/' + path, body, customerSession, undefined, path === 'email-code' ? 12_000 : 5_000);
}

export function cadenceGatewayRequest(path: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const token = cadenceAccountToken();
  if (!token) throw new Error(CADENCE_INACTIVE_MESSAGE);
  return fetchCadence(path, body, token, signal);
}

export async function createCadenceRunGrant(id: string, projectId?: string | null, kind?: string) {
  const grant = randomBytes(32).toString('base64url');
  const token = cadenceAccountToken();
  if (!token) throw new Error(CADENCE_INACTIVE_MESSAGE);
  const response = await fetchCadence('/tasks', { id, projectId, grant, kind }, token);
  await response.body?.cancel();
  if (response.status === 409) throw new Error('CADENCE_TASK_BUDGET');
  if (response.status === 402) throw new Error('CADENCE_WALLET_BALANCE');
  if (!response.ok) throw new Error('Could not start a task with the Cadence model service.');
  return {
    token: grant,
    close: async (outcome?: 'succeeded' | 'failed' | 'canceled') => {
      const closed = await fetchCadence('/tasks/close', { id, grant, outcome }, token);
      await closed.body?.cancel();
      if (!closed.ok) throw new Error('Could not close the Cadence task.');
    },
  };
}

export function managedAgentPreferences() {
  return {
    agentId: CADENCE_AGENT,
    agentModels: { [CADENCE_AGENT]: { model: CADENCE_MODEL } },
    agentCliEnv: {},
    agentCliEnvIntent: {},
  };
}

export function registerCadenceProviderRestrictions(app: Express): void {
  if (!cadenceManaged()) return;
  app.post(['/api/projects/:id/media/generate', '/api/tools/media/generate'], (_req, res) => {
    sendApiError(res, 403, 'MEDIA_EXECUTION_DISABLED', CADENCE_MEDIA_UNAVAILABLE, { retryable: false });
  });
  app.use([
    '/api/proxy',
    '/api/provider/models',
    '/api/test/connection',
    '/api/agents/:agentId/oauth-launch',
    '/api/agents/:agentId/companion/install',
    '/api/media/providers',
    '/api/research/search',
    '/api/xai',
    '/api/amr',
    '/api/integrations/vela/login',
  ], (_req, res) => {
    sendApiError(res, 403, 'FORBIDDEN', CADENCE_ONLY_MESSAGE);
  });
}
