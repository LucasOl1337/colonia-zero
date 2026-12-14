/** Famílias de modelo oferecidas no app. Usado pelo servidor (catálogo) e pela interface. */
export type AiFamily = 'codex' | 'claude' | 'gemini' | 'grok' | 'outros';

/** Por onde a chamada sai: roteador HTTP, sessão ACP do agy ou a CLI do Grok. */
export type AiChannelId = 'router' | 'agy' | 'grok';

export interface AiModelInfo {
  id: string;
  label: string;
  family: AiFamily;
  channel: AiChannelId;
  /** Rota testada e indicada para a família. */
  recommended?: boolean;
  /** Aviso curto sobre a rota (por exemplo, sem credencial no roteador). */
  note?: string;
}

export const AI_FAMILY_INFO: Record<AiFamily, { label: string; color: string; hint: string }> = {
  codex: { label: 'Codex (GPT)', color: '#10A37F', hint: 'OpenAI, pelo 9Router' },
  claude: { label: 'Claude', color: '#D97757', hint: 'Anthropic, pelo 9Router' },
  gemini: { label: 'Gemini', color: '#4285F4', hint: 'Google, pelo ACP do agy' },
  grok: { label: 'Grok', color: '#374151', hint: 'xAI, pela CLI do Grok' },
  outros: { label: 'Outros', color: '#64748B', hint: 'Demais modelos do 9Router' },
};

export const AI_FAMILY_ORDER: AiFamily[] = ['codex', 'claude', 'gemini', 'grok', 'outros'];

/** Modelo padrão de cada família: rápido o bastante para decidir várias vezes por geração. */
export const AI_FAMILY_DEFAULT_MODEL: Record<Exclude<AiFamily, 'outros'>, string> = {
  codex: 'cx/gpt-6-luna',
  claude: 'cc/claude-haiku-5-5',
  gemini: 'agy/gemini-4-hydrogen-low',
  grok: 'grok/grok-4.7-build-fast',
};

export function channelOfModel(id: string): AiChannelId {
  if (id.startsWith('agy/')) return 'agy';
  if (id.startsWith('grok/')) return 'grok';
  return 'router';
}

export function familyOfModel(id: string): AiFamily {
  const lower = id.toLowerCase();
  if (lower.startsWith('grok/') || lower.startsWith('xai/') || lower.includes('grok')) return 'grok';
  if (lower.startsWith('cc/') || lower.includes('claude')) return 'claude';
  if (lower.startsWith('gemini/') || lower.includes('gemini') || lower.includes('gemma')) return 'gemini';
  if (lower.startsWith('cx/') || lower.includes('gpt') || lower.includes('codex')) return 'codex';
  return 'outros';
}

export interface AiChannelStatus {
  id: AiChannelId;
  label: string;
  ok: boolean;
  detail: string;
}

/** Resposta de /api/ai/status: o que está disponível agora e por qual rota. */
export interface AiStatus {
  ok: boolean;
  routerId: string;
  routers: Array<{ id: string; name: string; host: string }>;
  channels: AiChannelStatus[];
  models: AiModelInfo[];
  defaultModel: string;
  familyDefaults: Partial<Record<AiFamily, string>>;
  error?: string;
}

/** Resposta de /api/ai/test para um modelo. */
export interface AiTestResult {
  ok: boolean;
  model: string;
  ms: number;
  say?: string;
  error?: string;
}

/** Resumo de uma leva de decisões, para a interface mostrar o custo de cada rodada. */
export interface AiBatchMeta {
  situations: number;
  unique: number;
  calls: number;
  failed: number;
  /** Situações respondidas pelo cache (sem chamar o modelo). */
  cached?: number;
  ms: number;
}

/** Modelo rápido indicado (~1,5 s por leva no 9Router): bom para testar cenários de IA sem esperar. */
export const FAST_AI_MODEL = 'cx/gpt-6-luna';
export const FAST_AI_MODEL_FALLBACKS = ['cc/claude-haiku-5-5', 'oc/deepseek-v4.1-flash-free', 'gemini/gemini-3.5-flash-lite'];
