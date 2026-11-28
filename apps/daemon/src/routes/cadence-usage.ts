import type { Express, Request, Response } from 'express';
import type { CadenceUsageSnapshot } from '@open-design/contracts';
import type { RouteDeps } from '../server-context.js';
import { cadenceGatewayRequest, cadenceManaged, cadenceServiceEndpoint } from '../runtimes/cadence-managed.js';

export interface RegisterCadenceUsageRoutesDeps extends RouteDeps<'http'> {
  projectName: (id: string) => string | undefined;
}

export function registerCadenceUsageRoutes(app: Express, ctx: RegisterCadenceUsageRoutesDeps): void {
  if (!cadenceManaged()) return;
  const { requireLocalDaemonRequest, sendApiError } = ctx.http;

  async function respond(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    if (!cadenceServiceEndpoint()) return res.status(401).json({ status: 'inactive' });
    const budget = req.method === 'POST' ? req.body?.budgetMicros : undefined;
    if (req.method === 'POST' && !Number.isSafeInteger(budget)) {
      return sendApiError(res, 400, 'BAD_REQUEST', 'Invalid task budget.');
    }
    try {
      const response = await cadenceGatewayRequest(
        req.method === 'POST' ? '/usage/budget' : '/usage',
        req.method === 'POST' ? { budgetMicros: budget } : undefined,
      );
      if (response.status === 401) return res.status(401).json({ status: 'inactive' });
      if (response.status === 400) return sendApiError(res, 400, 'BAD_REQUEST', 'Invalid task budget.');
      if (!response.ok) throw new Error('Cadence usage lookup failed.');
      const usage = await response.json() as CadenceUsageSnapshot;
      const names = new Map<string, string | undefined>();
      for (const task of usage.tasks) {
        if (task.projectId) {
          if (!names.has(task.projectId)) names.set(task.projectId, ctx.projectName(task.projectId));
          const name = names.get(task.projectId);
          if (name) task.projectName = name;
        }
      }
      return res.json(usage);
    } catch {
      return sendApiError(res, 502, 'UPSTREAM_UNAVAILABLE', 'Cadence usage is temporarily unavailable.');
    }
  }

  app.get('/api/cadence/usage', requireLocalDaemonRequest, respond);
  app.post('/api/cadence/usage', requireLocalDaemonRequest, respond);
}
