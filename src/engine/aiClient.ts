import type { AiBatchMeta, AiStatus, AiTestResult } from './aiModels';
import type { NarrationResult, NarrationStyle, RunDigest } from './narration';
import type { AiDecisionRequestItem, AiDecisionResult } from './types';

export const OFFLINE_AI_STATUS: AiStatus = {
  ok: false,
  routerId: '',
  routers: [],
  channels: [],
  models: [],
  defaultModel: '',
  familyDefaults: {},
};

// Na versão pública (colonia.symbiose.si) não há proxy de IA: o status volta ok:false
// e os grupos de IA decidem pela regra local, sem chamar /api/ai/decide.
let aiAvailable = true;

export async function fetchAiStatus(routerId?: string): Promise<AiStatus> {
  try {
    const resp = await fetch(`/api/ai/status${routerId ? `?router=${encodeURIComponent(routerId)}` : ''}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const raw = (await resp.json()) as Partial<AiStatus>;
    const status: AiStatus = {
      ...OFFLINE_AI_STATUS,
      ...raw,
      routers: Array.isArray(raw.routers) ? raw.routers : [],
      channels: Array.isArray(raw.channels) ? raw.channels : [],
      models: Array.isArray(raw.models) ? raw.models : [],
      familyDefaults: raw.familyDefaults ?? {},
    };
    aiAvailable = Boolean(status.ok);
    return status;
  } catch (err) {
    aiAvailable = false;
    return { ...OFFLINE_AI_STATUS, error: err instanceof Error ? err.message : 'Sem conexão' };
  }
}

export async function requestAiDecisions(
  items: AiDecisionRequestItem[],
  defaultModel: string,
  routerId?: string,
): Promise<{ results: AiDecisionResult[]; meta?: AiBatchMeta }> {
  if (!aiAvailable) return { results: [] };
  const resp = await fetch('/api/ai/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, defaultModel, router: routerId || undefined }),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { results?: AiDecisionResult[]; meta?: AiBatchMeta };
  return { results: data.results || [], meta: data.meta };
}

export async function testAiModel(model: string, routerId?: string): Promise<AiTestResult> {
  try {
    const resp = await fetch('/api/ai/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, router: routerId || undefined }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as AiTestResult;
  } catch (err) {
    return { ok: false, model, ms: 0, error: err instanceof Error ? err.message : 'Sem conexão' };
  }
}

/**
 * Pede ao servidor um roteiro narrado para a run. Manda só o resumo compacto (buildRunDigest),
 * nunca a run inteira; as chaves dos modelos ficam no servidor.
 */
export async function requestNarration(
  run: RunDigest,
  opts: { model?: string; style?: NarrationStyle; secondsPerGeneration?: number; routerId?: string } = {},
): Promise<NarrationResult> {
  const model = opts.model ?? '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100_000);
  try {
    const resp = await fetch('/api/ai/narrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        run,
        model: model || undefined,
        style: opts.style,
        secondsPerGeneration: opts.secondsPerGeneration,
        router: opts.routerId || undefined,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as NarrationResult;
  } catch (err) {
    const msg = err instanceof Error ? (err.name === 'AbortError' ? 'tempo esgotado' : err.message) : 'Sem conexão';
    return { ok: false, model, ms: 0, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
