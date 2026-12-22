import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { debateApi } from './debate';
import {
  AI_FAMILY_DEFAULT_MODEL,
  channelOfModel,
  familyOfModel,
  type AiBatchMeta,
  type AiChannelStatus,
  type AiFamily,
  type AiModelInfo,
  type AiStatus,
  type AiTestResult,
} from '../src/engine/aiModels';
import type { AiDecisionRequestItem, AiDecisionResult, AiOption } from '../src/engine/types';
import {
  buildNarrationPrompt,
  isNarrationStyle,
  parseNarrationScript,
  type NarrationRequest,
  type NarrationResult,
} from '../src/engine/narration';
import {
  agyChannel,
  askModel,
  buildCatalog,
  errorText,
  fetchRouterModels,
  grokChannel,
  listRouters,
  pickRouter,
  shutdownChannels,
  type RouterConfig,
} from './aiChannels';

/** Situações por chamada: um lote maior economiza chamadas, mas uma falha derruba mais decisões. */
const CHUNK_SIZE = 6;
/** Chamadas simultâneas por canal. */
const PARALLEL = { router: 4, agy: 3, grok: 2 } as const;

const FAMILIES: Array<Exclude<AiFamily, 'outros'>> = ['codex', 'claude', 'gemini', 'grok'];

/** Limite de tamanho do corpo JSON aceito pelo proxy local (1 MiB). */
const MAX_BODY_BYTES = 1024 * 1024;

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readJsonBody<T extends Record<string, unknown>>(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        req.resume();
        fail(new HttpError(413, 'corpo da requisição muito grande'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        reject(new HttpError(400, 'JSON inválido'));
        return;
      }
      if (!isPlainObject(parsed)) {
        reject(new HttpError(400, 'corpo deve ser um objeto JSON'));
        return;
      }
      resolve(parsed as T);
    });
    req.on('error', (err) => fail(err));
  });
}

function validateDecisionItems(raw: unknown): AiDecisionRequestItem[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'campo "items" deve ser uma lista');
  for (const item of raw) {
    if (
      !isPlainObject(item) ||
      typeof item.requestId !== 'string' ||
      typeof item.situation !== 'string' ||
      !Array.isArray(item.options) ||
      item.options.length === 0 ||
      !item.options.every((o) => isPlainObject(o) && typeof o.id === 'string' && typeof o.label === 'string')
    ) {
      throw new HttpError(400, 'item de decisão inválido');
    }
  }
  return raw as unknown as AiDecisionRequestItem[];
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

// -----------------------------------------------------------------------------
// Catálogo e status
// -----------------------------------------------------------------------------

interface Catalog {
  router: RouterConfig | null;
  routerError: string;
  models: AiModelInfo[];
  familyDefaults: Partial<Record<AiFamily, string>>;
  defaultModel: string;
}

async function loadCatalog(routerId: string | undefined, waitForAgy: boolean): Promise<Catalog> {
  const router = pickRouter(routerId);
  let routerModels: string[] = [];
  let routerError = '';
  if (router) {
    try {
      routerModels = await fetchRouterModels(router);
    } catch (err) {
      routerError = errorText(err);
    }
  } else {
    routerError = 'variáveis do 9Router ausentes no ambiente';
  }

  if (agyChannel.installed && !agyChannel.checked) {
    const warm = agyChannel.warm();
    if (waitForAgy) {
      // A primeira sessão do agy leva alguns segundos; o status não fica preso nela
      await Promise.race([warm, new Promise((r) => setTimeout(r, 8000))]);
    }
  }

  const models = buildCatalog(routerModels, router?.name ?? '9Router');
  const ids = new Set(models.map((m) => m.id));
  const familyDefaults: Partial<Record<AiFamily, string>> = {};
  for (const family of FAMILIES) {
    const preferred = AI_FAMILY_DEFAULT_MODEL[family];
    const ofFamily = models.filter((m) => m.family === family);
    const pick = ids.has(preferred)
      ? preferred
      : (ofFamily.find((m) => m.recommended) ?? ofFamily[0])?.id;
    if (pick) familyDefaults[family] = pick;
  }
  const defaultModel = FAMILIES.map((f) => familyDefaults[f]).find(Boolean) ?? models[0]?.id ?? '';
  return { router, routerError, models, familyDefaults, defaultModel };
}

