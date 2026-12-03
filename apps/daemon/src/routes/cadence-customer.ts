import type { Express } from 'express';
import type { RouteDeps } from '../server-context.js';
import { cadenceCustomerEnabled, cadenceCustomerRequest, cadenceManaged, setCadenceCustomerSession } from '../runtimes/cadence-managed.js';

export function registerCadenceCustomerRoutes(app: Express, { http }: RouteDeps<'http'>) {
  if (!cadenceManaged()) return;
  const path = '/api/cadence/customer';
  app.get(path, http.requireLocalDaemonRequest, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!cadenceCustomerEnabled()) return res.json({ enabled: false });
    try {
      const profile = await cadenceCustomerRequest('profile');
      if (profile.status === 401) {
        const value = await profile.json().catch(() => null) as { authMode?: unknown } | null;
        return res.json({ enabled: true, profile: null, authMode: value?.authMode === 'email' ? 'email' : 'password' });
      }
      if (profile.status === 404) return res.json({ enabled: false });
      if (!profile.ok) throw new Error('Customer profile unavailable');
      const value = await profile.json() as { authMode?: unknown };
      return res.json({ enabled: true, profile: value, authMode: value.authMode === 'email' ? 'email' : 'password' });
    } catch {
      return http.sendApiError(res, 502, 'UPSTREAM_UNAVAILABLE', 'Cadence account service is unavailable.');
    }
  });
  app.post(path, http.requireLocalDaemonRequest, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!cadenceCustomerEnabled()) return http.sendApiError(res, 404, 'NOT_FOUND', 'Cadence customer accounts are unavailable.');
    const { action, username, password, code, email, challenge, emailCode } = req.body ?? {};
    let endpoint: string;
    let input: Record<string, unknown>;
    switch (action) {
      case 'login':
      case 'register':
        endpoint = action;
        input = { username, password };
        break;
      case 'send-email-code':
        endpoint = 'email-code';
        input = { email };
        break;
      case 'verify-email':
        endpoint = 'login';
        input = { email, challenge, emailCode };
        break;
      case 'redeem':
        endpoint = action;
        input = { code };
        break;
      case 'logout':
        endpoint = action;
        input = {};
        break;
      default:
        return http.sendApiError(res, 400, 'BAD_REQUEST', 'Invalid account action.');
    }
    try {
      const response = await cadenceCustomerRequest(endpoint, input);
      const value = await response.json() as Record<string, unknown>;
      if (!response.ok) {
        if (action === 'logout' && response.status === 401) {
          setCadenceCustomerSession(undefined);
          return res.json({ signedOut: true });
        }
        const error = value.error as { message?: string } | undefined;
        return res.status(response.status).json({ error: { message: error?.message ?? 'Account request failed.' } });
      }
      if (endpoint === 'login' || endpoint === 'register') {
        const { token, ...profile } = value;
        if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Missing session token');
        setCadenceCustomerSession(token);
        return res.json({ profile });
      }
      if (action === 'logout') setCadenceCustomerSession(undefined);
      return res.status(response.status).json(value);
    } catch {
      return http.sendApiError(res, 502, 'UPSTREAM_UNAVAILABLE', 'Cadence account service is unavailable.');
    }
  });
}
