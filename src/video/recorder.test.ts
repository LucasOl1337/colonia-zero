import { describe, expect, it } from 'vitest';
import type { VideoOverlayState } from '../engine/appTypes';
import { storyEnded, thumbnailHook } from './recorder';

function overlay(patch: Partial<VideoOverlayState>): VideoOverlayState {
  return {
    title: 'Teste',
    subtitle: '',
    scenario: 'food-dilemma',
    genLabel: 'Geração',
    generation: 40,
    groups: [
      { id: 'a', name: 'Pombos Pacíficos', color: '#16a34a', count: 30, value: 30, valueLabel: '30' },
      { id: 'b', name: 'Falcões', color: '#dc2626', count: 10, value: 10, valueLabel: '10' },
    ],
    series: [],
    events: [],
    ...patch,
  };
}

describe('capa e fim de episódio', () => {
  it('thumbnailHook resume a run em poucas palavras', () => {
    expect(thumbnailHook(overlay({}))).toBe('POMBOS PACÍFICOS VENCEU?');
    expect(thumbnailHook(overlay({ events: [{ kind: 'coup', generation: 39, text: 'Golpe!' }] }))).toBe('GOLPE!');
    expect(
      thumbnailHook(overlay({ scenario: 'territory', events: [{ kind: 'domination', generation: 40, text: 'x', speciesId: 'b' }] })),
    ).toBe('FALCÕES DOMINOU TUDO');
    expect(thumbnailHook(overlay({ scenario: 'debate', events: [{ kind: 'consensus', generation: 40, text: 'x' }] }))).toBe('CONSENSO?');
    expect(thumbnailHook(overlay({ scenario: 'politics', governmentLine: 'Democracia · no poder: Liberais #12 · aprovação 60%' }))).toBe(
      'LIBERAIS NO PODER',
    );
    expect(thumbnailHook(overlay({ groups: [] }))).toBe('TODOS MORRERAM');
    for (const hook of [thumbnailHook(overlay({})), thumbnailHook(null)]) {
      const words = hook.split(' ').length;
      expect(words).toBeGreaterThanOrEqual(2);
      expect(words).toBeLessThanOrEqual(4);
    }
  });

  it('storyEnded só reconhece domínio/consenso recentes ou extinção', () => {
    expect(storyEnded(overlay({}))).toBe(false);
    expect(storyEnded(overlay({ events: [{ kind: 'domination', generation: 40, text: 'x' }] }))).toBe(true);
    expect(storyEnded(overlay({ events: [{ kind: 'domination', generation: 10, text: 'x' }] }))).toBe(false);
    expect(storyEnded(overlay({ groups: [] }))).toBe(true);
    expect(storyEnded(null)).toBe(false);
  });
});