function buildStatus(catalog: Catalog): AiStatus {
  const { router, routerError, models } = catalog;
  const routerCount = models.filter((m) => m.channel === 'router').length;
  const agyCount = models.filter((m) => m.channel === 'agy').length;

  const channels: AiChannelStatus[] = [
    {
      id: 'router',
      label: router?.name ?? '9Router',
      ok: Boolean(router) && !routerError,
      detail: routerError
        ? `sem conexão (${routerError})`
        : `${hostOf(router?.baseUrl ?? '')} · ${routerCount} modelos (Codex e Claude)`,
    },
    {
      id: 'agy',
      label: 'agy (ACP)',
      ok: agyChannel.installed && !agyChannel.error,
      detail: !agyChannel.installed
        ? 'agy não está instalado'
        : agyChannel.error
          ? `falhou: ${agyChannel.error}`
          : agyChannel.checked
            ? `sessão aberta · ${agyCount} modelos (Gemini)`
            : 'abrindo a primeira sessão…',
    },
    {
      id: 'grok',
      label: 'Grok (CLI)',
      ok: grokChannel.installed && !grokChannel.error,
      detail: !grokChannel.installed
        ? 'CLI do Grok não está instalada'
        : grokChannel.error
          ? `falhou: ${grokChannel.error}`
          : 'CLI instalada; use Testar para confirmar o login',
    },
  ];

  return {
    ok: channels.some((c) => c.ok),
    routerId: router?.id ?? '',
    routers: listRouters().map((r) => ({ id: r.id, name: r.name, host: hostOf(r.baseUrl) })),
    channels,
    models,
    defaultModel: catalog.defaultModel,
    familyDefaults: catalog.familyDefaults,
    error: channels.some((c) => c.ok) ? undefined : 'nenhuma rota de IA disponível',
  };
}

/** Modelo pedido que não existe mais no roteador cai no padrão da mesma família. */
function resolveModelId(requested: string, catalog: Catalog): string {
  const wanted = requested || catalog.defaultModel;
  if (!wanted) return '';
  if (channelOfModel(wanted) !== 'router') return wanted;
  if (catalog.models.length === 0 || catalog.models.some((m) => m.id === wanted)) return wanted;
  return catalog.familyDefaults[familyOfModel(wanted)] ?? wanted;
}

// -----------------------------------------------------------------------------
// Prompt em lote e leitura da resposta
// -----------------------------------------------------------------------------

interface Unit {
  model: string;
  rep: AiDecisionRequestItem;
  items: AiDecisionRequestItem[];
}

/**
 * Cache de decisões: a mesma situação para o mesmo personagem, modelo e personalidade
 * reaproveita a resposta (rodar de novo ou repetir a semente fica rápido e barato).
 * Fica na memória do servidor do app; some ao fechar.
 */
const DECISION_CACHE_MAX = 4000;
const decisionCache = new Map<string, { choice?: string; say: string; persuaded?: number }>();

function decisionCacheKey(model: string, item: AiDecisionRequestItem): string {
  return [model, item.speciesId, item.temperature, item.systemPrompt, item.dedupKey, item.situation].join('\u0001');
}

function rememberDecision(key: string, value: { choice?: string; say: string; persuaded?: number }): void {
  if (decisionCache.size >= DECISION_CACHE_MAX) {
    const first = decisionCache.keys().next().value;
    if (first !== undefined) decisionCache.delete(first);
  }
  decisionCache.set(key, value);
}

interface ParsedAnswer {
  choice: string;
  say: string;
  persuaded?: number;
}

const FORMAT_RULES =
  'Você participa de uma simulação e decide por conta própria, como o personagem descrito. Não use ferramentas, não peça esclarecimentos e não escreva nada fora do JSON pedido.';

