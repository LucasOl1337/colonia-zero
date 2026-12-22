import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AI_FAMILY_DEFAULT_MODEL, channelOfModel, familyOfModel, type AiModelInfo } from '../src/engine/aiModels';
import { AcpProcess, type AcpModel } from './acpClient';

/**
 * Os três caminhos até um modelo:
 *  - router: 9Router (API compatível com OpenAI), Hostinger ou Railway
 *  - agy:    sessão ACP do agy (Gemini pela conta do Antigravity)
 *  - grok:   CLI do Grok em modo headless, sem ferramentas
 */

export interface RouterConfig {
  id: 'hostinger' | 'railway';
  name: string;
  baseUrl: string;
  apiKey: string;
}

export interface AskOptions {
  system: string;
  user: string;
  temperature: number;
  maxTokens: number;
  /** Agrupa as chamadas de um mesmo personagem numa sessão ACP. */
  sessionKey: string;
  /** Tempo máximo da chamada; sem ele, cada canal usa o seu padrão (40 s, 60 s, 75 s). */
  timeoutMs?: number;
  /**
   * Pede ao modelo para não raciocinar antes do texto. Nos cc/* do 9Router o raciocínio gasta o
   * limite de tokens inteiro em respostas longas e o texto volta vazio.
   */
  noThinking?: boolean;
  signal?: AbortSignal;
  expectedModel?: string;
}

function reasoningParams(model: string, opts: AskOptions): Record<string, unknown> {
  if (!opts.noThinking) return {};
  const lower = model.toLowerCase();
  if (lower.startsWith('cc/') || lower.includes('claude')) return { thinking: { type: 'disabled' } };
  if (lower.startsWith('cx/') || lower.includes('gpt')) return { reasoning_effort: 'low' };
  return {};
}

export function listRouters(): RouterConfig[] {
  const routers: RouterConfig[] = [];
  const hostingerUrl = process.env.NINEROUTER_HOSTINGER_BASE_URL;
  const hostingerKey = process.env.NINEROUTER_HOSTINGER_API_KEY;
  if (hostingerUrl && hostingerKey) {
    routers.push({
      id: 'hostinger',
      name: '9Router Hostinger',
      baseUrl: hostingerUrl.replace(/\/+$/, ''),
      apiKey: hostingerKey,
    });
  }
  const railwayUrl =
    process.env.NINE_ROUTER_BASE_URL ||
    (process.env.NINEROUTER_URL ? `${process.env.NINEROUTER_URL.replace(/\/+$/, '')}/v1` : '');
  const railwayKey = process.env.NINEROUTER_API_KEY || process.env.NINEROUTER_KEY || '';
  if (railwayUrl) {
    routers.push({
      id: 'railway',
      name: '9Router Railway',
      baseUrl: railwayUrl.replace(/\/+$/, ''),
      apiKey: railwayKey,
    });
  }
  return routers;
}

/** Hostinger é o padrão; o outro roteador só entra quando pedido ou quando é o único configurado. */
export function pickRouter(preferredId?: string): RouterConfig | null {
  const routers = listRouters();
  return routers.find((r) => r.id === preferredId) ?? routers[0] ?? null;
}

function errorText(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'tempo esgotado';
    return err.message;
  }
  return String(err);
}

// -----------------------------------------------------------------------------
// 9Router
// -----------------------------------------------------------------------------

export function extractCompletionContent(rawBody: string, expected?: string): string {
  let confirmed = false;
  const verify = (actual?: string) => {
    if (!expected || !actual) return;
    if (actual !== expected && actual !== expected.split('/').at(-1)) throw Error('Identidade divergente');
    confirmed = true;
  };
  const trimmed = rawBody.trim();
  // Alguns backends do 9Router (cc/*) devolvem SSE mesmo com stream:false
  if (trimmed.startsWith('data:')) {
    const parts: string[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      const payload = l.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let chunk: { model?: string; choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }> };
      try { chunk = JSON.parse(payload); } catch { continue; }
      verify(chunk.model);
      const piece = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? '';
      if (piece) parts.push(piece);
    }
    if (expected && !confirmed) throw Error('Identidade ausente');
    return parts.join('');
  }
  const data = JSON.parse(trimmed) as { model?: string; choices?: Array<{ message?: { content?: string } }> };
  verify(data.model);
  if (expected && !confirmed) throw Error('Identidade ausente');
  return data.choices?.[0]?.message?.content || '';
}

