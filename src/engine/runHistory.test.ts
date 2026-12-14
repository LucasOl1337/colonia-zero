import { describe, expect, it } from 'vitest';
import type { RunRecord, SimConfig } from './appTypes';
import { PRESETS } from './presets';
import {
  appendToRun,
  attachVideoToRun,
  createRunRecord,
  deleteRun,
  getRun,
  listRunMetas,
  listRuns,
  mergeVideos,
  runMilestones,
  runToCsv,
  runToJson,
  saveRun,
  summarizeRun,
  updateRunMeta,
  youtubePackage,
} from './runHistory';
import { SimulationEngine } from './simulator';

function configFor(presetId: string, seed = 7): SimConfig {
  const preset = PRESETS.find((p) => p.id === presetId)!;
  return {
    presetId,
    name: preset.name,
    rules: { ...preset.rules, seed },
    species: preset.species,
    ai: { enabled: false, defaultModel: 'cc/claude-haiku-5-5' },
  };
}

function runFor(presetId: string, gens: number, seed = 7): RunRecord {
  const config = configFor(presetId, seed);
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

describe('runHistory', () => {
  it('appendToRun grava a série sem pensamentos, sem duplicar gerações e é pura', () => {
    const config = configFor('mundo-2');
    const eng = new SimulationEngine(config.rules, config.species);
    const rec0 = createRunRecord(config, eng.history[0]);
    expect(rec0.history).toHaveLength(1);
    const frame = eng.stepGenerationSync();
    const rec1 = appendToRun(rec0, frame.snapshot, frame.events, [], {});
    expect(rec0.history).toHaveLength(1); // original intacto
    expect(rec1.history).toHaveLength(2);
    expect('aiThoughts' in rec1.history[1]).toBe(false);
    expect(rec1.generations).toBe(frame.snapshot.generation);
    // Mesma geração de novo: substitui em vez de acrescentar.
    const rec2 = appendToRun(rec1, frame.snapshot, frame.events, [], {});
    expect(rec2.history).toHaveLength(2);
    expect(rec2.summary.length).toBeGreaterThan(10);
  });

  it('limita pensamentos a 300, coleta modelos e marca fim no domínio', () => {
    const config = configFor('dominio-imperios', 3);
    const eng = new SimulationEngine(config.rules, config.species);
    let rec = createRunRecord(config, eng.history[0]);
    const frame = eng.stepGenerationSync();
    const thoughts = Array.from({ length: 350 }, (_, i) => ({
      id: `t${i}`,
      generation: 1,
      round: 0,
      agentId: i,
      speciesId: config.species[0].id,
      speciesName: config.species[0].name,
      partnerSpeciesName: config.species[1].name,
      choiceLabel: 'Atacou',
      kind: 'move' as const,
      thought: `Vou atacar porque o rival está fraco (${i}).`,
      model: i % 2 ? 'cc/claude-haiku-5-5' : 'agy/gemini-4-hydrogen-low',
    }));
    rec = appendToRun(rec, frame.snapshot, [], thoughts, { [config.species[0].id]: 'Império Novo' });
    expect(rec.thoughts).toHaveLength(300);
    expect(rec.thoughts[rec.thoughts.length - 1].id).toBe('t349');
    expect(rec.aiModels).toEqual(expect.arrayContaining(['cc/claude-haiku-5-5', 'agy/gemini-4-hydrogen-low']));
    expect(rec.config.species[0].name).toBe('Império Novo');
    expect(rec.finished).toBe(false);
    const dominated = appendToRun(rec, { ...frame.snapshot, generation: 2, dominantSpeciesId: config.species[0].id }, [], [], {});
    expect(dominated.finished).toBe(true);
    expect(summarizeRun(dominated)).toMatch(/Domínio total de Império Novo após 2 ciclos/);
  });

  it('summarizeRun descreve cada cenário em português', () => {
    expect(summarizeRun(runFor('mundo-1', 40))).toMatch(/após \d+ gerações/);
    expect(summarizeRun(runFor('economia-100', 20))).toMatch(/^Riqueza após 20 rodadas: \d+% com .+; Gini/);
    expect(summarizeRun(runFor('debate-polarizacao', 15))).toMatch(/consenso/i);
    expect(summarizeRun(runFor('politica-democracia', 20))).toMatch(/Democracia/);
  });

  it('runToCsv tem uma linha por geração e colunas por grupo', () => {
    const rec = runFor('economia-100', 12);
    const csv = runToCsv(rec).trim().split('\n');
    expect(csv).toHaveLength(rec.history.length + 1);
    const header = csv[0].split(',');
    for (const s of rec.config.species) {
      expect(header).toContain(`membros_${s.name}`);
      expect(header).toContain(`riqueza_${s.name}`);
    }
    expect(csv[1].split(',')).toHaveLength(header.length);
    expect(JSON.parse(runToJson(rec)).run.id).toBe(rec.id);
  });

  it('youtubePackage gera título curto, descrição e capítulos válidos', () => {
    const rec = runFor('politica-democracia', 60);
    const pkg = youtubePackage(rec, 2);
    expect(pkg.title.length).toBeLessThanOrEqual(90);
    expect(pkg.title.length).toBeGreaterThan(10);
    expect(pkg.description).toContain('CONFIGURAÇÃO');
    expect(pkg.description).toContain(rec.config.species[0].name);
    const lines = pkg.chapters.split('\n');
    expect(lines[0]).toMatch(/^0:00 /);
    const secs = lines.map((l) => {
      const [m, s] = l.split(' ')[0].split(':').map(Number);
      return m * 60 + s;
    });
    for (let i = 1; i < secs.length; i++) expect(secs[i] - secs[i - 1]).toBeGreaterThanOrEqual(10);
    expect(pkg.tags).toContain('Colônia Zero');
    expect(pkg.tags.join(',').length).toBeLessThanOrEqual(500);
    expect(runMilestones(rec).some((m) => m.kind === 'election')).toBe(true);
  });

  it('persiste na memória quando não há IndexedDB', async () => {
    const rec = runFor('mundo-2', 5);
    await saveRun(rec);
    await updateRunMeta(rec.id, { starred: true, title: 'Minha run' });
    // O App grava de novo com o objeto antigo: a edição do usuário continua valendo.
    await saveRun(rec);
    const got = await getRun(rec.id);
    expect(got?.starred).toBe(true);
    expect(got?.title).toBe('Minha run');
    expect((await listRuns()).some((r) => r.id === rec.id)).toBe(true);
    const metas = await listRunMetas();
    expect(metas.find((m) => m.id === rec.id)).not.toHaveProperty('history');
    await deleteRun(rec.id);
    expect(await getRun(rec.id)).toBeUndefined();
  });

  it('liga vídeos à run e o saveRun do App não apaga a lista', async () => {
    const rec = runFor('mundo-2', 4);
    // Vídeo salvo antes de o App gravar a run pela primeira vez
    const early = { path: '/v/a.webm', format: 'landscape' as const, durationMs: 60_000, createdAt: 1 };
    expect(await attachVideoToRun(rec.id, early)).toHaveLength(1);
    await saveRun(rec);
    expect((await getRun(rec.id))?.videos).toEqual([early]);
    // Depois de gravada: entra direto e sobrevive a um novo saveRun com o objeto antigo
    const late = { path: '/v/b.mp4', format: 'shorts' as const, durationMs: 30_000, createdAt: 2 };
    await attachVideoToRun(rec.id, late);
    await saveRun(rec);
    const got = await getRun(rec.id);
    expect(got?.videos?.map((v) => v.path)).toEqual(['/v/a.webm', '/v/b.mp4']);
    expect((await listRunMetas()).find((m) => m.id === rec.id)?.videos).toHaveLength(2);
    // Mesmo arquivo de novo: não duplica e guarda o mp4 que chegou depois
    await attachVideoToRun(rec.id, { ...early, mp4Path: '/v/a.mp4' });
    expect((await getRun(rec.id))?.videos).toHaveLength(2);
    expect((await getRun(rec.id))?.videos?.[0].mp4Path).toBe('/v/a.mp4');
    expect(mergeVideos(undefined, [late], [early]).map((v) => v.path)).toEqual(['/v/a.webm', '/v/b.mp4']);
    await deleteRun(rec.id);
  });
});