function sayInstruction(item: AiDecisionRequestItem): string {
  if (item.scenario === 'debate' && item.kind === 'move') {
    return 'Em "say", escreva o seu argumento sobre o tema em uma frase (até 28 palavras).';
  }
  if (item.kind === 'vote') return 'Em "say", diga em uma frase curta por que vota assim.';
  if (item.kind === 'policy' && item.scenario === 'societies') {
    return 'Em "say", explique ao seu povo em uma frase curta (até 20 palavras) por que escolheu essa política.';
  }
  if (item.kind === 'policy') return 'Em "say", diga em uma frase curta o que pretende com essa plataforma.';
  return 'Em "say", dê o motivo em uma frase curta (até 16 palavras).';
}

function buildBatchPrompt(units: Unit[]): { system: string; user: string } {
  const rep = units[0].rep;
  const system = `${String(rep.systemPrompt ?? "").trim()}\n\n${FORMAT_RULES}`;
  const blocks = units.map((unit, i) => {
    const item = unit.rep;
    const options = item.options.map((o) => `"${o.id}" = ${o.label}`).join(' | ');
    const lines = [`### Situação ${i + 1}`, item.situation, `Opções: ${options}`, sayInstruction(item)];
    if (item.askPersuaded) {
      lines.push('Informe também "persuaded": de 0 a 10, o quanto o último argumento do outro abalou a sua posição.');
    }
    return lines.join('\n');
  });
  const example = units.some((u) => u.rep.askPersuaded)
    ? '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>","persuaded":3}]'
    : '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>"}]';
  const intro =
    units.length === 1
      ? 'Decida a situação abaixo escolhendo UMA opção pelo id.'
      : `Há ${units.length} situações independentes abaixo. Decida cada uma escolhendo UMA opção pelo id.`;
  const user = [
    intro,
    '',
    blocks.join('\n\n'),
    '',
    `Responda APENAS com um array JSON com ${units.length} objeto(s), na ordem das situações:`,
    example,
  ].join('\n');
  return { system, user };
}

function matchChoice(raw: unknown, options: AiOption[]): string | null {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return null;
  const exact = options.find((o) => o.id.toLowerCase() === text);
  if (exact) return exact.id;
  const byLabel = options.find((o) => o.label.toLowerCase() === text);
  if (byLabel) return byLabel.id;
  const contains = options.filter((o) => text.includes(o.id.toLowerCase()) || text.includes(o.label.toLowerCase()));
  if (contains.length === 1) return contains[0].id;
  // Jogada binária: aceita sinônimos comuns
  if (options.some((o) => o.id === 'cooperate') && options.some((o) => o.id === 'defect')) {
    if (/defect|trair|tomar|atacar|sonegar|vantagem/.test(text)) return 'defect';
    if (/coop|dividir|tratado|dialog|contribu|justo/.test(text)) return 'cooperate';
  }
  return null;
}

function extractObjects(rawText: string): Array<Record<string, unknown>> {
  const cleaned = rawText.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const arr = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
      if (Array.isArray(arr)) {
        return arr.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null);
      }
    } catch {
      // segue para a leitura objeto a objeto
    }
  }
  const objects: Array<Record<string, unknown>> = [];
  for (const match of cleaned.matchAll(/\{[^{}]*\}/g)) {
    try {
      const obj = JSON.parse(match[0]) as unknown;
      if (typeof obj === 'object' && obj !== null) objects.push(obj as Record<string, unknown>);
    } catch {
      // objeto incompleto: ignora
    }
  }
  return objects;
}