const routerModelCache = new Map<string, { at: number; ids: string[] }>();

export async function fetchRouterModels(router: RouterConfig): Promise<string[]> {
  const cached = routerModelCache.get(router.id);
  if (cached && Date.now() - cached.at < 60_000) return cached.ids;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(`${router.baseUrl}/models`, {
      headers: router.apiKey ? { Authorization: `Bearer ${router.apiKey}` } : {},
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = (await resp.json()) as { data?: Array<{ id: string }> };
    const ids = (json.data || []).map((m) => m.id).filter((id) => !id.includes('[1m]') && !id.includes('review'));
    routerModelCache.set(router.id, { at: Date.now(), ids });
    return ids;
  } finally {
    clearTimeout(timeout);
  }
}

export async function askRouter(router: RouterConfig, model: string, opts: AskOptions): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 40_000);
  try {
    const resp = await fetch(`${router.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(router.apiKey ? { Authorization: `Bearer ${router.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        ...reasoningParams(model, opts),
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
      signal: opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal,
    });
    const rawBody = await resp.text();
    if (!resp.ok) {
      let detail = '';
      try {
        const parsed = JSON.parse(rawBody) as { error?: { message?: string } | string };
        detail = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || '';
      } catch {
        detail = rawBody.slice(0, 120);
      }
      throw new Error(`HTTP ${resp.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
    }
    const content = extractCompletionContent(rawBody, opts.expectedModel);
    // Resposta vazia acontece quando o limite de tokens acaba antes do texto: é falha, não decisão
    if (!content.trim()) throw new Error('o modelo devolveu resposta vazia');
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

// -----------------------------------------------------------------------------
// agy por ACP
// -----------------------------------------------------------------------------

/** Modelos do agy conhecidos antes de a primeira sessão responder com a lista real. */
const AGY_STATIC_MODELS: AcpModel[] = [
  { modelId: 'gemini-4-hydrogen-low', name: 'Gemini 4 Hydrogen (low)' },
  { modelId: 'gemini-4-hydrogen-medium', name: 'Gemini 4 Hydrogen (medium)' },
  { modelId: 'gemini-4-neon-low', name: 'Gemini 4 Neon (low)' },
  { modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (high)' },
  { modelId: 'gemini-4-carbon-low', name: 'Gemini 4 Carbon (low)' },
];

const AGY_SESSION_MAX_PROMPTS = 10;
const AGY_IDLE_MS = 4 * 60_000;

interface AgySession {
  id: string;
  uses: number;
}

class AgyChannel {
  private proc: AcpProcess | null = null;
  private sessions = new Map<string, AgySession>();
  private queues = new Map<string, Promise<unknown>>();
  private idleTimer: NodeJS.Timeout | null = null;
  private warmup: Promise<void> | null = null;
  private root = process.cwd();
  public checked = false;
  public error = '';

  public configure(root: string): void {
    this.root = root;
  }

  public get installed(): boolean {
    return Boolean(process.env.COLONIA_AGY_CMD) || hasBinary('agy');
  }

  public get models(): AcpModel[] {
    const live = this.proc?.models ?? [];
    return live.length > 0 ? live : AGY_STATIC_MODELS;
  }

  /** Abre o processo e uma sessão só para confirmar login e ler a lista real de modelos. */
  public warm(): Promise<void> {
    if (!this.warmup) {
      this.warmup = (async () => {
        try {
          const proc = this.ensureProcess();
          await proc.newSession();
          this.error = '';
        } catch (err) {
          this.error = errorText(err);
        } finally {
          this.checked = true;
          this.touch();
        }
      })();
      // Uma nova checagem só depois de um tempo, para o status não reabrir o processo a cada pedido
      setTimeout(() => {
        this.warmup = null;
      }, 90_000).unref();
    }
    return this.warmup;
  }

  public ask(model: string, opts: AskOptions): Promise<string> {
    const key = `${opts.sessionKey}|${model}`;
    const previous = this.queues.get(key) ?? Promise.resolve();
    // Cada sessão ACP responde um prompt por vez; sessões diferentes correm em paralelo
    const next = previous.catch(() => undefined).then(() => this.askOnce(key, model, opts, true));
    this.queues.set(key, next);
    return next;
  }

  public shutdown(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.sessions.clear();
    this.proc?.stop();
    this.proc = null;
  }

  private ensureProcess(): AcpProcess {
    if (this.proc?.alive) return this.proc;
    this.sessions.clear();
    const cwd = mkdtempSync(join(tmpdir(), 'colonia-zero-acp-'));
    const custom = process.env.COLONIA_AGY_CMD?.trim();
    if (custom) {
      const [command, ...args] = custom.split(/\s+/);
      this.proc = new AcpProcess({ command, args, cwd });
    } else {
      const launcher = resolve(this.root, 'server/agy-acp-conta.py');
      this.proc = existsSync(launcher)
        ? new AcpProcess({ command: 'python3', args: ['-I', launcher], cwd })
        : new AcpProcess({ command: 'agy', args: ['acp'], cwd });
    }
    return this.proc;
  }

  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.shutdown(), AGY_IDLE_MS);
    this.idleTimer.unref();
  }

  private async askOnce(key: string, model: string, opts: AskOptions, mayRetry: boolean): Promise<string> {
    if (opts.signal?.aborted) throw new Error('chamada cancelada');
    this.touch();
    const proc = this.ensureProcess();
    try {
      let session = this.sessions.get(key);
      // Sessão ACP guarda a conversa: trocar de tempos em tempos evita que decisões antigas pesem nas novas
      if (!session || session.uses >= AGY_SESSION_MAX_PROMPTS) {
        session = { id: await proc.newSession(model), uses: 0 };
        this.sessions.set(key, session);
      }
      session.uses += 1;
      const text = await proc.prompt(session.id, `${opts.system}\n\n${opts.user}`, opts.timeoutMs ?? 60_000, opts.signal);
      if (!text.trim()) throw new Error('o modelo devolveu resposta vazia');
      this.error = '';
      this.checked = true;
      return text;
    } catch (err) {
      this.sessions.delete(key);
      if (mayRetry && !proc.alive) {
        // O processo caiu no meio: uma segunda tentativa num processo novo
        return this.askOnce(key, model, opts, false);
      }
      this.error = errorText(err);
      throw err;
    } finally {
      this.touch();
    }
  }
}

// -----------------------------------------------------------------------------
// CLI do Grok
// -----------------------------------------------------------------------------

const GROK_STATIC_MODELS = ['grok-4.7-build-fast', 'grok-4.7', 'grok-4.6', 'grok-4.5'];
const GROK_MAX_PARALLEL = 2;

class GrokChannel {
  private active = 0;
  private waiting: Array<() => void> = [];
  private cwd: string | null = null;
  public error = '';

  public get installed(): boolean {
    return hasBinary('grok');
  }

  public async ask(model: string, opts: AskOptions): Promise<string> {
    await this.acquire();
    try {
      const text = await this.run(model, opts);
      this.error = '';
      return text;
    } catch (err) {
      this.error = errorText(err);
      throw err;
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < GROK_MAX_PARALLEL) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((res) => {
      this.waiting.push(() => {
        this.active += 1;
        res();
      });
    });
  }

  private release(): void {
    this.active -= 1;
    this.waiting.shift()?.();
  }

  private run(model: string, opts: AskOptions): Promise<string> {
    this.cwd ??= mkdtempSync(join(tmpdir(), 'colonia-zero-grok-'));
    const cwd = this.cwd;
    return new Promise((resolvePromise, reject) => {
      // Sem shell: o prompt vai como argumento, sem interpretação
      const child = spawn(
        'grok',
        [
          '-p',
          opts.user,
          '--output-format',
          'json',
          '--no-memory',
          '--disable-web-search',
          '--no-subagents',
          '--no-plan',
          '--max-turns',
          '1',
          '--tools',
          '',
          '--system-prompt-override',
          opts.system,
          '-m',
          model,
          '--reasoning-effort',
          'low',
        ],
        { cwd, stdio: ['ignore', 'pipe', 'pipe'], signal: opts.signal },
      );
      let out = '';
      let errOut = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('tempo esgotado'));
      }, opts.timeoutMs ?? 75_000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        out += chunk;
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        errOut = (errOut + chunk).slice(-400);
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`não foi possível iniciar a CLI do Grok: ${err.message}`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        const trimmed = out.trim();
        let text = '';
        try {
          const parsed = JSON.parse(trimmed) as { modelUsage?: Record<string, unknown>; text?: string; error?: string | { message?: string } };
          if (opts.expectedModel && (code !== 0 || Object.keys(parsed.modelUsage ?? {}).join(',') !== opts.expectedModel)) {
            reject(Error('Modelo local não confirmado'));
            return;
          }
          text = typeof parsed.text === 'string' ? parsed.text : '';
          if (!text && parsed.error) {
            const msg = typeof parsed.error === 'string' ? parsed.error : parsed.error.message || '';
            reject(new Error(`Grok: ${msg.slice(0, 160)}`));
            return;
          }
        } catch {
          text = '';
        }
        if (!text.trim()) {
          const detail = (errOut.trim().split('\n').pop() || trimmed.slice(0, 160) || '').slice(0, 160);
          reject(new Error(`CLI do Grok sem resposta (código ${code ?? '?'})${detail ? `: ${detail}` : ''}`));
          return;
        }
        resolvePromise(text);
      });
    });
  }
}

const binaryCache = new Map<string, boolean>();

function hasBinary(name: string): boolean {
  const cached = binaryCache.get(name);
  if (cached !== undefined) return cached;
  const found = spawnSync('which', [name], { stdio: 'ignore' }).status === 0;
  binaryCache.set(name, found);
  return found;
}

// -----------------------------------------------------------------------------
// Fachada
// -----------------------------------------------------------------------------

// O bundle da mesa web usa somente HTTP: descarte os canais locais não importados.
export const agyChannel = /* @__PURE__ */ new AgyChannel();
export const grokChannel = /* @__PURE__ */ new GrokChannel();

export function shutdownChannels(): void {
  agyChannel.shutdown();
}

/** Manda um pedido ao modelo pelo canal que o id indica e devolve o texto cru. */
export async function askModel(modelId: string, router: RouterConfig | null, opts: AskOptions): Promise<string> {
  const channel = channelOfModel(modelId);
  if (channel === 'agy') {
    if (!agyChannel.installed) throw new Error('agy não está instalado nesta máquina');
    return agyChannel.ask(modelId.slice('agy/'.length), opts);
  }
  if (channel === 'grok') {
    if (!grokChannel.installed) throw new Error('a CLI do Grok não está instalada nesta máquina');
    return grokChannel.ask(modelId.slice('grok/'.length), opts);
  }
  if (!router) throw new Error('9Router não configurado no ambiente');
  return askRouter(router, modelId, opts);
}

const FAMILY_RANK = { codex: 0, claude: 1, gemini: 2, grok: 3, outros: 4 } as const;

function prettyAgyName(model: AcpModel): string {
  return model.name && model.name !== model.modelId ? model.name : model.modelId;
}

/** Junta os modelos dos três canais numa lista só, com a família e a rota de cada um. */
export function buildCatalog(routerModels: string[], routerName: string): AiModelInfo[] {
  const catalog: AiModelInfo[] = [];

  for (const id of routerModels) {
    const family = familyOfModel(id);
    const info: AiModelInfo = { id, label: id, family, channel: 'router' };
    if (family === 'codex' || family === 'claude') info.recommended = true;
    if (family === 'gemini' && agyChannel.installed) info.note = `via ${routerName}; a rota indicada é o agy`;
    if (family === 'grok' && grokChannel.installed) info.note = `via ${routerName}; a rota indicada é a CLI do Grok`;
    catalog.push(info);
  }

  if (agyChannel.installed) {
    for (const m of agyChannel.models) {
      if (/orchestrator/i.test(m.modelId)) continue;
      const family = familyOfModel(m.modelId);
      catalog.push({
        id: `agy/${m.modelId}`,
        label: `${prettyAgyName(m)} · agy`,
        family,
        channel: 'agy',
        recommended: family === 'gemini',
      });
    }
  }

  if (grokChannel.installed) {
    for (const m of GROK_STATIC_MODELS) {
      catalog.push({ id: `grok/${m}`, label: `${m} · CLI`, family: 'grok', channel: 'grok', recommended: true });
    }
  }

  const defaults = new Set<string>(Object.values(AI_FAMILY_DEFAULT_MODEL));
  return catalog.sort(
    (a, b) =>
      FAMILY_RANK[a.family] - FAMILY_RANK[b.family] ||
      Number(defaults.has(b.id)) - Number(defaults.has(a.id)) ||
      Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)),
  );
}

export { errorText };
