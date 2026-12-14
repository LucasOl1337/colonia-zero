import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

interface AiDecisionRequestItem {
  requestId: string;
  agentId: number;
  speciesId: string;
  speciesName: string;
  partnerSpeciesName: string;
  systemPrompt: string;
  model: string;
  temperature: number;
  scenario: 'food-dilemma' | 'economy-100';
  generation: number;
  roundIndex: number;
  totalRounds: number;
  myHistory: Array<'cooperate' | 'defect'>;
  partnerHistory: Array<'cooperate' | 'defect'>;
  myWealth: number;
  partnerWealth: number;
  errorRate: number;
}

interface RouterConfig {
  routerName: string;
  baseUrl: string;
  apiKey: string;
}

const PREFERRED_FAST_MODELS = [
  'cx/gpt-6-luna',
  'oc/deepseek-v4.1-flash-free',
  'cc/claude-haiku-5-5',
  'cx/gpt-6.1-terra',
  'gemini/gemini-3.8-flash',
];

function resolveRouterConfig(): RouterConfig {
  const hostingerUrl = process.env.NINEROUTER_HOSTINGER_BASE_URL;
  const hostingerKey = process.env.NINEROUTER_HOSTINGER_API_KEY;
  if (hostingerUrl && hostingerKey) {
    return {
      routerName: '9Router Hostinger',
      baseUrl: hostingerUrl.replace(/\/+$/, ''),
      apiKey: hostingerKey,
    };
  }
  const railwayUrl =
    process.env.NINE_ROUTER_BASE_URL ||
    (process.env.NINEROUTER_URL ? `${process.env.NINEROUTER_URL.replace(/\/+$/, '')}/v1` : '');
  const railwayKey = process.env.NINEROUTER_API_KEY || process.env.NINEROUTER_KEY || '';
  return {
    routerName: '9Router Railway',
    baseUrl: railwayUrl.replace(/\/+$/, ''),
    apiKey: railwayKey,
  };
}

function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as T) : ({} as T));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function extractCompletionContent(rawBody: string): string {
  const trimmed = rawBody.trim();
  // Some 9Router backends (e.g. cc/*) return SSE even when stream:false is passed
  if (trimmed.startsWith('data:')) {
    const parts: string[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      const payload = l.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const chunk = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        const piece = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? '';
        if (piece) parts.push(piece);
      } catch {
        // ignore partial non-JSON lines
      }
    }
    return parts.join('');
  }

  const data = JSON.parse(trimmed) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content || '';
}

function parseDecisionText(rawText: string): { action: 'cooperate' | 'defect'; thought: string } {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const obj = JSON.parse(jsonMatch[0]) as { action?: string; thought?: string };
      const act = String(obj.action || '').toLowerCase();
      const action: 'cooperate' | 'defect' =
        act.includes('defect') || act.includes('tomar') || act.includes('trair') || act.includes('brigar')
          ? 'defect'
          : 'cooperate';
      const thought = String(obj.thought || 'Decisão estratégica tomada.').slice(0, 120);
      return { action, thought };
    } catch {
      // fall through
    }
  }

  const lower = cleaned.toLowerCase();
  const isDefect =
    lower.includes('"defect"') ||
    lower.includes('tomar') ||
    lower.includes('trair') ||
    lower.includes('atacar');
  return {
    action: isDefect ? 'defect' : 'cooperate',
    thought: cleaned.slice(0, 100) || 'Decisão baseada no histórico.',
  };
}

function buildUserPrompt(item: AiDecisionRequestItem): string {
  const fmt = (h: Array<'cooperate' | 'defect'>) =>
    h.length === 0 ? 'nenhuma ainda' : h.map((a) => (a === 'cooperate' ? 'DIVIDIU' : 'TOMOU')).join(', ');

  if (item.scenario === 'economy-100') {
    return [
      `Cenário: Economia de trocas. Geração ${item.generation}, rodada ${item.roundIndex + 1} de ${item.totalRounds}.`,
      `Seu saldo atual: R$ ${item.myWealth.toFixed(0)} | Saldo do parceiro: R$ ${item.partnerWealth.toFixed(0)}.`,
      `Chance de ruído/erro na comunicação: ${(item.errorRate * 100).toFixed(0)}%.`,
      `Suas ações anteriores com este parceiro: ${fmt(item.myHistory)}.`,
      `Ações anteriores do parceiro: ${fmt(item.partnerHistory)}.`,
      `Escolha entre "cooperate" (negociar justo, gerando excedente mútuo) ou "defect" (tentar levar vantagem).`,
      `Responda APENAS JSON válido: {"action":"cooperate"|"defect","thought":"motivo curto em pt-BR (máx 10 palavras)"}`,
    ].join('\n');
  }

  return [
    `Cenário: Ilha da comida limitada (2 pães por montinho). Geração ${item.generation}, rodada ${item.roundIndex + 1} de ${item.totalRounds}.`,
    `Regras: dividir+dividir = ambos sobrevivem; tomar vs dividir = quem toma lucra e pode ter filhote, quem dividiu sofre; tomar+tomar = briga custosa (ambos perdem muito).`,
    `Chance de erro acidental ao tentar dividir: ${(item.errorRate * 100).toFixed(0)}%.`,
    `Suas jogadas anteriores neste encontro: ${fmt(item.myHistory)}.`,
    `Jogadas anteriores deste parceiro: ${fmt(item.partnerHistory)}.`,
    `Responda APENAS JSON válido: {"action":"cooperate"|"defect","thought":"motivo curto em pt-BR (máx 10 palavras)"}`,
  ].join('\n');
}

