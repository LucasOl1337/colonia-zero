import type { AiDecisionRequestItem, AiDecisionResult } from './types';

export interface AiRouterStatus {
  ok: boolean;
  routerName: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  error?: string;
}

export async function fetchAiRouterStatus(): Promise<AiRouterStatus> {
  try {
    const resp = await fetch('/api/ai/status');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as AiRouterStatus;
  } catch (err) {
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
