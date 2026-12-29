import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { authHook } from './auth.js';
import { registerApi } from './api.js';
import { scheduler } from './automations.js';
import { startChatNotifications } from './chat.js';
import { config, paths } from './config.js';
import { openDb, pruneOldRows } from './db.js';
import { registerBridge } from './engine/bridge.js';
import { compare } from './compare/service.js';
import { configureGit } from './git.js';
import { seedAssets } from './library.js';
import { dependabot } from './dependabot/service.js';
import { deployments } from './deploy/service.js';
import { e2eRunner } from './e2e/runner.js';
import { recorder } from './e2e/recorder.js';
import { flows } from './flows/service.js';
import { registerGateway } from './mcp/gateway.js';
import { importNugetConfig } from './nuget.js';
import { monitoring } from './monitoring/service.js';
import { rabbitmq } from './rabbitmq/service.js';
import { reviews } from './reviews/service.js';
import { upstream } from './mcp/upstream.js';
import { updates } from './update/service.js';
import { lockedApp } from './locked.js';
import { autoImport } from './routes/mcp.js';
import { runs } from './runs/manager.js';
import { installLiveTool } from './runs/live.js';
import { appPolicy, securityHeadersHook } from './securityHeaders.js';
import { hasEncryptedValues, settings } from './settings.js';
import { configureAwsEnv, configureKerberosEnv, refreshKerberosTicket, windowsIdentity } from './signin/signin.js';
import { errorMessage } from './util.js';
import { initVault, VaultKeyError } from './vault.js';
import { notifySupervisor, onDrain } from './worker.js';
import { writePortalSecrets } from './portals.js';

async function main(): Promise<void> {
  for (const dir of [paths.data, paths.repos, paths.worktrees, paths.workspace]) {
    mkdirSync(dir, { recursive: true });
  }
  openDb(paths.db);
  try {
    initVault(paths.masterKey, config.masterKey, hasEncryptedValues);
  } catch (e) {
    if (!(e instanceof VaultKeyError)) {
      throw e;
    }
    await lockedApp(e).listen({ port: config.port, host: config.host });
    console.error(`Orrery is locked: ${e.message} Open ${config.publicUrl} for what to do.`);
    // Nothing runs here, so a newer dev process can take over at once.
    onDrain(() => process.exit(0));
    notifySupervisor({ type: 'ready' });
    return;
  }
  configureKerberosEnv();
  configureAwsEnv();
  if (config.seedAssets) {
    seedAssets();
  }
  importNugetConfig();
  const gitIdentity = settings.get('git', { userName: '', userEmail: '' });
  await configureGit({ name: gitIdentity.userName, email: gitIdentity.userEmail });

  const app = Fastify({ bodyLimit: 5 * 1024 * 1024, logger: false });
  // Accept empty JSON bodies (DELETE/POST without payload from scripts).
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (!body) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(body as string));
    } catch (e) {
      (e as Error & { statusCode?: number }).statusCode = 400;
      done(e as Error, undefined);
    }
  });
  app.addHook('onRequest', securityHeadersHook);
  app.addHook('preHandler', authHook);
  registerApi(app);
  registerGateway(app);
  registerBridge(app);

  if (existsSync(paths.web)) {
    const policy = appPolicy(readFileSync(path.join(paths.web, 'index.html'), 'utf8'));
    await app.register(fastifyStatic, {
      root: paths.web,
      wildcard: false,
      setHeaders: (reply) => void reply.header('Content-Security-Policy', policy),
    });
    app.setNotFoundHandler((req, reply) => {
      const url = req.url.split('?')[0];
      if (req.method === 'GET' && !url.startsWith('/api/') && !url.startsWith('/mcp/') && !url.startsWith('/bridge/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  } else {
    console.warn(`Web UI not built (${paths.web} missing); API only.`);
  }

  writePortalSecrets();
  upstream.init();
  runs.init();
  installLiveTool();
  scheduler.init();
  startChatNotifications();
  monitoring.init();
  deployments.init();
  flows.init();
  compare.init();
  e2eRunner.init();
  dependabot.init();
  reviews.init();
  updates.init();
  await autoImport();

  if (windowsIdentity()?.password) {
    void refreshKerberosTicket();
  }
  // Kerberos tickets last ~10h; renew from the stored domain password.
  setInterval(() => {
    if (windowsIdentity()?.password) {
      void refreshKerberosTicket();
    }
  }, 8 * 3600_000).unref();
  setInterval(() => pruneOldRows(), 24 * 3600_000).unref();

  await app.listen({ port: config.port, host: config.host });
  console.log(`Orrery ${config.version} listening on ${config.publicUrl} (data: ${paths.data})`);

  // A newer dev process took over: stop background jobs here and only finish the runs this process drives.
  onDrain(() => {
    console.log('Draining: a newer process serves the app; finishing the active runs here.');
    scheduler.shutdown();
    monitoring.shutdown();
    deployments.shutdown();
    flows.shutdown();
    dependabot.shutdown();
    reviews.shutdown();
    updates.shutdown();
    void rabbitmq.shutdown();
    runs.reportActive(true);
  });
  notifySupervisor({ type: 'ready' });

  const shutdown = async (): Promise<void> => {
    console.log('Shutting down...');
    scheduler.shutdown();
    monitoring.shutdown();
    deployments.shutdown();
    flows.shutdown();
    compare.shutdown();
    e2eRunner.shutdown();
    await recorder.shutdown();
    dependabot.shutdown();
    reviews.shutdown();
    updates.shutdown();
    await rabbitmq.shutdown();
    await runs.shutdown();
    await upstream.shutdown();
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((e) => {
  console.error(`Fatal: ${errorMessage(e)}`);
  process.exit(1);
});
