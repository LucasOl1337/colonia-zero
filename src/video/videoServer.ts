/**
 * Plugin do Vite que recebe os vídeos gravados no navegador e os guarda em
 * ~/Vídeos/Colonia Zero (ou ~/Videos/Colonia Zero). Se o arquivo vier em webm e houver
 * ffmpeg no PATH, gera também um mp4 (H.264 + AAC) em segundo plano. Capas (image/png)
 * vão para a mesma pasta, sem conversão.
 *
 *   POST /api/video/save   corpo cru; cabeçalhos x-filename e content-type (vídeo ou image/png)
 *   GET  /api/video/list   arquivos da pasta (nome, tamanho, data)
 */
import { spawn } from 'node:child_process';
import { accessSync, constants, createWriteStream, existsSync, promises as fsp } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Connect, Plugin } from 'vite';

const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const FOLDER_NAME = 'Colonia Zero';

export function videoFolder(): string {
  const home = homedir();
  const pt = join(home, 'Vídeos');
  const base = existsSync(pt) ? pt : join(home, 'Videos');
  return join(base, FOLDER_NAME);
}

export function slugify(raw: string): string {
  const slug = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\.(mp4|webm|mkv|mov|png)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'colonia-zero';
}

function timestamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function extensionFor(contentType: string, filename: string): 'mp4' | 'webm' | 'png' {
  const ct = contentType.toLowerCase();
  if (ct.includes('image/png') || (!ct && /\.png$/i.test(filename))) return 'png';
  if (ct.includes('mp4')) return 'mp4';
  if (ct.includes('webm')) return 'webm';
  return /\.mp4$/i.test(filename) ? 'mp4' : 'webm';
}

let ffmpegCache: string | null | undefined;
function findFfmpeg(): string | null {
  if (ffmpegCache !== undefined) return ffmpegCache;
  ffmpegCache = null;
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, 'ffmpeg');
    try {
      accessSync(candidate, constants.X_OK);
      ffmpegCache = candidate;
      break;
    } catch {
      // segue procurando
    }
  }
  return ffmpegCache;
}

/** Conversões em andamento (caminho do mp4 final). */
const converting = new Set<string>();

