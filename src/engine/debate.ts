export const LOCAL_GROK = 'grok/grok-4.7-build';
export const MODELS = [
  { id: 'cc/claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic' },
  { id: 'cc/claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic' },
  { id: 'gemini/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider: 'Google' },
  { id: 'cx/gpt-6.2-sol', label: 'Codex · GPT 6.2 Sol', provider: 'OpenAI' },
  { id: 'cx/gpt-6.3-astra', label: 'Codex · GPT 6.3 Astra', provider: 'OpenAI' },
  { id: 'xai/grok-4.7', label: 'Grok 4.7', provider: 'xAI' },
  { id: LOCAL_GROK, label: 'Grok 4.7 Build', provider: 'xAI · PC' },
  { id: 'cc/claude-sonnet-5', label: 'Claude Sonnet 5', provider: 'Anthropic' },
];
export const PHASES = ['Abertura', 'Réplica', 'Síntese'];
export const TRAITS = ['Neutro', 'Aberto', 'Resistente'] as const;
export type Trait = (typeof TRAITS)[number];
export const MAX_POP = 5,
  MAX_CALLS = 45,
  MAX_ROUNDS = 5;
export type Settings = {
  evolution: boolean;
  wins: number;
  observers: number;
  traits: boolean;
  inherit: boolean;
  mutation: number;
};
export type Speaker = { model: string; trait: Trait };
export type Table = Settings & { topic: string; speakers: Speaker[] };
export const neutral: Settings = {
  evolution: false,
  wins: 2,
  observers: 3,
  traits: false,
  inherit: false,
  mutation: 0,
};
export type Individual = Speaker & { id: number; copy: number; parent: number | null; streak: number };
export type Speech = { fala: string; posicao: string; confianca: number };
export type Line = Speech & { who: number; phase: string; round: number };
export type Result = {
  order: number[];
  votes: (number | null)[];
  scores: number[][];
  winner: number | null;
  run: number;
  birth: number | null;
  support: number[];
  population: number;
};
export type Game = {
  topic: string;
  rules: Settings;
  people: Individual[];
  history: Line[];
  results: Result[];
  order: number[];
  round: number;
  calls: number;
};
export type Catalog = {
  locked: boolean;
  available: string[];
  remaining?: number;
  verified?: string[];
  failed?: string[];
};
export const modelInfo = (id: string) => MODELS.find((m) => m.id === id);
export const label = (a: Individual) => `${modelInfo(a.model)!.label} #${a.copy}`;
export const roundSize = (g: Game) => g.order.length * PHASES.length;
export const roundLines = (g: Game) => g.history.filter((h) => h.round === g.round);
export const finished = (g: Game) => roundLines(g).length === roundSize(g);
export const canContinue = (g: Game) =>
  g.rules.evolution && finished(g) && g.round < MAX_ROUNDS && g.calls + g.people.length * PHASES.length <= MAX_CALLS;
export const nextId = (g: Game) => g.order[roundLines(g).length % g.order.length];
export const phase = (index: number, count: number) => PHASES[Math.floor(index / count)];
export function validTable(t: Table): boolean {
  return (
    !!t &&
    typeof t.topic === 'string' &&
    t.topic.trim().length >= 5 &&
    t.topic.length <= 300 &&
    Array.isArray(t.speakers) &&
    t.speakers.length >= 2 &&
    t.speakers.length <= 4 &&
    t.speakers.every((a) => a && !!modelInfo(a.model) && TRAITS.includes(a.trait)) &&
    [t.evolution, t.traits, t.inherit].every((v) => typeof v === 'boolean') &&
    [1, 2, 3].includes(t.wins) &&
    [1, 2, 3, 4, 5].includes(t.observers) &&
    [0, 10, 25, 50, 100].includes(t.mutation)
  );
}
// Os únicos dados persistidos de configuração são opções da lista, nunca nomes, falas ou instruções.
export function preferences(t: Table) {
  const { evolution, wins, observers, traits, inherit, mutation } = t;
  return {
    evolution,
    wins,
    observers,
    traits,
    inherit: traits && inherit,
    mutation: traits ? mutation : 0,
    speakers: t.speakers.map(({ model, trait }): Speaker => ({ model, trait: traits ? trait : 'Neutro' })),
  };
}
export function restorePrefs(raw: string | null) {
  try {
    const t = { ...JSON.parse(raw || '{}'), topic: 'Tema válido' };
    if (validTable(t)) return preferences(t);
  } catch {
    /* configuração incompatível */
  }
  return { ...neutral, speakers: MODELS.slice(0, 2).map((m): Speaker => ({ model: m.id, trait: 'Neutro' })) };
}
export const CRITERIA = [
  'Réplica: termos distintos retomados da fala respondida (5+ letras, até 8).',
  'Justificativa: falas com porque, pois, portanto, logo, assim, então, por isso, já que, por causa, devido, afinal ou como resultado.',
  'Exemplo: falas com dígito, exemplo, imagine, pense, suponha, caso, digamos, hipótese ou se.',
  'Ressalva: falas com mas, porém, embora, contudo, ainda assim, apesar, entretanto, só que, em vez, por outro lado ou mesmo que.',
  'Síntese: termos da posição final também presentes na explicação (5+ letras, até 8).',
];