async function queryModelForItem(
  router: RouterConfig,
  item: AiDecisionRequestItem,
  fallbackModel: string,
): Promise<{ action: 'cooperate' | 'defect'; thought: string; model: string; usedFallback: boolean }> {
  const model = item.model || fallbackModel;
  if (!router.baseUrl || !model) {
    return {
      action: item.partnerHistory[item.partnerHistory.length - 1] === 'defect' ? 'defect' : 'cooperate',
      thought: 'Fallback local: 9Router não configurado.',
      model: model || 'local-fallback',
      usedFallback: true,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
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
        temperature: item.temperature ?? 0.4,
        max_tokens: 90,
        messages: [
          {
            role: 'system',
            content: `${item.systemPrompt}\nSempre responda exclusivamente em JSON compacto: {"action":"cooperate"|"defect","thought":"frase curta em pt-BR"}`,
          },
          { role: 'user', content: buildUserPrompt(item) },
        ],
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const rawBody = await resp.text();
    const content = extractCompletionContent(rawBody);
    const parsed = parseDecisionText(content);
    return {
      action: parsed.action,
      thought: parsed.thought,
      model,
      usedFallback: false,
    };
  } catch (err) {
    const lastThem = item.partnerHistory[item.partnerHistory.length - 1];
    return {
      action: lastThem === 'defect' ? 'defect' : 'cooperate',
      thought: `Fallback (${err instanceof Error ? err.message : 'erro'}): seguiu reciprocidade.`,
      model,
      usedFallback: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function attachMiddleware(middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) {
  let cachedModels: string[] = [];
  let cachedDefaultModel = 'cx/gpt-6-luna';
  let lastModelFetch = 0;

  async function fetchModels(router: RouterConfig): Promise<{ ok: boolean; models: string[]; defaultModel: string; error?: string }> {
    if (!router.baseUrl) {
      return { ok: false, models: [], defaultModel: '', error: 'Variáveis do 9Router ausentes no ambiente.' };
    }
    const now = Date.now();
    if (cachedModels.length > 0 && now - lastModelFetch < 60_000) {
      return { ok: true, models: cachedModels, defaultModel: cachedDefaultModel };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(`${router.baseUrl}/models`, {
        headers: router.apiKey ? { Authorization: `Bearer ${router.apiKey}` } : {},
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as { data?: Array<{ id: string }> };
      const ids = (json.data || [])
        .map((m) => m.id)
        .filter((id) => !id.includes('[1m]') && !id.includes('review'));
      cachedModels = ids;
      cachedDefaultModel =
        PREFERRED_FAST_MODELS.find((pref) => ids.includes(pref)) || ids[0] || 'cx/gpt-6-luna';
      lastModelFetch = now;
      return { ok: true, models: cachedModels, defaultModel: cachedDefaultModel };
    } catch (err) {
      return {
        ok: false,
        models: cachedModels,
        defaultModel: cachedDefaultModel,
        error: err instanceof Error ? err.message : 'Falha ao consultar 9Router',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  middlewares.use(async (req, res, next) => {
    const url = req.url || '';
    if (!url.startsWith('/api/ai/')) {
      next();
      return;
    }

    const router = resolveRouterConfig();

    if (url.startsWith('/api/ai/status') && req.method === 'GET') {
      const info = await fetchModels(router);
      sendJson(res, 200, {
        ok: info.ok,
        routerName: router.routerName,
        baseUrl: router.baseUrl ? new URL(router.baseUrl).host : '',
        defaultModel: info.defaultModel,
        models: info.models,
        error: info.error,
      });
      return;
    }

    if (url.startsWith('/api/ai/decide') && req.method === 'POST') {
      try {
        const body = await readJsonBody<{
          items?: AiDecisionRequestItem[];
          defaultModel?: string;
        }>(req);
        const items = body.items || [];
        if (items.length === 0) {
          sendJson(res, 200, { results: [] });
          return;
        }
        if (cachedModels.length === 0) {
          await fetchModels(router);
        }
        const fallbackModel = body.defaultModel || cachedDefaultModel;

        const groups = new Map<string, AiDecisionRequestItem[]>();
        for (const item of items) {
          const key = [
            item.speciesId,
            item.model || fallbackModel,
            item.roundIndex,
            item.myHistory.join(''),
            item.partnerHistory.join(''),
            item.scenario === 'economy-100' ? Math.round(item.myWealth / 50) : 'f',
          ].join('|');
          const arr = groups.get(key) || [];
          arr.push(item);
          groups.set(key, arr);
        }

        const uniqueReps = Array.from(groups.entries());
        const results: Array<{
          requestId: string;
          action: 'cooperate' | 'defect';
          thought: string;
          model: string;
          usedFallback: boolean;
        }> = [];

        const concurrency = 5;
        let idx = 0;

        async function worker() {
          while (idx < uniqueReps.length) {
            const current = idx++;
            const [, groupItems] = uniqueReps[current];
            const rep = groupItems[0];
            const ans = await queryModelForItem(router, rep, fallbackModel);
            for (const gi of groupItems) {
              results.push({
                requestId: gi.requestId,
                action: ans.action,
                thought: ans.thought,
                model: ans.model,
                usedFallback: ans.usedFallback,
              });
            }
          }
        }

        await Promise.all(Array.from({ length: Math.min(concurrency, uniqueReps.length) }, () => worker()));
        sendJson(res, 200, { results });
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Erro interno ao decidir ações IA',
        });
      }
      return;
    }

    next();
  });
}

export function aiProxyPlugin(): Plugin {
  return {
    name: 'colonia-zero-9router-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}