function parseBatchAnswer(rawText: string, units: Unit[]): Map<number, ParsedAnswer> {
  const answers = new Map<number, ParsedAnswer>();
  const objects = extractObjects(rawText);
  objects.forEach((obj, position) => {
    const n = Number(obj.n);
    const index = Number.isInteger(n) && n >= 1 && n <= units.length ? n - 1 : position;
    if (index >= units.length || answers.has(index)) return;
    const choice = matchChoice(obj.choice ?? obj.action ?? obj.vote, units[index].rep.options);
    if (!choice) return;
    const persuadedRaw = Number(obj.persuaded);
    answers.set(index, {
      choice,
      say: String(obj.say ?? obj.thought ?? '').trim().slice(0, 220),
      persuaded: Number.isFinite(persuadedRaw) ? Math.max(0, Math.min(10, persuadedRaw)) : undefined,
    });
  });
  return answers;
}

async function runLimited<T>(tasks: Array<() => Promise<T>>, limit: number, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length && !signal?.aborted) {
      const current = next++;
      await tasks[current]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}

async function decideItems(
  items: AiDecisionRequestItem[],
  catalog: Catalog,
  fallbackModel: string,
  signal?: AbortSignal,
): Promise<{ results: AiDecisionResult[]; meta: AiBatchMeta }> {
  const startedAt = Date.now();

  const results: AiDecisionResult[] = [];
  let cached = 0;

  // 1. Situações iguais para o mesmo personagem e modelo viram uma pergunta só
  //    (e as que já foram respondidas antes saem do cache, sem chamar o modelo)
  const units = new Map<string, Unit>();
  for (const item of items) {
    const model = resolveModelId(item.model || fallbackModel, catalog);
    const hit = model ? decisionCache.get(decisionCacheKey(model, item)) : undefined;
    if (hit) {
      cached += 1;
      results.push({
        requestId: item.requestId,
        choice: hit.choice,
        action: hit.choice === 'cooperate' || hit.choice === 'defect' ? hit.choice : undefined,
        thought: hit.say,
        persuaded: hit.persuaded,
        model,
        usedFallback: false,
        cached: true,
      });
      continue;
    }
    const key = `${model}|${item.speciesId}|${item.dedupKey}`;
    const unit = units.get(key);
    if (unit) unit.items.push(item);
    else units.set(key, { model, rep: item, items: [item] });
  }

  // 2. Lotes por personagem e modelo
  const groups = new Map<string, Unit[]>();
  for (const unit of units.values()) {
    const key = `${unit.model}|${unit.rep.speciesId}`;
    const list = groups.get(key);
    if (list) list.push(unit);
    else groups.set(key, [unit]);
  }

  const tasks: Record<'router' | 'agy' | 'grok', Array<() => Promise<void>>> = { router: [], agy: [], grok: [] };
  let calls = 0;
  let failed = 0;

  const fail = (unit: Unit, reason: string) => {
    failed += unit.items.length;
    for (const item of unit.items) {
      results.push({
        requestId: item.requestId,
        thought: `Sem resposta do modelo (${reason}); decidiu pela regra local.`,
        model: unit.model || 'sem modelo',
        usedFallback: true,
        error: reason,
      });
    }
  };

  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const model = chunk[0].model;
      if (!model) {
        for (const unit of chunk) fail(unit, 'nenhum modelo disponível');
        continue;
      }
      tasks[channelOfModel(model)].push(async () => {
        if (signal?.aborted) return;
        calls += 1;
        const { system, user } = buildBatchPrompt(chunk);
        let answers: Map<number, ParsedAnswer>;
        try {
          const raw = await askModel(model, catalog.router, {
            system,
            user,
            temperature: chunk[0].rep.temperature ?? 0.4,
            // Modelos que raciocinam gastam tokens antes do texto: o limite precisa de folga
            maxTokens: 700 + 180 * chunk.length,
            sessionKey: chunk[0].rep.speciesId,
            signal,
          });
          answers = parseBatchAnswer(raw, chunk);
          if (answers.size === 0) {
            console.warn(`[colonia-zero] ${model} respondeu fora do formato: ${raw.replace(/\s+/g, ' ').slice(0, 400)}`);
            throw new Error('resposta fora do formato');
          }
        } catch (err) {
          if (signal?.aborted) return;
          const reason = errorText(err);
          console.warn(`[colonia-zero] ${model} falhou em ${chunk.length} situação(ões): ${reason}`);
          for (const unit of chunk) fail(unit, reason);
          return;
        }
        chunk.forEach((unit, index) => {
          const answer = answers.get(index);
          if (!answer) {
            console.warn(`[colonia-zero] ${model} deixou a situação ${index + 1} de ${chunk.length} sem resposta`);
            fail(unit, 'resposta incompleta');
            return;
          }
          const action =
            answer.choice === 'cooperate' || answer.choice === 'defect' ? answer.choice : undefined;
          rememberDecision(decisionCacheKey(model, unit.rep), {
            choice: answer.choice,
            say: answer.say || 'Decisão tomada.',
            persuaded: answer.persuaded,
          });
          for (const item of unit.items) {
            results.push({
              requestId: item.requestId,
              choice: answer.choice,
              action,
              thought: answer.say || 'Decisão tomada.',
              persuaded: answer.persuaded,
              model,
              usedFallback: false,
            });
          }
        });
      });
    }
  }

  await Promise.all([
    runLimited(tasks.router, PARALLEL.router, signal),
    runLimited(tasks.agy, PARALLEL.agy, signal),
    runLimited(tasks.grok, PARALLEL.grok, signal),
  ]);

  return {
    results,
    meta: { situations: items.length, unique: units.size, calls, failed, cached, ms: Date.now() - startedAt },
  };
}

