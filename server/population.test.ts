import { it, expect, describe } from 'vitest';
import { newGame, record, nextRound, offspring, marks } from './population';
import { extractCompletionContent } from './aiChannels';
import { prompt } from './debate';
import {
  label,
  neutral,
  MODELS,
  restorePrefs,
  preferences,
  validTable,
  nextId,
  canContinue,
  MAX_CALLS,
  MAX_ROUNDS,
  MAX_POP,
  finished,
  type Game,
  type Table,
} from '../src/engine/debate';
const t: Table = {
  ...neutral,
  topic: 'Deveria haver mais parques?',
  evolution: true,
  speakers: MODELS.slice(0, 2).map((m) => ({ model: m.id, trait: 'Neutro' })),
};
const base = { fala: 'Parques oferecem descanso perto das escolas.', posicao: 'Parques para todos', confianca: 62 };
const strong = {
  ...base,
  fala: 'Parques oferecem descanso, porque há espaço perto das escolas. Por exemplo, em 3 bairros.',
};
function complete(g: Game, winner: number | null) {
  while (!finished(g)) {
    g.calls++;
    record(g, nextId(g) === winner ? strong : base);
  }
}
describe('população evolutiva', () => {
  it('não aceita personas persistidas; cópias numeradas, aberturas equivalentes sem história alheia', () => {
    const legacy = {
      ...t,
      speakers: t.speakers.map((s) => ({
        ...s,
        model: MODELS[0].id,
        name: 'inventado',
        style: 'personagem',
        trait: 'Resistente' as const,
      })),
    };
    const clean = restorePrefs(JSON.stringify(legacy));
    expect(JSON.stringify(clean)).not.toMatch(/inventado|personagem|Resistente/);
    const g = newGame(legacy);
    expect(label(g.people[1])).toBe('Claude Sonnet 5.5 #2');
    const a = prompt(g);
    record(g, strong);
    const b = prompt(g);
    expect(a.system).toEqual(b.system);
    expect(b.user).not.toContain(strong.fala);
    expect(a.system).not.toMatch(/Estilo:|Resistente|especial abertura/);
    expect(JSON.stringify(g)).not.toMatch(/inventado|personagem/);
    expect(restorePrefs('incompatível').traits).toBe(false);
    expect(restorePrefs(JSON.stringify(preferences(t)))).toEqual(preferences(t));
  });
  it('só pontua debates completos e não usa marca, ordem ou confiança para desempatar', () => {
    const g = newGame(t);
    record(g, { ...base, confianca: 100 });
    expect(g.results).toEqual([]);
    expect(() => nextRound(g)).toThrow();
    complete(g, null);
    expect(g.results[0].winner).toBeNull();
    expect(g.results[0].votes).toEqual([null, null, null]);
    for (const reverse of [false, true]) {
      const h = newGame(t);
      if (reverse) h.order.reverse();
      complete(h, 1);
      expect(h.results[0].support).toEqual([0, 2]);
      expect(h.results[0].votes).toEqual([null, 1, 1]);
      expect(h.people[1].streak).toBe(1);
    }
  });
  it('duas vitórias seguidas: descendente fala, não herda a memória e o pai relembra seis falas', () => {
    const g = newGame(t);
    complete(g, 0);
    nextRound(g);
    expect(JSON.parse(prompt(g).user).memoria.map((l: { who: number }) => l.who)).toEqual([1, 1, 1]);
    complete(g, 0);
    expect(g.people.length).toEqual(3);
    expect(g.people[0].streak).toBe(0);
    expect(g.people[2]).toMatchObject({ parent: 0, model: t.speakers[0].model, copy: 2 });
    expect(g.results[1].run).toBe(2);
    nextRound(g);
    expect(nextId(g)).toEqual(2);
    expect(JSON.parse(prompt(g).user).memoria).toEqual([]);
    record(g, base);
    record(g, base);
    expect(JSON.parse(prompt(g).user).memoria).toHaveLength(6);
    complete(g, 2);
    expect(g.history.filter((l) => l.who === 2)).toHaveLength(3);
    nextRound(g);
    expect(JSON.parse(prompt(g).user).memoria).toHaveLength(6);
    expect(JSON.parse(prompt(newGame(t)).user).memoria).toEqual([]);
  });
  it('derrota ou empate interrompe a sequência; vitória isolada não multiplica', () => {
    for (const interruption of [1, null]) {
      const g = newGame(t);
      complete(g, 0);
      nextRound(g);
      complete(g, interruption);
      nextRound(g);
      complete(g, 0);
      expect(g.people.length).toBe(2);
      expect(g.people[0].streak).toBe(1);
    }
  });
  it('não pontua o número ou a marca do modelo como argumento', () => {
    const namesOnly = { ...base, fala: 'Claude Sonnet 5.5 #1, Grok 4.7 Build #2, Gemini 4 Hydrogen e Codex GPT 6.2.' };
    expect(marks([namesOnly, namesOnly, namesOnly], namesOnly)).toEqual([0, 0, 0, 0, 0]);
  });
  it('empate com votos positivos não desempata pela ordem', () => {
    const g = newGame({ ...t, observers: 3 });
    while (!finished(g))
      record(g, { ...base, fala: base.fala + (nextId(g) === 0 ? ' Porque importa.' : ' Por exemplo: 2.') });
    expect(g.results[0].support).toEqual([1, 1]);
    expect(g.results[0].winner).toBeNull();
  });
  it('fenótipos opcionais, herança independente, mutação na chance certa', () => {
    const g = newGame({ ...t, traits: true, inherit: true, mutation: 25 });
    g.people[0].trait = 'Resistente';
    expect(prompt(g).system).toContain('Exija evidências');
    const child = (r: number) => offspring(g.people[0], g, () => r).trait;
    expect(child(0.25)).toBe('Resistente');
    expect(child(0.24)).not.toBe('Resistente');
    g.rules.mutation = 0;
    expect(child(0)).toBe('Resistente');
    g.rules.inherit = false;
    expect(child(0)).toBe('Neutro');
    g.rules.mutation = 100;
    expect(child(0.99)).toBe('Resistente');
    g.rules.traits = false;
    expect(child(0.99)).toBe('Neutro');
  });
  it('impõe limites de mesa, modo simples, chamadas e rodadas', () => {
    const simple = newGame({ ...t, evolution: false });
    complete(simple, 0);
    expect(simple.results).toHaveLength(0);
    expect(canContinue(simple)).toBe(false);
    expect(() => record(simple, base)).toThrow();
    const g = newGame({ ...t, wins: 1 });
    complete(g, 1);
    while (canContinue(g)) {
      nextRound(g);
      complete(g, 1);
    }
    expect(g.people.length).toBe(MAX_POP);
    expect(g.calls).toBeLessThanOrEqual(MAX_CALLS);
    expect(() => nextRound(g)).toThrow();
    const h = newGame(t);
    complete(h, null);
    while (canContinue(h)) {
      nextRound(h);
      complete(h, null);
    }
    expect(h.round).toBe(MAX_ROUNDS);
    for (const extra of [{ wins: 0 }, { observers: 6 }, { mutation: 101 }, { traits: 'sim' }])
      expect(validTable({ ...t, ...extra } as Table)).toBe(false);
  });
  it('recusa modelo trocado ou sem confirmação em JSON e SSE', () => {
    const content = { choices: [{ message: { content: 'fala' } }] };
    const expected = MODELS[0].id;
    for (const prefix of ['', 'data: ']) {
      for (const model of [undefined, MODELS[1].id])
        expect(() => extractCompletionContent(prefix + JSON.stringify({ ...content, model }), expected)).toThrow();
      expect(
        extractCompletionContent(prefix + JSON.stringify({ ...content, model: expected.split('/')[1] }), expected),
      ).toBe('fala');
    }
  });
});
