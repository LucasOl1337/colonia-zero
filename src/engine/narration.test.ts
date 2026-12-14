import { describe, expect, it } from 'vitest';
import type { RunRecord, SimConfig } from './appTypes';
import { buildNarrationPrompt, narrationAt, narrationTiming, parseNarrationScript, scriptToSrt, splitCaptions } from './narration';
import { PRESETS } from './presets';
import { appendToRun, buildRunDigest, createRunRecord, getRun, listRunMetas, saveRun, updateRunMeta } from './runHistory';
import { SimulationEngine } from './simulator';

function runFor(presetId: string, gens: number): RunRecord {
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const config: SimConfig = {
    presetId,
    name: preset.name,
    rules: { ...preset.rules, seed: 5 },
    species: preset.species,
    ai: { enabled: false, defaultModel: 'cc/claude-haiku-5-5' },
  };
  const eng = new SimulationEngine(config.rules, config.species);
  let rec = createRunRecord(config, eng.history[0]);
  const names = Object.fromEntries(config.species.map((s) => [s.id, s.name]));
  for (let i = 0; i < gens; i++) {
    const f = eng.stepGenerationSync();
    rec = appendToRun(rec, f.snapshot, f.events, f.snapshot.aiThoughts, names);
    if (rec.finished) break;
  }
  return rec;
}

describe('roteiro com IA', () => {
  it('o digest é compacto: até 30 pontos, 40 marcos e 12 falas', () => {
    const rec = runFor('politica-democracia', 150);
    const d = buildRunDigest(rec);
    expect(d.series.length).toBeLessThanOrEqual(30);
    expect(d.series[d.series.length - 1].g).toBe(rec.generations);
    expect(d.milestones.length).toBeLessThanOrEqual(40);
    expect(d.quotes.length).toBeLessThanOrEqual(12);
    expect(d.groups.length).toBeGreaterThan(1);
    expect(JSON.stringify(d).length).toBeLessThan(20_000);
    const { user, spg } = buildNarrationPrompt(d, 'documentario', 1.85);
    expect(spg).toBeGreaterThan(0);
    expect(user).toContain(d.groups[0].name);
  });

  it('ajusta o ritmo para caber no estilo', () => {
    const d = buildRunDigest(runFor('mundo-2', 200));
    const span = d.lastGeneration - d.firstGeneration;
    const short = narrationTiming(d, 'curto', 1.85);
    expect(span * short.spg).toBeGreaterThanOrEqual(44);
    expect(span * short.spg).toBeLessThanOrEqual(91);
  });

  it('lê JSON com cercas, vírgula sobrando e tempo em mm:ss', () => {
    const raw =
      'Aqui está:\n```json\n{"title":"T","hook":"H","segments":[{"t":"0:05","text":"b"},{"t":0,"text":"a"},],"description":"D","tags":["x","#y","x"]}\n```';
    const s = parseNarrationScript(raw);
    expect(s.segments.map((x) => x.t)).toEqual([0, 5]);
    expect(s.tags).toEqual(['x', 'y']);
    expect(s.title).toBe('T');
  });

  it('recupera os segmentos de uma resposta cortada e falha com erro claro sem JSON', () => {
    const cut = '{"title":"Run","hook":"Oi","segments":[{"t":0,"text":"um"},{"t":6,"text":"dois"},{"t":12,"text":"tr';
    const s = parseNarrationScript(cut);
    expect(s.segments).toHaveLength(2);
    expect(s.title).toBe('Run');
    expect(() => parseNarrationScript('Desculpe, não consigo.')).toThrow(/JSON/);
  });

  it('gera .srt em ordem, sem sobreposição', () => {
    const srt = scriptToSrt({
      segments: [
        { t: 0, text: 'Primeira fala curta.' },
        { t: 4, text: 'Uma fala bem mais longa que precisa ser quebrada em mais de uma legenda porque passa do limite de caracteres de duas linhas.' },
      ],
    });
    const cues = srt.trim().split(/\n\n/);
    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues[0]).toMatch(/^1\n00:00:00,000 --> 00:00:0\d,\d{3}\n/);
    const times = [...srt.matchAll(/(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})/g)].map((m) => [
      +m[2] * 60 + +m[3] + +m[4] / 1000,
      +m[6] * 60 + +m[7] + +m[8] / 1000,
    ]);
    for (let i = 0; i < times.length; i++) {
      expect(times[i][1]).toBeGreaterThan(times[i][0]);
      if (i > 0) expect(times[i][0]).toBeGreaterThanOrEqual(times[i - 1][1]);
    }
  });

  it('o roteiro sobrevive ao App regravar a run e o patch não desfaz gerações novas', async () => {
    const full = runFor('mundo-1', 30);
    const early = { ...full, history: full.history.slice(0, 5), generations: full.history[4].generation };
    await saveRun(early);
    await updateRunMeta(early.id, {
      script: { model: 'cc/x', createdAt: 1, title: 'T', hook: 'H', segments: [{ t: 0, text: 'a' }], description: 'D', tags: [] },
    });
    // O App grava o próprio objeto, sem `script`.
    await saveRun(full);
    const stored = await getRun(full.id);
    expect(stored?.script?.title).toBe('T');
    expect(stored?.history).toHaveLength(full.history.length);
    // Patch de metadado depois: só muda o título, a série nova fica.
    await updateRunMeta(full.id, { title: 'Novo título' });
    const again = await getRun(full.id);
    expect(again?.title).toBe('Novo título');
    expect(again?.history).toHaveLength(full.history.length);
    expect(again?.script?.title).toBe('T');
    const meta = (await listRunMetas()).find((m) => m.id === full.id);
    expect(meta && 'script' in meta).toBe(false);
  });
});

describe('legendas da narração', () => {
  it('divide segmentos longos em frases curtas', () => {
    const parts = splitCaptions('Primeira frase curta. ' + 'palavra '.repeat(40).trim() + '.');
    expect(parts[0]).toBe('Primeira frase curta.');
    expect(parts.every((p) => p.length <= 90)).toBe(true);
  });
  it('escolhe o trecho pelo tempo', () => {
    const segs = [{ t: 0, text: 'Começo da história. Ainda no começo.' }, { t: 10, text: 'O golpe acontece.' }];
    expect(narrationAt(segs, 0.5)).toBe('Começo da história.');
    expect(narrationAt(segs, 9)).toBe('Ainda no começo.');
    expect(narrationAt(segs, 11)).toBe('O golpe acontece.');
    expect(narrationAt(segs, 60)).toBeUndefined();
  });
});
