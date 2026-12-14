import { describe, expect, it } from 'vitest';
import type { RunRecord, SimConfig } from './appTypes';
import { PRESETS } from './presets';
import { MAX_COMPARE, compareRow, fmtCompare, shareSeries, toggleCompare } from './runCompare';
import { appendToRun, createRunRecord } from './runHistory';
import { SimulationEngine } from './simulator';

function runFor(presetId: string, gens: number, seed = 7): RunRecord {
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const config: SimConfig = {
    presetId,
    name: preset.name,
    rules: { ...preset.rules, seed },
    species: preset.species,
    ai: { enabled: false, defaultModel: 'cc/claude-haiku-5-5' },
  };
  const eng = new SimulationEngine(config.rules, config.species);
  let rec = createRunRecord(config, eng.history[0]);
  const names = Object.fromEntries(config.species.map((s) => [s.id, s.name]));
  for (let i = 0; i < gens; i++) {
    const frame = eng.stepGenerationSync();
    rec = appendToRun(rec, frame.snapshot, frame.events, frame.snapshot.aiThoughts, names);
    if (rec.finished) break;
  }
  return rec;
}

describe('runCompare', () => {
  it('compareRow da economia: Gini sim, eleições e conversões não se aplicam', () => {
    const rec = runFor('economia-100', 12, 3);
    const row = compareRow(rec);
    expect(row.scenario).toBe('economy-100');
    expect(row.generations).toBe(rec.history[rec.history.length - 1].generation);
    expect(row.seed).toBe(3);
    expect(row.finalGini).toBeCloseTo(rec.history[rec.history.length - 1].gini);
    expect(row.elections).toBeNull();
    expect(row.coups).toBeNull();
    expect(row.conversions).toBeNull();
    expect(row.winner).not.toBeNull();
    expect(row.winner!.share).toBeGreaterThan(0);
    expect(row.winner!.share).toBeLessThanOrEqual(1);
    expect(rec.config.species.some((s) => s.id === row.winner!.id && s.color === row.winner!.color)).toBe(true);
    expect(fmtCompare.int(row.elections)).toBe('—');
  });

  it('compareRow da política conta eleições e golpes pelos eventos', () => {
    const rec = runFor('politica-democracia', 40);
    const row = compareRow(rec);
    expect(row.elections).toBe(rec.events.filter((e) => e.kind === 'election').length);
    expect(row.coups).toBe(rec.events.filter((e) => e.kind === 'coup').length);
    expect(row.finalGini).not.toBeNull();
  });

  it('compareRow do debate soma conversões e marca o primeiro consenso', () => {
    const rec = runFor('debate-polarizacao', 15);
    const sum = rec.history.reduce((a, s) => a + s.conversions, 0);
    const withEvent: RunRecord = {
      ...rec,
      aiModels: ['cc/claude-haiku-5-5', 'cc/claude-haiku-5-5'],
      events: [
        { kind: 'policy', generation: 2, text: 'x' },
        { kind: 'consensus', generation: 9, text: 'c', speciesId: rec.config.species[0].id },
        { kind: 'consensus', generation: 12, text: 'c2' },
      ],
    };
    const row = compareRow(withEvent);
    expect(row.conversions).toBe(sum);
    expect(row.resolvedAt).toBe(9);
    expect(row.finalGini).toBeNull();
    expect(row.models).toHaveLength(1);
    expect(compareRow({ ...rec, events: [] }).resolvedAt).toBeNull();
  });

  it('shareSeries normaliza a métrica principal em fatias que somam 1', () => {
    const rec = runFor('mundo-1', 30);
    const s = shareSeries(rec, 10);
    expect(s.points.length).toBeLessThanOrEqual(11);
    expect(s.points[s.points.length - 1].generation).toBe(rec.history[rec.history.length - 1].generation);
    expect(s.groups.length).toBeGreaterThan(0);
    for (const p of s.points) {
      const total = Object.values(p.shares).reduce((a, b) => a + b, 0);
      if (total > 0) expect(total).toBeCloseTo(1);
    }
  });

  it('toggleCompare liga, desliga e respeita o limite', () => {
    let ids: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e']) ids = toggleCompare(ids, id);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
    expect(ids).toHaveLength(MAX_COMPARE);
    expect(toggleCompare(ids, 'b')).toEqual(['a', 'c', 'd']);
  });
});