function convertToMp4(ffmpeg: string, input: string, output: string): void {
  const partial = `${output}.part`;
  converting.add(output);
  let child;
  try {
    child = spawn(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-y',
        '-i', input,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '20',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-movflags', '+faststart',
        '-f', 'mp4',
        partial,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
  } catch (err) {
    converting.delete(output);
    console.warn('[video] ffmpeg não iniciou:', err);
    return;
  }
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    if (stderr.length < 4000) stderr += chunk.toString('utf8');
  });
  child.on('error', (err) => {
    converting.delete(output);
    console.warn('[video] ffmpeg falhou:', err.message);
  });
  child.on('close', (code) => {
    void (async () => {
      try {
        if (code === 0) {
          await fsp.rename(partial, output);
          console.log(`[video] mp4 pronto: ${output}`);
        } else {
          await fsp.rm(partial, { force: true });
          console.warn(`[video] ffmpeg saiu com código ${code}: ${stderr.trim()}`);
        }
      } catch (err) {
        console.warn('[video] erro ao finalizar mp4:', err);
      } finally {
        converting.delete(output);
      }
    })();
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function handleSave(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let rawName = '';
  const header = req.headers['x-filename'];
  const headerValue = Array.isArray(header) ? header[0] : header;
  if (headerValue) {
    try {
      rawName = decodeURIComponent(headerValue);
    } catch {
      rawName = headerValue;
    }
  }
  const contentType = String(req.headers['content-type'] ?? '');
  const ext = extensionFor(contentType, rawName);
  const isImage = ext === 'png';
  const limit = isImage ? MAX_IMAGE_BYTES : MAX_BYTES;
  const tooBig = isImage ? 'Imagem maior que 25 MB.' : 'Vídeo maior que 2 GB.';
  const declared = Number(req.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    sendJson(res, 413, { ok: false, error: tooBig });
    return;
  }
  const dir = videoFolder();
  await fsp.mkdir(dir, { recursive: true });
  const base = `${slugify(rawName)}_${timestamp()}`;
  let finalPath = join(dir, `${base}.${ext}`);
  for (let i = 2; existsSync(finalPath); i += 1) finalPath = join(dir, `${base}-${i}.${ext}`);
  const partPath = `${finalPath}.part`;

  const written = await new Promise<number>((resolve, reject) => {
    const out = createWriteStream(partPath);
    let bytes = 0;
    let failed = false;
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      req.unpipe(out);
      req.resume();
      out.destroy();
      reject(err);
    };
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limit) fail(new Error(tooBig));
    });
    req.on('aborted', () => fail(new Error('Envio interrompido pelo navegador.')));
    req.on('error', (err) => fail(err));
    out.on('error', (err) => fail(err));
    out.on('finish', () => {
      if (!failed) resolve(bytes);
    });
    req.pipe(out);
  }).catch(async (err: unknown) => {
    await fsp.rm(partPath, { force: true }).catch(() => undefined);
    throw err;
  });

  if (written === 0) {
    await fsp.rm(partPath, { force: true });
    sendJson(res, 400, { ok: false, error: isImage ? 'Corpo vazio: nenhuma imagem recebida.' : 'Corpo vazio: nenhum vídeo recebido.' });
    return;
  }
  await fsp.rename(partPath, finalPath);

  // Capa (png): só grava, nunca chama o ffmpeg
  let mp4Path: string | undefined;
  if (ext === 'webm') {
    const ffmpeg = findFfmpeg();
    if (ffmpeg) {
      mp4Path = finalPath.replace(/\.webm$/i, '.mp4');
      convertToMp4(ffmpeg, finalPath, mp4Path);
    }
  }
  sendJson(res, 200, { ok: true, path: finalPath, size: written, ...(mp4Path ? { mp4Path, mp4Pending: true } : {}) });
}

async function handleList(res: ServerResponse): Promise<void> {
  const dir = videoFolder();
  let names: string[] = [];
  try {
    names = await fsp.readdir(dir);
  } catch {
    sendJson(res, 200, { ok: true, dir, files: [] });
    return;
  }
  const files: Array<{ name: string; path: string; size: number; mtime: number; converting?: boolean }> = [];
  for (const name of names) {
    if (name.startsWith('.') || name.endsWith('.part')) continue;
    try {
      const st = await fsp.stat(join(dir, name));
      if (!st.isFile()) continue;
      const path = join(dir, name);
      files.push({ name, path, size: st.size, mtime: st.mtimeMs });
    } catch {
      // arquivo sumiu no meio da listagem
    }
  }
  for (const pending of converting) {
    const name = pending.slice(dir.length + 1);
    if (!files.some((f) => f.path === pending)) files.push({ name, path: pending, size: 0, mtime: Date.now(), converting: true });
  }
  files.sort((a, b) => b.mtime - a.mtime);
  sendJson(res, 200, { ok: true, dir, files });
}

function attach(middlewares: Connect.Server): void {
  middlewares.use((req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    if (!url.startsWith('/api/video/')) {
      next();
      return;
    }
    let task: Promise<void> | null = null;
    if (url === '/api/video/save' && req.method === 'POST') task = handleSave(req, res);
    else if (url === '/api/video/list' && req.method === 'GET') task = handleList(res);
    if (!task) {
      next();
      return;
    }
    task.catch((err: unknown) => {
      console.warn('[video] erro:', errorText(err));
      sendJson(res, 500, { ok: false, error: errorText(err) });
    });
  });
}

export function videoServerPlugin(): Plugin {
  return {
    name: 'colonia-zero-video-server',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}