async function testModel(modelId: string, catalog: Catalog, signal?: AbortSignal): Promise<AiTestResult> {
  const model = resolveModelId(modelId, catalog);
  const startedAt = Date.now();
  try {
    const raw = await askModel(model, catalog.router, {
      system: `Você é um agente de teste de conexão.\n\n${FORMAT_RULES}`,
      user: [
        'Decida a situação abaixo escolhendo UMA opção pelo id.',
        '',
        '### Situação 1',
        'Teste de conexão do simulador.',
        'Opções: "ok" = Estou respondendo',
        'Em "say", diga em até 10 palavras qual modelo você é.',
        '',
        'Responda APENAS com um array JSON com 1 objeto(s), na ordem das situações:',
        '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>"}]',
      ].join('\n'),
      temperature: 0.2,
      maxTokens: 700,
      sessionKey: 'teste-de-conexao',
      signal,
    });
    const objects = extractObjects(raw);
    const say = String(objects[0]?.say ?? '').trim() || raw.trim().slice(0, 120);
    return { ok: true, model, ms: Date.now() - startedAt, say: say.slice(0, 160) };
  } catch (err) {
    return { ok: false, model, ms: Date.now() - startedAt, error: errorText(err) };
  }
}

// -----------------------------------------------------------------------------
// Roteiro narrado de uma run
// -----------------------------------------------------------------------------

const NARRATE_TIMEOUT_MS = 90_000;

