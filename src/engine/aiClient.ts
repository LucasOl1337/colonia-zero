import type { AiDecisionRequestItem, AiDecisionResult } from './types';

export interface AiRouterStatus {
  ok: boolean;
  routerName: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  error?: string;
}

// Na versão pública (colonia.symbiose.si) não há proxy pro 9Router: o status volta ok:false
// e as espécies IA decidem pela heurística local, sem chamar /api/ai/decide.
let routerAvailable = true;

export async function fetchAiRouterStatus(): Promise<AiRouterStatus> {
  try {
    const resp = await fetch('/api/ai/status');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const status = (await resp.json()) as AiRouterStatus;
    routerAvailable = Boolean(status.ok);
    return status;
  } catch (err) {
    routerAvailable = false;
    return {
      ok: false,
      routerName: 'Indisponível',
      baseUrl: '',
      defaultModel: '',
      models: [],
      error: err instanceof Error ? err.message : 'Sem conexão',
    };
  }
}

export async function requestAiDecisions(
  items: AiDecisionRequestItem[],
  defaultModel: string,
): Promise<AiDecisionResult[]> {
  if (!routerAvailable) return [];
  const resp = await fetch('/api/ai/decide', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, defaultModel }),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as { results: AiDecisionResult[] };
  return data.results || [];
}
