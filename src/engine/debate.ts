export const MODELS = [
  { id: 'cc/claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic' },
  { id: 'cc/claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic' },
  { id: 'cc/claude-sonnet-5', label: 'Claude Sonnet 5', provider: 'Anthropic' },
];
export const STYLES = ['Analítico', 'Prático', 'Socrático', 'Conciliador'];
export const PHASES = ['Abertura', 'Réplica', 'Síntese'];
export type Speaker = { name: string; model: string; style: string };
export type Table = { topic: string; speakers: Speaker[] };
export type Speech = { fala: string; posicao: string; confianca: number };
export type Catalog = { locked: boolean; available: string[]; remaining?: number };
export const modelInfo = (id: string) => MODELS.find((m) => m.id === id);
export const phase = (index: number, count: number) => PHASES[Math.floor(index / count)];
export const validName = (s: unknown): s is string =>
  typeof s === 'string' && /^[\p{L}\p{M}\d .'-]{1,20}$/u.test(s) && !!s.trim();

export function validTable(t: Table): boolean {
  if (
    !t ||
    typeof t.topic !== 'string' ||
    t.topic.trim().length < 5 ||
    t.topic.length > 300 ||
    !Array.isArray(t.speakers)
  )
    return false;
  const group = t.speakers;
  return (
    group.length >= 2 &&
    group.length <= 4 &&
    group.every((a) => a && validName(a.name) && STYLES.includes(a.style) && !!modelInfo(a.model)) &&
    new Set(group.map((a) => a.name.trim().toLowerCase())).size === group.length
  );
}
