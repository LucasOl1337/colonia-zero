import {
  MAX_POP,
  TRAITS,
  canContinue,
  finished,
  nextId,
  phase,
  preferences,
  roundLines,
  type Game,
  type Individual,
  type Speech,
  type Table,
  type Trait,
} from '../src/engine/debate';

export function newGame(t: Table): Game {
  const { speakers, ...rules } = preferences(t);
  return {
    topic: t.topic,
    rules,
    people: speakers.map((s, id) => ({
      ...s,
      id,
      copy: 1 + speakers.slice(0, id).filter((a) => a.model === s.model).length,
      parent: null,
      streak: 0,
    })),
    order: speakers.map((_, i) => i),
    history: [],
    results: [],
    round: 1,
    calls: 0,
  };
}

// Critérios públicos, sem LLM avaliadora. Só recebem texto, nunca o nome, votos passados ou confiança.
const terms = (s: string) =>
  new Set(
    s
      .normalize('NFC')
      .toLowerCase()
      .match(/\p{L}{5,}/gu) ?? [],
  );
function overlap(a: string, b: string) {
  const other = terms(b);
  return Math.min(8, [...terms(a)].filter((t) => other.has(t)).length);
}
// Uma menção a “Claude Sonnet 5.5 #1”, por exemplo, não é evidência numérica.
function blind(text: string) {
  return text
    .replace(/\b(?:claude|sonnet|opus|gemini|hydrogen|codex|gpt|astra|grok|build)\b(?:[ -]*\d+(?:\.\d+)*)?/giu, ' ')
    .replace(/#\d+/g, ' ');
}
export function marks(lines: Speech[], target: Speech) {
  const count = (pattern: RegExp) => lines.filter((l) => pattern.test(blind(l.fala))).length;
  return [
    overlap(blind(lines[1].fala), blind(target.fala)),
    count(/\b(porque|pois|portanto|logo|assim|então|por isso|já que|por causa|devido|afinal|como resultado)\b/iu),
    count(/\d|\b(exemplo|imagine|pense|suponha|caso|digamos|hipótese|se)\b/iu),
    count(/\b(mas|porém|embora|contudo|ainda assim|apesar|entretanto|só que|em vez|por outro lado|mesmo que)\b/iu),
    overlap(blind(lines[2].posicao), blind(lines[2].fala)),
  ];
}
function uniqueMax(values: number[]) {
  const top = Math.max(...values);
  return top > 0 && values.indexOf(top) === values.lastIndexOf(top) ? values.indexOf(top) : null;
}
export function offspring(parent: Individual, g: Game, random: () => number): Individual {
  const { traits, inherit, mutation } = g.rules;
  let trait: Trait = traits && inherit ? parent.trait : 'Neutro';
  if (traits && mutation > 0 && random() * 100 < mutation) {
    const alternatives = TRAITS.filter((t) => t !== trait);
    trait = alternatives[Math.floor(random() * alternatives.length)];
  }
  return {
    id: g.people.length,
    model: parent.model,
    copy: 1 + g.people.filter((a) => a.model === parent.model).length,
    trait,
    parent: parent.id,
    streak: 0,
  };
}
export function record(g: Game, speech: Speech, random = Math.random) {
  if (finished(g)) throw Error('Debate encerrado');
  const n = g.order.length;
  g.history.push({ ...speech, round: g.round, who: nextId(g), phase: phase(roundLines(g).length, n) });
  if (!g.rules.evolution || !finished(g)) return;
  const lines = roundLines(g);
  // Cada réplica responde à abertura da cadeira anterior, também na virada da mesa.
  const scores = g.people.map((a) =>
    marks(
      lines.filter((l) => l.who === a.id),
      lines[(g.order.indexOf(a.id) + n - 1) % n],
    ).slice(0, g.rules.observers),
  );
  const votes = Array.from({ length: g.rules.observers }, (_, i) => uniqueMax(scores.map((s) => s[i])));
  const support = g.people.map((a) => votes.filter((v) => v === a.id).length);
  const winner = uniqueMax(support);
  for (const a of g.people) a.streak = a.id === winner ? a.streak + 1 : 0;
  const run = winner === null ? 0 : g.people[winner].streak;
  let birth: number | null = null;
  if (winner !== null && run >= g.rules.wins && g.people.length < MAX_POP) {
    const parent = g.people[winner];
    const child = offspring(parent, g, random);
    g.people.push(child);
    birth = child.id;
    parent.streak = 0;
  }
  g.results.push({ order: [...g.order], scores, votes, support, winner, run, birth, population: g.people.length });
}
export function nextRound(g: Game) {
  if (!canContinue(g)) throw Error('Limite da partida');
  const birth = g.results.at(-1)?.birth;
  // Novos indivíduos ganham cadeira imediatamente. A ordem gira a cada debate.
  g.order = [...g.order.slice(1), g.order[0]];
  if (birth != null) g.order.unshift(birth);
  g.round++;
}
