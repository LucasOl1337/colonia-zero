/**
 * Servidor local do app de PC: entrega o build de produção (dist/) e as rotas que o jogo usa
 * (/api/ai/* para as IAs reais e /api/video/* para salvar vídeos e capas).
 *
 * Roda dentro do próprio processo do app (Electron), então fecha junto com a janela:
 * nada de dev server nem processo solto em segundo plano.
 */
import { createReadStream, promises as fsp, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { aiProxyPlugin } from '../server/aiProxyPlugin';
import { videoServerPlugin } from '../src/video/videoServer';

type Next = (err?: unknown) => void;
type Handler = (req: IncomingMessage, res: ServerResponse, next: Next) => unknown;

export interface DesktopServerOptions {
  /** Pasta do app instalado (contém server/agy-acp-conta.py). */
  root: string;
  /** Pasta com o build do Vite (index.html + assets/). */
  dist: string;
  /** Porta preferida. Fixa de propósito: o histórico e as configurações ficam presos à origem. */
  port?: number;
  host?: string;
}

export interface DesktopServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
};

function sendText(res: ServerResponse, status: number, text: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(text);
}

async function serveStatic(distDir: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Método não permitido');
    return;
  }
  const rawPath = decodeURIComponent((req.url ?? '/').split('?')[0].split('#')[0]);
  if (rawPath.startsWith('/api/')) {
    sendText(res, 404, 'Rota não encontrada');
    return;
  }
  const safe = normalize(rawPath).replace(/^([/\\])+/, '');
  let file = resolve(distDir, safe);
  if (file !== distDir && !file.startsWith(distDir + sep)) {
    sendText(res, 403, 'Proibido');
    return;
  }

  let stat = await fsp.stat(file).catch(() => null);
  if (stat?.isDirectory()) {
    file = join(file, 'index.html');
    stat = await fsp.stat(file).catch(() => null);
  }
  if (!stat || !stat.isFile()) {
    // Rota da interface (SPA) ou arquivo que sumiu: devolve a página do jogo
    if (extname(rawPath) && rawPath.startsWith('/assets/')) {
      sendText(res, 404, 'Arquivo não encontrado');
      return;
    }
    file = join(distDir, 'index.html');
    stat = await fsp.stat(file).catch(() => null);
    if (!stat) {
      sendText(res, 500, 'Build do jogo ausente: rode o instalador do app de novo.');
      return;
    }
  }

  const ext = extname(file).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader(
    'Cache-Control',
    file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await new Promise<void>((done) => {
    const stream = createReadStream(file);
    stream.on('error', () => {
      res.destroy();
      done();
    });
    stream.on('end', () => done());
    stream.pipe(res);
  });
}

function listenOn(server: Server, port: number, host: string): Promise<number> {
  return new Promise((ok, fail) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      fail(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      ok(typeof addr === 'object' && addr ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

/** Sobe o servidor local do app. Se a porta preferida estiver ocupada por outro programa, tenta as seguintes. */
export async function startDesktopServer(opts: DesktopServerOptions): Promise<DesktopServer> {
  const host = opts.host ?? '127.0.0.1';
  const distDir = realpathSync(opts.dist);
  const stack: Handler[] = [];

  const server = createServer((req, res) => {
    let i = 0;
    const next: Next = (err) => {
      if (err) {
        sendText(res, 500, err instanceof Error ? err.message : String(err));
        return;
      }
      const handler = stack[i++];
      if (!handler) {
        serveStatic(distDir, req, res).catch((e: unknown) => sendText(res, 500, String(e)));
        return;
      }
      try {
        const out = handler(req, res, next);
        if (out && typeof (out as Promise<unknown>).catch === 'function') {
          (out as Promise<unknown>).catch((e: unknown) => sendText(res, 500, String(e)));
        }
      } catch (e) {
        sendText(res, 500, String(e));
      }
    };
    next();
  });
  // Gravações longas de vídeo sobem como um corpo só
  server.requestTimeout = 0;

  // Os plugins do Vite só precisam de `middlewares.use`, da pasta raiz e do servidor HTTP
  const fakePreview = {
    middlewares: { use: (fn: Handler) => void stack.push(fn) },
    config: { root: opts.root },
    httpServer: server,
  };
  for (const plugin of [aiProxyPlugin(), videoServerPlugin()]) {
    const hook = plugin.configurePreviewServer as unknown;
    const fn =
      typeof hook === 'function'
        ? (hook as (s: unknown) => unknown)
        : (hook as { handler?: (s: unknown) => unknown } | undefined)?.handler;
    await fn?.call({}, fakePreview);
  }

  const preferred = opts.port ?? 47178;
  let port = preferred;
  for (let attempt = 0; ; attempt++) {
    try {
      port = await listenOn(server, preferred + attempt, host);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' || attempt >= 9) throw err;
    }
  }

  return {
    url: `http://${host}:${port}/`,
    port,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}
