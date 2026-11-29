// Modified for Cadence.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const localTools = '.tmp/cadence-tools';
const bin = join(root, localTools, 'node_modules', '.bin');
const shim = (name: string) => join(bin, process.platform === 'win32' ? name + '.cmd' : name);
const pi = shim('pi');
function run(command: string, args: string[]) {
  // Windows package commands are .cmd shims. These arguments are fixed literals.
  const child = process.platform === 'win32'
    ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', [command, ...args].join(' ')], { stdio: 'inherit' })
    : spawnSync(command, args, { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
if (!existsSync(pi) || !existsSync(shim('pnpm'))) {
  run('npm', ['install', '--prefix', localTools, '--no-audit', '--no-fund', '--save-exact', '@earendil-works/pi-coding-agent@1.6.1', 'pnpm@10.33.2']);
}
const namespace = process.env.CADENCE_DEV_NAMESPACE?.trim() || 'cadence';
if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(namespace)) {
  throw new Error('CADENCE_DEV_NAMESPACE must be a short lowercase name.');
}
const data = join(root, '.tmp', namespace === 'cadence' ? 'cadence-data' : 'cadence-data-' + namespace);
const agentDir = join(data, 'runtime-homes', 'pi');
mkdirSync(agentDir, { recursive: true });
process.env.OD_DATA_DIR = data;
process.env.PI_BIN = pi;
process.env.PATH = bin + (process.platform === 'win32' ? ';' : ':') + (process.env.PATH ?? '');
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.OD_UPDATE_ENABLED = '0';
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.PI_TELEMETRY = '0';
process.env.PI_OFFLINE = '1';
process.env.CADENCE_MANAGED_MODE = '1';
process.env.NEXT_PUBLIC_CADENCE_MANAGED = '1';
if (process.argv[2] === 'stop') {
  run('pnpm', ['tools-dev', 'stop', '--namespace', namespace]);
  process.exit(0);
}

const gatewayUrl = process.env.CADENCE_GATEWAY_URL?.trim();
if (gatewayUrl) {
  const url = new URL(gatewayUrl);
  if (!url.pathname.replace(/\/+$/, '').endsWith('/v1') || url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('CADENCE_GATEWAY_URL must be an HTTPS API root ending in /v1, or a loopback HTTP test URL.');
  }
  const maxOutputTokens = Number(process.env.CADENCE_MAX_OUTPUT_TOKENS ?? 4096);
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 32768) {
    throw new Error('CADENCE_MAX_OUTPUT_TOKENS must be an integer between 1 and 32768.');
  }
  const endpoint = url.href.replace(/\/+$/, '');
  writeFileSync(join(agentDir, 'models.json'), JSON.stringify({
    providers: { cadence: {
      baseUrl: endpoint, api: 'openai-completions', apiKey: '$CADENCE_RUN_TOKEN',
      models: [{ id: 'design', name: 'Cadence Design', contextWindow: 64000, maxTokens: maxOutputTokens, input: ['text'] }],
    } },
  }, null, 2));
  writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({
    defaultProvider: 'cadence', defaultModel: 'design', enabledModels: ['cadence/design'],
  }, null, 2));
}
run('pnpm', ['tools-dev', 'start', 'desktop', '--namespace', namespace]);
