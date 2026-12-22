import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { aiProxyPlugin } from './aiProxyPlugin';
import * as channels from './aiChannels';

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

async function startProxyServer() {
  const stack: Middleware[] = [];
  const plugin = aiProxyPlugin();
  const configureServer = plugin.configureServer as (srv: unknown) => void;
  configureServer({
    config: { root: process.cwd() },
    middlewares: { use: (fn: Middleware) => stack.push(fn) },
    httpServer: { once: () => undefined },
  });

  const server = createServer((req, res) => {
    let idx = 0;
    const next = () => {
      const fn = stack[idx++];
      if (fn) fn(req, res, next);
      else if (!res.writableEnded) res.writeHead(404).end();
    };
    next();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('porta inválida');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function validItem(id: string) {
  return {
    requestId: id,
    agentId: 1,
    speciesId: 's1',
    speciesName: 'S1',
    partnerSpeciesName: 'S2',
    systemPrompt: 'Teste',
    model: 'cx/gpt-6-luna',
    temperature: 0.4,
    scenario: 'food-dilemma',
    kind: 'move',
    situation: `Situação ${id}`,
    options: [
      { id: 'cooperate', label: 'Dividir' },
      { id: 'defect', label: 'Tomar' },
    ],
    dedupKey: `k-${id}`,
    generation: 1,
    roundIndex: 0,
    totalRounds: 1,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Proxy de IA (aiProxyPlugin)', () => {
  it('retorna 400 para JSON malformado, body não-objeto e items inválidos', async () => {
    vi.spyOn(channels.agyChannel, 'warm').mockResolvedValue(undefined);
    vi.spyOn(channels, 'pickRouter').mockReturnValue({
      id: 'hostinger',
      name: 'Mock',
      baseUrl: 'http://mock.local',
      apiKey: 'fake',
    });
    vi.spyOn(channels, 'fetchRouterModels').mockResolvedValue(['cx/gpt-6-luna']);
    const ask = vi.spyOn(channels, 'askModel').mockResolvedValue('[{"n":1,"choice":"cooperate","say":"ok"}]');

    const srv = await startProxyServer();
    try {
      const malformed = await fetch(`${srv.baseUrl}/api/ai/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{json quebrado',
      });
      expect(malformed.status).toBe(400);

      const nullBody = await fetch(`${srv.baseUrl}/api/ai/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'null',
      });
      expect(nullBody.status).toBe(400);

      const badItems = await fetch(`${srv.baseUrl}/api/ai/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ requestId: 'r1' }] }),
      });
      expect(badItems.status).toBe(400);

      const nullTest = await fetch(`${srv.baseUrl}/api/ai/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '"texto"',
      });
      expect(nullTest.status).toBe(400);

      const nullNarrate = await fetch(`${srv.baseUrl}/api/ai/narrate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '[]',
      });
      expect(nullNarrate.status).toBe(400);

      const tooBig = await fetch(`${srv.baseUrl}/api/ai/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'x'.repeat(1024 * 1024 + 128) }),
      });
      expect(tooBig.status).toBe(413);

      expect(ask).not.toHaveBeenCalled();
    } finally {
      await srv.close();
    }
  });

  it('propaga cancelamento do cliente via AbortSignal para askModel em /api/ai/decide', async () => {
    vi.spyOn(channels.agyChannel, 'warm').mockResolvedValue(undefined);
    vi.spyOn(channels, 'pickRouter').mockReturnValue({
      id: 'hostinger',
      name: 'Mock',
      baseUrl: 'http://mock.local',
      apiKey: 'fake',
    });
    vi.spyOn(channels, 'fetchRouterModels').mockResolvedValue(['cx/gpt-6-luna']);

    let receivedSignal: AbortSignal | undefined;
    let signalAborted = false;
    let resolveStarted!: () => void;
    const started = new Promise<void>((r) => {
      resolveStarted = r;
    });
    let resolveAborted!: () => void;
    const aborted = new Promise<void>((r) => {
      resolveAborted = r;
    });

    vi.spyOn(channels, 'askModel').mockImplementation((_model, _router, opts) => {
      receivedSignal = opts.signal;
      resolveStarted();
      return new Promise<string>((_resolve, reject) => {
        if (opts.signal?.aborted) {
          signalAborted = true;
          resolveAborted();
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        opts.signal?.addEventListener('abort', () => {
          signalAborted = true;
          resolveAborted();
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const srv = await startProxyServer();
    try {
      const clientAc = new AbortController();
      const reqPromise = fetch(`${srv.baseUrl}/api/ai/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [validItem('cancel-1')] }),
        signal: clientAc.signal,
      }).catch(() => undefined);

      await started;
      expect(receivedSignal).toBeDefined();
      clientAc.abort();

      await Promise.race([
        aborted,
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('signal não foi abortado')), 1000)),
      ]);
      expect(signalAborted).toBe(true);
      await reqPromise;
    } finally {
      await srv.close();
    }
  });
});