async function narrateRun(body: NarrationRequest, catalog: Catalog, signal?: AbortSignal): Promise<NarrationResult> {
  const startedAt = Date.now();
  const requested = body.model || catalog.familyDefaults.claude || AI_FAMILY_DEFAULT_MODEL.claude;
  const model = resolveModelId(requested, catalog);
  const run = body.run;
  if (!run || typeof run !== 'object' || !Array.isArray(run.groups) || !Array.isArray(run.series)) {
    return { ok: false, model, ms: 0, error: 'resumo da run ausente ou incompleto' };
  }
  const style = isNarrationStyle(body.style) ? body.style : 'documentario';
  const { system, user, spg } = buildNarrationPrompt(run, style, Number(body.secondsPerGeneration));
  const timeoutAc = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutAc.signal]) : timeoutAc.signal;
  let timer: NodeJS.Timeout | undefined;
  try {
    const raw = await Promise.race([
      askModel(model, catalog.router, {
        system,
        user,
        temperature: style === 'empolgado' ? 0.8 : 0.6,
        maxTokens: 2500,
        sessionKey: 'roteiro-narrado',
        timeoutMs: NARRATE_TIMEOUT_MS,
        noThinking: true,
        signal: combinedSignal,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timeoutAc.abort();
          reject(new Error('tempo esgotado (90 s)'));
        }, NARRATE_TIMEOUT_MS + 2000);
      }),
    ]);
    try {
      const script = parseNarrationScript(raw);
      return { ok: true, model, ms: Date.now() - startedAt, script, secondsPerGeneration: spg };
    } catch (err) {
      console.warn(`[colonia-zero] roteiro de ${model} fora do formato: ${raw.replace(/\s+/g, ' ').slice(0, 400)}`);
      throw err;
    }
  } catch (err) {
    return { ok: false, model, ms: Date.now() - startedAt, secondsPerGeneration: spg, error: errorText(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// -----------------------------------------------------------------------------
// Rotas HTTP
// -----------------------------------------------------------------------------

type Middlewares = {
  use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
};

function attachMiddleware(middlewares: Middlewares) {
  // Nunca incluído no serviço web. O identificador da CLI é fixo, sem ferramentas ou memória externa.
  middlewares.use(debateApi(undefined, pickRouter(), grokChannel.installed
    ? (opts) => grokChannel.ask('grok-4.7', { ...opts, expectedModel: 'grok-4.7-build' })
    : undefined));
  middlewares.use(async (req, res, next) => {
    const url = req.url || '';
    if (!url.startsWith('/api/ai/')) {
      next();
      return;
    }
    const query = new URL(url, 'http://localhost').searchParams;

    const reqAc = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) reqAc.abort();
    });

    try {
      if (url.startsWith('/api/ai/status') && req.method === 'GET') {
        const catalog = await loadCatalog(query.get('router') || undefined, true);
        sendJson(res, 200, buildStatus(catalog));
        return;
      }

      if (url.startsWith('/api/ai/decide') && req.method === 'POST') {
        const body = await readJsonBody<{
          items?: unknown;
          defaultModel?: string;
          router?: string;
        }>(req);
        const items = validateDecisionItems(body.items);
        if (items.length === 0) {
          sendJson(res, 200, { results: [], meta: { situations: 0, unique: 0, calls: 0, failed: 0, cached: 0, ms: 0 } });
          return;
        }
        const catalog = await loadCatalog(typeof body.router === 'string' ? body.router : undefined, false);
        const fallback = typeof body.defaultModel === 'string' && body.defaultModel ? body.defaultModel : catalog.defaultModel;
        sendJson(res, 200, await decideItems(items, catalog, fallback, reqAc.signal));
        return;
      }

      if (url.startsWith('/api/ai/narrate') && req.method === 'POST') {
        const body = await readJsonBody<NarrationRequest & Record<string, unknown>>(req);
        const catalog = await loadCatalog(typeof body.router === 'string' ? body.router : undefined, false);
        sendJson(res, 200, await narrateRun(body, catalog, reqAc.signal));
        return;
      }

      if (url.startsWith('/api/ai/test') && req.method === 'POST') {
        const body = await readJsonBody<{ model?: string; router?: string }>(req);
        const catalog = await loadCatalog(typeof body.router === 'string' ? body.router : undefined, false);
        const model = typeof body.model === 'string' && body.model ? body.model : catalog.defaultModel;
        sendJson(res, 200, await testModel(model, catalog, reqAc.signal));
        return;
      }
    } catch (err) {
      if (reqAc.signal.aborted) return;
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message });
        return;
      }
      sendJson(res, 500, { error: errorText(err) });
      return;
    }

    next();
  });
}

export function aiProxyPlugin(): Plugin {
  return {
    name: 'colonia-zero-ai-proxy',
    configureServer(server) {
      agyChannel.configure(server.config.root);
      attachMiddleware(server.middlewares);
      server.httpServer?.once('close', shutdownChannels);
    },
    configurePreviewServer(server) {
      agyChannel.configure(server.config.root);
      attachMiddleware(server.middlewares);
      server.httpServer?.once('close', shutdownChannels);
    },
  };
}
