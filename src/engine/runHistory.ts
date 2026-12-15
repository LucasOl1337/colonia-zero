/**
 * Histórico de runs: grava cada simulação (configuração, série temporal, eventos e falas de IA)
 * no IndexedDB do navegador e gera os materiais de exportação (CSV, JSON, pacote do YouTube).
 *
 * Duas stores no banco `colonia-zero`:
 * - `runs`: o RunRecord completo (keyPath `id`);
 * - `runIndex`: um resumo leve de cada run (sem a série nem os pensamentos), para a lista
 *   do histórico abrir rápido mesmo com centenas de runs.
 * Sem IndexedDB (vitest, modo privado restrito) tudo cai num Map em memória.
 */
import { AI_FAMILY_INFO, familyOfModel } from './aiModels';
import type { RunRecord, SimConfig, StoredSnapshot } from './appTypes';
import type { RunDigest } from './narration';
import { REGIME_INFO, SCENARIO_INFO, describePlatform, usesWealth } from './scenarios';
import type {
  AiThoughtLog,
  BehaviorKind,
  GenerationSnapshot,
  ScenarioId,
  SpeciesConfig,
  WorldEvent,
  WorldEventKind,
} from './types';

// ---------------------------------------------------------------------------
// Constantes e utilidades
// ---------------------------------------------------------------------------

const DB_NAME = 'colonia-zero';
const DB_VERSION = 1;
const STORE_RUNS = 'runs';
const STORE_INDEX = 'runIndex';
const MAX_THOUGHTS = 300;
const MAX_EVENTS = 400;

export const DEFAULT_SECONDS_PER_GENERATION = 1.85;

export const BEHAVIOR_SHORT: Record<BehaviorKind, string> = {
  'always-cooperate': 'sempre coopera',
  'always-defect': 'sempre ataca',
  'tit-for-tat': 'olho por olho',
  'generous-tft': 'olho por olho generoso',
  pavlov: 'Pavlov',
  'grim-trigger': 'rancoroso',
  random: 'aleatório',
  'ai-agent': 'agente de IA',
};

/** Métrica principal de cada cenário (a que o gráfico e o vídeo mostram por grupo). */
export type MainMetricKey = 'counts' | 'territoryBySpecies' | 'wealthBySpecies';

export function mainMetricOf(scenario: ScenarioId): { key: MainMetricKey; label: string; unit: string } {
  if (scenario === 'territory') return { key: 'territoryBySpecies', label: 'Territórios', unit: 'territórios' };
  if (scenario === 'societies') return { key: 'territoryBySpecies', label: 'Território', unit: 'parcelas' };
  if (usesWealth(scenario)) return { key: 'wealthBySpecies', label: 'Riqueza', unit: 'R$' };
  if (scenario === 'debate') return { key: 'counts', label: 'Membros por bancada', unit: 'membros' };
  return { key: 'counts', label: 'População', unit: 'vivos' };
}

/** Métrica secundária (linha de 0 a 1) do cenário. */
export function secondaryMetricOf(
  scenario: ScenarioId,
): { label: string; value: (s: StoredSnapshot) => number | null } | null {
  if (scenario === 'debate') return { label: 'Convicção média', value: (s) => s.avgConviction };
  if (scenario === 'politics') return { label: 'Aprovação do governo', value: (s) => s.government?.approval ?? null };
  if (scenario === 'economy-100') return { label: 'Gini', value: (s) => s.gini };
  return null;
}

export function newRunId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `run-${Date.now().toString(36)}-${rand}`;
}

function lower(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** Plural simples em português para os rótulos de tempo ("Geração" → "gerações"). */
export function pluralTime(label: string, n: number): string {
  const l = label.toLowerCase();
  if (n === 1) return l;
  if (l.endsWith('ão')) return `${l.slice(0, -2)}ões`;
  if (l.endsWith('l')) return `${l.slice(0, -1)}is`;
  if (/[rsz]$/.test(l)) return `${l}es`;
  return `${l}s`;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

function speciesName(rec: RunRecord, id: string | null | undefined): string {
  if (!id) return '—';
  return rec.config.species.find((s) => s.id === id)?.name ?? id;
}

/** Nome curto da família de um modelo ("Claude", "Gemini"...). */
export function modelFamilyLabel(model: string): string {
  const fam = familyOfModel(model);
  if (fam === 'outros') return model.split('/').pop() ?? model;
  return AI_FAMILY_INFO[fam].label.replace(/\s*\(.*\)$/, '');
}

function configuredModels(config: SimConfig): string[] {
  const out: string[] = [];
  for (const sp of config.species) {
    if (sp.behavior !== 'ai-agent' || !sp.enabled || sp.initialCount <= 0) continue;
    const m = sp.aiModel || config.ai.defaultModel;
    if (m && !out.includes(m)) out.push(m);
  }
  return out;
}

function lastSnap(rec: RunRecord): StoredSnapshot | undefined {
  return rec.history[rec.history.length - 1];
}

/** Valor da métrica principal de um grupo num snapshot. */
export function mainValue(snap: StoredSnapshot, scenario: ScenarioId, id: string): number {
  const key = mainMetricOf(scenario).key;
  return snap[key][id] ?? 0;
}

/** Grupos em ordem decrescente da métrica principal no último snapshot. */
export function rankGroups(rec: RunRecord): Array<{ id: string; name: string; color: string; value: number; count: number }> {
  const L = lastSnap(rec);
  const ids = new Set<string>(rec.config.species.map((s) => s.id));
  if (L) for (const k of Object.keys(L.counts)) ids.add(k);
  return [...ids]
    .map((id) => {
      const sp = rec.config.species.find((s) => s.id === id);
      return {
        id,
        name: sp?.name ?? id,
        color: sp?.color ?? '#64748b',
        value: L ? mainValue(L, rec.scenario, id) : 0,
        count: L ? (L.counts[id] ?? 0) : sp?.initialCount ?? 0,
      };
    })
    .filter((g) => g.value > 0 || g.count > 0 || rec.config.species.some((s) => s.id === g.id && s.enabled))
    .sort((a, b) => b.value - a.value || b.count - a.count);
}

// ---------------------------------------------------------------------------
// Construção do registro
// ---------------------------------------------------------------------------

function stripSnapshot(snap: GenerationSnapshot): StoredSnapshot {
  const { aiThoughts: _drop, ...rest } = snap;
  return structuredCloneSafe(rest);
}

function structuredCloneSafe<T>(v: T): T {
  return typeof structuredClone === 'function' ? structuredClone(v) : (JSON.parse(JSON.stringify(v)) as T);
}

export function createRunRecord(config: SimConfig, firstSnapshot?: GenerationSnapshot): RunRecord {
  const now = Date.now();
  const scenario = config.rules.scenario;
  const rec: RunRecord = {
    id: newRunId(),
    createdAt: now,
    updatedAt: now,
    title: `${config.name || SCENARIO_INFO[scenario].label} · ${formatDate(now)}`,
    presetId: config.presetId,
    scenario,
    config: structuredCloneSafe(config),
    generations: firstSnapshot?.generation ?? 0,
    history: firstSnapshot ? [stripSnapshot(firstSnapshot)] : [],
    events: [],
    thoughts: firstSnapshot ? firstSnapshot.aiThoughts.slice(-MAX_THOUGHTS) : [],
    aiModels: config.ai.enabled ? configuredModels(config) : [],
    finished: false,
    summary: '',
  };
  rec.summary = summarizeRun(rec);
  return rec;
}

function eventKey(e: WorldEvent): string {
  return `${e.kind}|${e.generation}|${e.text}`;
}

/**
 * Acrescenta uma geração à run (função pura: devolve uma cópia nova).
 * Pode receber os mesmos eventos/pensamentos mais de uma vez: duplicados são ignorados.
 */
export function appendToRun(
  rec: RunRecord,
  snap: GenerationSnapshot,
  events: WorldEvent[],
  thoughts: AiThoughtLog[],
  speciesNames: Record<string, string>,
): RunRecord {
  const stored = stripSnapshot(snap);

  // Série: substitui a mesma geração (ou o que vier depois dela, se a simulação voltou).
  let history = rec.history;
  const last = history[history.length - 1];
  if (last && last.generation >= stored.generation) {
    history = history.filter((h) => h.generation < stored.generation);
  } else {
    history = history.slice();
  }
  history.push(stored);

  // Eventos sem duplicar.
  const seenEv = new Set(rec.events.map(eventKey));
  const newEvents = events.filter((e) => {
    const k = eventKey(e);
    if (seenEv.has(k)) return false;
    seenEv.add(k);
    return true;
  });
  const allEvents = [...rec.events, ...newEvents].sort((a, b) => a.generation - b.generation).slice(-MAX_EVENTS);

  // Pensamentos: também os que vieram dentro do snapshot.
  const seenTh = new Set(rec.thoughts.map((t) => t.id));
  const incoming = [...snap.aiThoughts, ...thoughts].filter((t) => {
    if (seenTh.has(t.id)) return false;
    seenTh.add(t.id);
    return true;
  });
  const allThoughts = [...rec.thoughts, ...incoming].slice(-MAX_THOUGHTS);

  const models = rec.aiModels.slice();
  for (const t of incoming) {
    if (!t.usedFallback && t.model && !models.includes(t.model)) models.push(t.model);
  }

  // Nomes atualizados (grupo renomeado no meio da run).
  let species: SpeciesConfig[] = rec.config.species;
  if (Object.keys(speciesNames).some((id) => species.some((s) => s.id === id && s.name !== speciesNames[id]))) {
    species = species.map((s) => (speciesNames[s.id] && speciesNames[s.id] !== s.name ? { ...s, name: speciesNames[s.id] } : s));
  }

  const finished = rec.finished || !!stored.dominantSpeciesId || stored.totalAlive === 0;

  const next: RunRecord = {
    ...rec,
    config: species === rec.config.species ? rec.config : { ...rec.config, species },
    updatedAt: Date.now(),
    generations: stored.generation,
    history,
    events: allEvents,
    thoughts: allThoughts,
    aiModels: models,
    finished,
  };
  next.summary = summarizeRun(next);
  return next;
}

// ---------------------------------------------------------------------------
// Resumo
// ---------------------------------------------------------------------------

export function summarizeRun(rec: RunRecord): string {
  const L = lastSnap(rec);
  if (!L) return 'Run ainda sem dados.';
  const vocab = rec.config.rules.vocab;
  const gens = L.generation;
  const after = `após ${gens} ${pluralTime(vocab.timeLabel, gens)}`;
  const ranked = rankGroups(rec);
  const top = ranked[0];
  const totalMain = ranked.reduce((a, g) => a + g.value, 0);
  const share = top && totalMain > 0 ? top.value / totalMain : 0;

  if (L.totalAlive === 0) return `Todos foram extintos ${after}.`;
  if (!top) return `Run com ${gens} ${pluralTime(vocab.timeLabel, gens)}.`;

  switch (rec.scenario) {
    case 'territory': {
      const spots = Object.values(L.territoryBySpecies).reduce((a, b) => a + b, 0) || rec.config.rules.foodSpots;
      const tShare = spots > 0 ? top.value / spots : 0;
      if (L.dominantSpeciesId) {
        return `Domínio total de ${speciesName(rec, L.dominantSpeciesId)} ${after}: ${pct(tShare)} dos territórios e ${L.counts[L.dominantSpeciesId] ?? 0} membros.`;
      }
      return `Sem domínio total ${after}: ${top.name} à frente, com ${pct(tShare)} dos territórios e ${top.count} membros.`;
    }
    case 'debate': {
      const alive = L.totalAlive || 1;
      if (L.dominantSpeciesId) {
        const n = L.counts[L.dominantSpeciesId] ?? 0;
        return `Consenso ${after}: ${pct(n / alive)} do plenário com ${speciesName(rec, L.dominantSpeciesId)} (convicção média ${L.avgConviction.toFixed(2)}).`;
      }
      return `Sem consenso ${after}: ${top.name} à frente, com ${pct(top.count / alive)} do plenário; convicção média ${L.avgConviction.toFixed(2)}.`;
    }
    case 'politics': {
      const g = L.government;
      const regime = REGIME_INFO[rec.config.rules.politics.regime]?.label ?? rec.config.rules.politics.regime;
      const gini = `Gini ${L.gini.toFixed(2)}`;
      if (!g || !g.leaderSpeciesId) {
        return `${regime} sem líder ${after}: ${pct(share)} da riqueza com ${top.name}; ${gini}.`;
      }
      const terms = `${g.termsCount} ${g.termsCount === 1 ? 'mandato' : 'mandatos'}`;
      const coups = g.coups > 0 ? `, ${g.coups} ${g.coups === 1 ? 'golpe' : 'golpes'}` : '';
      return `${regime}: ${speciesName(rec, g.leaderSpeciesId)} no poder ${after} (${terms}${coups}), aprovação ${pct(g.approval)}, ${gini}; maior fatia da riqueza com ${top.name} (${pct(share)}).`;
    }
    case 'societies': {
      const socs = rec.config.species
        .filter((sp) => L.societies?.[sp.id])
        .map((sp) => ({ sp, m: L.societies![sp.id] }))
        .filter((x) => !x.m.gone && x.m.population > 0);
      if (socs.length === 0) return `Nenhuma sociedade sobreviveu ${after}.`;
      const richest = [...socs].sort((a, b) => b.m.gdpPerCapita - a.m.gdpPerCapita)[0];
      const biggest = [...socs].sort((a, b) => b.m.territory - a.m.territory)[0];
      const equal = [...socs].sort((a, b) => a.m.gini - b.m.gini)[0];
      const dom = L.dominantSpeciesId ? `${speciesName(rec, L.dominantSpeciesId)} domina a ilha; ` : '';
      return `${dom}${after}: maior produção por pessoa em ${richest.sp.name} (${richest.m.gdpPerCapita.toFixed(1)}), mais território com ${biggest.sp.name} (${biggest.m.territory} parcelas), menor desigualdade em ${equal.sp.name} (Gini ${equal.m.gini.toFixed(2)}).`;
    }
    case 'economy-100':
      return `Riqueza ${after}: ${pct(share)} com ${top.name}; Gini ${L.gini.toFixed(2)} e o top 10% detém ${pct(L.top10Share)}.`;
    default: {
      const alive = ranked.filter((g) => g.count > 0);
      const extinct = rec.config.species.filter((s) => s.enabled && s.initialCount > 0 && (L.counts[s.id] ?? 0) === 0);
      const ext = extinct.length ? `; extintos: ${extinct.map((s) => s.name).join(', ')}` : '';
      if (alive.length === 1) {
        return `Só restou ${top.name} ${after}, com ${top.count} vivos${ext}.`;
      }
      return `${top.name} à frente ${after}, com ${top.count} de ${L.totalAlive} vivos (${pct(top.count / L.totalAlive)})${ext}.`;
    }
  }
}

// ---------------------------------------------------------------------------
// Marcos (eventos + mudanças vistas na série)
// ---------------------------------------------------------------------------

export type MilestoneKind = WorldEventKind | 'extinction' | 'lead' | 'start' | 'end';

export interface RunMilestone {
  generation: number;
  kind: MilestoneKind;
  text: string;
  speciesId?: string;
}

/** Eventos do mundo mais marcos tirados da série (extinções e trocas de liderança), em ordem. */
export function runMilestones(rec: RunRecord): RunMilestone[] {
  const out: RunMilestone[] = rec.events.map((e) => ({ ...e }));
  const H = rec.history;
  if (H.length >= 2) {
    const key = mainMetricOf(rec.scenario).key;
    const hasPop = rec.scenario === 'food-dilemma' || rec.scenario === 'territory';
    let reported: string | null = null;
    let cand: string | null = null;
    let candSince = 0;
    let candRun = 0;
    for (let i = 0; i < H.length; i++) {
      const s = H[i];
      // liderança na métrica principal; só conta virada que se sustenta por 3 passos
      let best: string | null = null;
      let bestV = 0;
      for (const [id, v] of Object.entries(s[key])) {
        if (v > bestV) {
          bestV = v;
          best = id;
        }
      }
      if (i === 0) {
        reported = best;
      } else if (best === reported) {
        cand = null;
        candRun = 0;
      } else if (best === cand) {
        candRun++;
        if (best && candRun >= 3) {
          out.push({ generation: candSince, kind: 'lead', text: `Virada: ${speciesName(rec, best)} passa à frente`, speciesId: best });
          reported = best;
          cand = null;
          candRun = 0;
        }
      } else {
        cand = best;
        candSince = s.generation;
        candRun = 1;
      }
      // extinções
      if (hasPop && i > 0) {
        const p = H[i - 1];
        for (const [id, n] of Object.entries(p.counts)) {
          if (n > 0 && (s.counts[id] ?? 0) === 0) {
            out.push({ generation: s.generation, kind: 'extinction', text: `Extinção: fim de ${speciesName(rec, id)}`, speciesId: id });
          }
        }
      }
    }
  }
  return out.sort((a, b) => a.generation - b.generation);
}

// ---------------------------------------------------------------------------
// Exportações
// ---------------------------------------------------------------------------

function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : v;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function allGroupIds(rec: RunRecord): string[] {
  const ids: string[] = rec.config.species.map((s) => s.id);
  for (const h of rec.history) for (const k of Object.keys(h.counts)) if (!ids.includes(k)) ids.push(k);
  return ids;
}

export function runToCsv(rec: RunRecord): string {
  const ids = allGroupIds(rec);
  const name = (id: string) => speciesName(rec, id);
  const extraKey: MainMetricKey | null =
    rec.scenario === 'territory' ? 'territoryBySpecies' : usesWealth(rec.scenario) ? 'wealthBySpecies' : null;
  const extraLabel = extraKey === 'territoryBySpecies' ? 'territorios' : 'riqueza';
  const header = [
    'geracao',
    'vivos',
    ...ids.map((id) => `membros_${name(id)}`),
    ...(extraKey ? ids.map((id) => `${extraLabel}_${name(id)}`) : []),
    'riqueza_total',
    'mortes',
    'nascimentos',
    'brigas',
    'cooperacoes',
    'exploracoes',
    'erros',
    'perdoes',
    'conversoes',
    'conviccao_media',
    'gini',
    'top10',
    'mediana_riqueza',
    'max_riqueza',
    'dominante',
    'lider',
    'aprovacao',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const s of rec.history) {
    const row: Array<string | number | null> = [
      s.generation,
      s.totalAlive,
      ...ids.map((id) => s.counts[id] ?? 0),
      ...(extraKey ? ids.map((id) => s[extraKey][id] ?? 0) : []),
      s.totalWealth,
      s.deaths,
      s.births,
      s.fights,
      s.cooperations,
      s.exploitations,
      s.mistakes,
      s.forgives,
      s.conversions,
      s.avgConviction,
      s.gini,
      s.top10Share,
      s.medianWealth,
      s.maxWealth,
      s.dominantSpeciesId ? name(s.dominantSpeciesId) : '',
      s.government?.leaderSpeciesId ? name(s.government.leaderSpeciesId) : '',
      s.government ? s.government.approval : null,
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

export function runToJson(rec: RunRecord): string {
  return JSON.stringify({ format: 'colonia-zero-run', version: 1, run: rec }, null, 2);
}

export function formatTimestamp(totalSeconds: number): string {
  const t = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

const SCENARIO_TAGS: Record<ScenarioId, string[]> = {
  'food-dilemma': ['dilema do prisioneiro', 'evolução', 'cooperação', 'seleção natural'],
  'economy-100': ['economia', 'desigualdade', 'coeficiente de gini', 'distribuição de riqueza'],
  territory: ['domínio', 'guerra', 'território', 'estratégia'],
  debate: ['debate', 'argumentação', 'polarização', 'persuasão'],
  politics: ['política', 'eleições', 'regimes políticos', 'governo'],
  societies: ['capitalismo', 'comunismo', 'anarquismo', 'sistemas econômicos', 'simulação'],
};

function aiFamilies(rec: RunRecord): string[] {
  const out: string[] = [];
  for (const m of rec.aiModels) {
    const l = modelFamilyLabel(m);
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

function titleHook(rec: RunRecord): string {
  const n = rec.config.species.filter((s) => s.enabled && s.initialCount > 0).length;
  const vocab = rec.config.rules.vocab;
  const fams = aiFamilies(rec);
  const versus = fams.length >= 2 ? fams.join(' vs ') : '';
  switch (rec.scenario) {
    case 'territory':
      return versus ? `${versus} disputam a ilha` : `${n} ${lower(vocab.groupLabelPlural)} disputam a ilha`;
    case 'debate':
      return versus ? `${versus} debatem: ${clip(rec.config.rules.debate.topic, 50)}` : `Debate: ${clip(rec.config.rules.debate.topic, 55)}`;
    case 'politics': {
      const regime = REGIME_INFO[rec.config.rules.politics.regime]?.label ?? 'Política';
      return versus ? `${versus} na ${lower(regime)}: quem governa?` : `${regime} simulada: quem governa?`;
    }
    case 'societies': {
      const sys = rec.config.species.filter((s) => s.enabled && s.initialCount > 0).map((s) => s.system?.name.replace(/ \(.*\)$/, '') ?? s.name);
      return versus ? `${versus} governam sistemas econômicos: quem prospera?` : `${sys.slice(0, 3).join(' × ')}${sys.length > 3 ? ' e mais' : ''}: quem prospera?`;
    }
    case 'economy-100':
      return versus ? `${versus} numa economia: quem fica rico?` : `Todos começam iguais: quem fica rico?`;
    default:
      return versus ? `${versus}: quem sobrevive na ilha?` : `${n} estratégias, uma ilha: quem sobrevive?`;
  }
}

function titleResult(rec: RunRecord): string {
  const L = lastSnap(rec);
  if (!L) return '';
  const top = rankGroups(rec)[0];
  const t = `${L.generation} ${pluralTime(rec.config.rules.vocab.timeLabel, L.generation)}`;
  if (L.totalAlive === 0) return `todos extintos em ${t}`;
  if (!top) return '';
  if (L.dominantSpeciesId) {
    const w = speciesName(rec, L.dominantSpeciesId);
    if (rec.scenario === 'debate') return `consenso com ${w} em ${t}`;
    return `domínio de ${w} em ${t}`;
  }
  if (rec.scenario === 'politics' && L.government?.leaderSpeciesId) {
    return `${speciesName(rec, L.government.leaderSpeciesId)} no poder após ${t}`;
  }
  if (rec.scenario === 'food-dilemma' && rankGroups(rec).filter((g) => g.count > 0).length === 1) {
    return `só restou ${top.name} (${t})`;
  }
  return rec.finished ? `${top.name} termina na frente (${t})` : `${top.name} na frente após ${t}`;
}

function buildTitle(rec: RunRecord): string {
  const hook = titleHook(rec);
  const res = titleResult(rec);
  const candidates = res ? [`${hook} | ${res}`, `${hook}: ${res}`, hook] : [hook];
  for (const c of candidates) if (c.length <= 90) return c;
  return clip(candidates[0], 90);
}

function rulesHighlights(rec: RunRecord): string[] {
  const r = rec.config.rules;
  const out: string[] = [];
  switch (rec.scenario) {
    case 'food-dilemma':
      out.push(`${r.foodSpots} ${lower(r.vocab.spotLabel)}s, ${r.roundsPerEncounter} ${r.roundsPerEncounter === 1 ? 'rodada' : 'rodadas'} por encontro`);
      if (r.errorRate > 0) out.push(`${pct(r.errorRate)} de chance de erro por jogada`);
      if (r.mutationRate > 0) out.push(`mutação de ${pct(r.mutationRate)}`);
      break;
    case 'economy-100':
      out.push(`todos começam com R$${r.economy.initialWealth}`);
      out.push(`aposta de ${pct(r.economy.tradeStakePct)} por troca, excedente de ${pct(r.economy.coopSurplusPct)} na troca justa`);
      break;
    case 'territory':
      out.push(`${r.foodSpots} territórios; domínio com ${pct(r.territory.dominationPct)} do mapa`);
      out.push(`letalidade ${pct(r.territory.lethality)}, assimilação ${pct(r.territory.assimilationProb)}`);
      break;
    case 'debate':
      out.push(`tema: "${r.debate.topic}"`);
      out.push(`consenso com ${pct(r.debate.consensusPct)} do plenário`);
      break;
    case 'politics': {
      const reg = REGIME_INFO[r.politics.regime];
      out.push(`regime: ${reg?.label ?? r.politics.regime}${reg ? ` (${lower(reg.how).replace(/\.$/, '')})` : ''}`);
      out.push(`mandato de ${r.politics.termLength} ${pluralTime(r.vocab.timeLabel, r.politics.termLength)}`);
      if (r.politics.aiLeaderChoosesPolicy) out.push('líder de IA escolhe a própria plataforma');
      break;
    }
    case 'societies': {
      const sy = r.societies;
      out.push(sy.contactYear > 0 ? `isoladas até o ano ${sy.contactYear}, depois disputam o vale` : 'sociedades isoladas, sem contato');
      const rules = [sy.allowTrade && 'comércio', sy.allowMigration && 'migração', sy.allowWar && 'guerra'].filter(Boolean);
      if (sy.contactYear > 0) out.push(rules.length ? `contato com ${rules.join(', ')}` : 'contato sem comércio, migração nem guerra');
      out.push('resultado vale só para as premissas do modelo');
      break;
    }
  }
  if (r.seed !== undefined) out.push(`semente ${r.seed}`);
  return out;
}

function buildChapters(rec: RunRecord, spg: number): string {
  const L = lastSnap(rec);
  const first = rec.history[0]?.generation ?? 0;
  const at = (g: number) => Math.max(0, (g - first) * spg);
  const lines: Array<{ t: number; text: string }> = [{ t: 0, text: `Começo: ${rankGroups(rec).length} ${lower(rec.config.rules.vocab.groupLabelPlural)} na ilha` }];
  const ms = runMilestones(rec);
  const priority: Record<MilestoneKind, number> = {
    domination: 0,
    consensus: 0,
    coup: 1,
    extinction: 2,
    election: 3,
    lead: 3,
    policy: 4,
    contact: 2,
    war: 1,
    peace: 3,
    alliance: 3,
    revolt: 1,
    famine: 2,
    crisis: 3,
    start: 5,
    end: 5,
  };
  // Escolhe os marcos mais importantes primeiro, respeitando 10 s entre capítulos.
  const picked: Array<{ t: number; text: string }> = [];
  const ordered = ms.slice().sort((a, b) => priority[a.kind] - priority[b.kind] || a.generation - b.generation);
  const endT = L ? at(L.generation) : 0;
  for (const m of ordered) {
    if (picked.length >= 18) break;
    const t = at(m.generation);
    if (t < 10) continue;
    if (endT - t < 10 && !(m.kind === 'domination' || m.kind === 'consensus')) continue;
    if ([...lines, ...picked].some((p) => Math.abs(p.t - t) < 10)) continue;
    picked.push({ t, text: clip(m.text, 70) });
  }
  lines.push(...picked.sort((a, b) => a.t - b.t));
  if (L && endT - lines[lines.length - 1].t >= 10) lines.push({ t: endT, text: 'Resultado final' });
  return lines.map((l) => `${formatTimestamp(l.t)} ${l.text}`).join('\n');
}

export function youtubePackage(
  rec: RunRecord,
  secondsPerGeneration: number = DEFAULT_SECONDS_PER_GENERATION,
): { title: string; description: string; chapters: string; tags: string[] } {
  const spg = secondsPerGeneration > 0 ? secondsPerGeneration : DEFAULT_SECONDS_PER_GENERATION;
  const title = buildTitle(rec);
  const vocab = rec.config.rules.vocab;
  const L = lastSnap(rec);
  const chapters = buildChapters(rec, spg);

  const groups = rec.config.species
    .filter((s) => s.enabled && s.initialCount > 0)
    .map((s) => {
      const bits = [`${s.initialCount} membros`, BEHAVIOR_SHORT[s.behavior]];
      if (s.behavior === 'ai-agent') {
        const m = s.aiModel || rec.config.ai.defaultModel;
        if (m) bits.push(`modelo ${m}`);
      }
      if (rec.scenario === 'politics' && s.platform) bits.push(`plataforma "${s.platform.name}": ${describePlatform(s.platform)}`);
      const stance = s.stance ? ` Posição: ${s.stance}.` : '';
      return `• ${s.name} (${bits.join(', ')}). ${s.shortDesc}${stance}`.trim();
    });

  const ranked = rankGroups(rec);
  const metric = mainMetricOf(rec.scenario);
  const standings = ranked.slice(0, 8).map((g, i) => {
    const v = metric.key === 'wealthBySpecies' ? `R$${Math.round(g.value)}` : `${Math.round(g.value)} ${metric.unit}`;
    return `${i + 1}. ${g.name}: ${v}`;
  });

  const quotes = rec.thoughts
    .filter((t) => !t.usedFallback && t.thought && t.thought.length > 25)
    .slice(-60)
    .sort((a, b) => b.thought.length - a.thought.length)
    .slice(0, 2)
    .map((t) => `"${clip(t.thought, 180)}" (${t.speciesName}, ${modelFamilyLabel(t.model)}, ${lower(vocab.timeLabel)} ${t.generation})`);

  const duration = L ? formatTimestamp(((L.generation - (rec.history[0]?.generation ?? 0)) || 0) * spg) : '0:00';
  const fams = aiFamilies(rec);

  const parts: string[] = [];
  parts.push(rec.summary || summarizeRun(rec));
  parts.push('');
  parts.push(`${SCENARIO_INFO[rec.scenario].label}: ${SCENARIO_INFO[rec.scenario].summary}`);
  parts.push('');
  parts.push('CONFIGURAÇÃO');
  parts.push(`${vocab.groupLabelPlural}:`);
  parts.push(...groups);
  if (rec.aiModels.length) parts.push(`Modelos de IA: ${rec.aiModels.join(', ')}${rec.config.ai.enabled ? '' : ' (regra local)'}`);
  const hl = rulesHighlights(rec);
  if (hl.length) parts.push(`Regras: ${hl.join('; ')}.`);
  parts.push(`Duração: ${L?.generation ?? 0} ${pluralTime(vocab.timeLabel, L?.generation ?? 0)} (cerca de ${duration} de vídeo).`);
  parts.push('');
  parts.push('RESULTADO');
  parts.push(...standings);
  if (quotes.length) {
    parts.push('');
    parts.push('FALAS DAS IAs');
    parts.push(...quotes);
  }
  parts.push('');
  parts.push('CAPÍTULOS');
  parts.push(chapters);
  parts.push('');
  parts.push(
    fams.length
      ? 'Cada agente de IA decide sozinho, com base na situação descrita pelo simulador. Nada foi roteirizado: o resultado é o que saiu desta run.'
      : 'Simulação de teoria dos jogos: nada foi roteirizado, o resultado é o que saiu desta run.',
  );
  parts.push('Feito com o simulador Colônia Zero.');

  const tags: string[] = [];
  const pushTag = (t: string) => {
    const v = t.trim();
    if (v && !tags.some((x) => x.toLowerCase() === v.toLowerCase())) tags.push(v);
  };
  ['simulação', 'teoria dos jogos', ...SCENARIO_TAGS[rec.scenario]].forEach(pushTag);
  if (fams.length) {
    ['inteligência artificial', 'IA', 'agentes de IA'].forEach(pushTag);
    fams.forEach(pushTag);
    if (fams.length >= 2) pushTag(fams.join(' vs '));
  }
  if (rec.scenario === 'politics') pushTag(REGIME_INFO[rec.config.rules.politics.regime]?.label ?? '');
  pushTag('Colônia Zero');
  for (const s of rec.config.species.slice(0, 4)) pushTag(s.name);
  // YouTube aceita até 500 caracteres de tags.
  const capped: string[] = [];
  let len = 0;
  for (const t of tags) {
    if (len + t.length + 1 > 480) break;
    capped.push(t);
    len += t.length + 1;
  }

  return { title, description: parts.join('\n'), chapters, tags: capped };
}

/** Texto único para colar no YouTube (título, descrição com capítulos e tags). */
export function youtubePackageText(rec: RunRecord, secondsPerGeneration?: number): string {
  const p = youtubePackage(rec, secondsPerGeneration);
  return `TÍTULO\n${p.title}\n\nDESCRIÇÃO\n${p.description}\n\nTAGS\n${p.tags.join(', ')}\n`;
}

// ---------------------------------------------------------------------------
// Digest para o roteiro com IA
// ---------------------------------------------------------------------------

/** Falas de IA mais marcantes (plataformas e votos pesam mais), sem repetir, em ordem de tempo. */
export function notableThoughts(thoughts: AiThoughtLog[], max = 12): AiThoughtLog[] {
  const real = thoughts.filter((t) => !t.usedFallback && t.thought && t.thought.trim().length > 30);
  const score = (t: AiThoughtLog) => (t.kind === 'policy' ? 60 : t.kind === 'vote' ? 30 : 0) + Math.min(t.thought.length, 220) / 4;
  const seen = new Set<string>();
  const picked: AiThoughtLog[] = [];
  for (const t of real.slice().sort((a, b) => score(b) - score(a))) {
    const key = t.thought.slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(t);
    if (picked.length >= max) break;
  }
  return picked.sort((a, b) => a.generation - b.generation || a.round - b.round);
}

const MILESTONE_PRIORITY: Record<MilestoneKind, number> = {
  domination: 0,
  consensus: 0,
  coup: 1,
  extinction: 2,
  election: 3,
  lead: 3,
  policy: 4,
  contact: 2,
  war: 1,
  peace: 3,
  alliance: 3,
  revolt: 1,
  famine: 2,
  crisis: 3,
  start: 5,
  end: 5,
};

function sampleIndexes(length: number, max: number): number[] {
  if (length <= max) return Array.from({ length }, (_, i) => i);
  const out: number[] = [];
  for (let k = 0; k < max; k++) out.push(Math.round((k * (length - 1)) / (max - 1)));
  return [...new Set(out)];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Resumo compacto da run para o modelo escrever o roteiro: configuração, regras, até 40 marcos,
 * até 12 falas de IA, resultado e no máximo 30 pontos da métrica principal.
 */
export function buildRunDigest(rec: RunRecord): RunDigest {
  const vocab = rec.config.rules.vocab;
  const metric = mainMetricOf(rec.scenario);
  const L = lastSnap(rec);
  const first = rec.history[0]?.generation ?? 0;
  const ranked = rankGroups(rec);
  const nameOf = (id: string) => speciesName(rec, id);

  const groups = ranked.map((g) => {
    const sp = rec.config.species.find((s) => s.id === g.id);
    const model = sp?.behavior === 'ai-agent' && rec.config.ai.enabled ? sp.aiModel || rec.config.ai.defaultModel : undefined;
    return {
      name: g.name,
      behavior: sp ? BEHAVIOR_SHORT[sp.behavior] : 'grupo',
      model: model || undefined,
      desc: sp?.shortDesc ? clip(sp.shortDesc, 160) : undefined,
      stance: sp?.stance ? clip(sp.stance, 160) : undefined,
      platform: rec.scenario === 'politics' && sp?.platform ? `"${sp.platform.name}": ${describePlatform(sp.platform)}` : undefined,
      initialCount: sp?.initialCount ?? 0,
      finalCount: g.count,
      finalValue: Math.round(g.value),
    };
  });

  const H = rec.history;
  const idx = sampleIndexes(H.length, 30);
  const series = idx.map((i) => {
    const s = H[i];
    const values: Record<string, number> = {};
    for (const [id, v] of Object.entries(s[metric.key])) if (v > 0) values[nameOf(id)] = Math.round(v);
    return { g: s.generation, values };
  });
  const sec = secondaryMetricOf(rec.scenario);
  const secPoints = sec
    ? sampleIndexes(H.length, 12)
        .map((i) => ({ g: H[i].generation, v: sec.value(H[i]) }))
        .filter((p): p is { g: number; v: number } => p.v !== null && Number.isFinite(p.v))
        .map((p) => ({ g: p.g, v: round2(p.v) }))
    : [];

  const all = runMilestones(rec);
  const picked = all
    .map((m, i) => ({ m, i }))
    .sort((a, b) => MILESTONE_PRIORITY[a.m.kind] - MILESTONE_PRIORITY[b.m.kind] || a.m.generation - b.m.generation)
    .slice(0, 40)
    .sort((a, b) => a.m.generation - b.m.generation || a.i - b.i)
    .map(({ m }) => ({ g: m.generation, kind: m.kind, text: clip(m.text, 160) }));

  const quotes = notableThoughts(rec.thoughts, 12).map((t) => ({
    g: t.generation,
    group: t.speciesName,
    model: modelFamilyLabel(t.model),
    choice: t.choiceLabel,
    text: clip(t.thought, 220),
  }));

  const final: RunDigest['final'] = { alive: L?.totalAlive ?? 0, gini: round2(L?.gini ?? 0) };
  if (L && rec.scenario === 'debate') final.avgConviction = round2(L.avgConviction);
  if (L?.government) {
    final.approval = round2(L.government.approval);
    if (L.government.leaderSpeciesId) final.leader = nameOf(L.government.leaderSpeciesId);
  }
  if (L?.dominantSpeciesId) final.dominant = nameOf(L.dominantSpeciesId);

  return {
    title: rec.title,
    scenario: rec.scenario,
    scenarioLabel: SCENARIO_INFO[rec.scenario].label,
    scenarioSummary: SCENARIO_INFO[rec.scenario].summary,
    timeLabel: vocab.timeLabel,
    groupLabelPlural: vocab.groupLabelPlural,
    firstGeneration: first,
    lastGeneration: L?.generation ?? first,
    finished: rec.finished,
    aiEnabled: rec.config.ai.enabled,
    aiModels: rec.aiModels.slice(0, 8),
    groups,
    rules: rulesHighlights(rec),
    metric: { label: metric.label, unit: metric.unit },
    series,
    secondary: sec && secPoints.length ? { label: sec.label, points: secPoints } : undefined,
    milestones: picked,
    quotes,
    final,
    summary: rec.summary || summarizeRun(rec),
  };
}

// ---------------------------------------------------------------------------
// Persistência
// ---------------------------------------------------------------------------

/** Resumo leve de uma run, guardado à parte para a lista do histórico. */
export type RunMeta = Omit<RunRecord, 'history' | 'thoughts' | 'events' | 'config' | 'script'> & {
  config: Pick<SimConfig, 'name' | 'presetId'> & {
    species: Array<Pick<SpeciesConfig, 'id' | 'name' | 'color' | 'initialCount' | 'enabled' | 'behavior' | 'aiModel'>>;
  };
  eventCount: number;
  thoughtCount: number;
  /** Até 48 pontos da métrica principal somada do grupo líder (para um mini gráfico). */
  spark: number[];
};

export function toMeta(rec: RunRecord): RunMeta {
  const { history, thoughts, events, config, script: _script, ...rest } = rec;
  const key = mainMetricOf(rec.scenario).key;
  const top = rankGroups(rec)[0]?.id;
  const spark: number[] = [];
  if (top && history.length > 1) {
    const step = Math.max(1, Math.ceil(history.length / 48));
    for (let i = 0; i < history.length; i += step) {
      const s = history[i];
      const tot = Object.values(s[key]).reduce((a, b) => a + b, 0);
      spark.push(tot > 0 ? (s[key][top] ?? 0) / tot : 0);
    }
  }
  return {
    ...rest,
    config: {
      name: config.name,
      presetId: config.presetId,
      species: config.species.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        initialCount: s.initialCount,
        enabled: s.enabled,
        behavior: s.behavior,
        aiModel: s.aiModel,
      })),
    },
    eventCount: events.length,
    thoughtCount: thoughts.length,
    spark,
  };
}

const memRuns = new Map<string, RunRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_RUNS)) db.createObjectStore(STORE_RUNS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_INDEX)) db.createObjectStore(STORE_INDEX, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_RUNS) || !db.objectStoreNames.contains(STORE_INDEX)) {
          db.close();
          resolve(null);
          return;
        }
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function sortNewest<T extends { createdAt: number }>(list: T[]): T[] {
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Edições de metadado feitas no histórico durante a sessão. O App continua gravando a run
 * atual com o próprio objeto; aplicar estas edições no saveRun evita que ele desfaça o
 * título, a estrela ou as notas que o usuário acabou de mudar.
 */
const metaOverrides = new Map<string, RunMetaPatch>();

/** Campos que o histórico edita numa run já gravada. */
export type RunMetaPatch = Partial<Pick<RunRecord, 'title' | 'starred' | 'notes' | 'script'>>;

/** Um vídeo gravado de uma run. */
export type RunVideo = NonNullable<RunRecord['videos']>[number];

/**
 * Vídeos ligados a runs nesta sessão. O estúdio pode salvar um vídeo antes de o App gravar a
 * run pela primeira vez; o saveRun junta estes à lista guardada.
 */
const pendingVideos = new Map<string, RunVideo[]>();

/** Junta listas de vídeos sem repetir o arquivo (o mais completo vence), do mais antigo ao mais novo. */
export function mergeVideos(...lists: Array<RunVideo[] | undefined>): RunVideo[] {
  const byPath = new Map<string, RunVideo>();
  for (const list of lists) {
    for (const v of list ?? []) {
      if (!v || !v.path) continue;
      const prev = byPath.get(v.path);
      byPath.set(v.path, prev ? { ...prev, ...v, mp4Path: v.mp4Path ?? prev.mp4Path } : { ...v });
    }
  }
  return [...byPath.values()].sort((a, b) => a.createdAt - b.createdAt);
}

/** Junta à run o que só existe na cópia guardada: vídeos ligados pelo estúdio e o roteiro de IA. */
function withStored(input: RunRecord, stored: RunRecord | undefined): RunRecord {
  const rec = !input.script && stored?.script ? { ...input, script: stored.script } : input;
  const videos = mergeVideos(stored?.videos, rec.videos, pendingVideos.get(rec.id));
  if (videos.length === 0) {
    if (!('videos' in rec)) return rec;
    const { videos: _drop, ...rest } = rec;
    return rest;
  }
  return { ...rec, videos };
}

export async function saveRun(input: RunRecord): Promise<void> {
  const ov = metaOverrides.get(input.id);
  const base: RunRecord = ov ? { ...input, ...ov } : input;
  if (!base.summary) base.summary = summarizeRun(base);
  const db = await openDb();
  if (!db) {
    const rec = withStored(base, memRuns.get(base.id));
    memRuns.set(rec.id, structuredCloneSafe(rec));
    return;
  }
  // Lê a run guardada na mesma transação: o App grava o próprio objeto (sem `videos` nem
  // `script`) e não pode apagar os vídeos que o estúdio ligou a ela nem o roteiro de IA.
  const tx = db.transaction([STORE_RUNS, STORE_INDEX], 'readwrite');
  const runs = tx.objectStore(STORE_RUNS);
  const getReq = runs.get(base.id) as IDBRequest<RunRecord | undefined>;
  getReq.onsuccess = () => {
    const rec = withStored(base, getReq.result);
    runs.put(rec);
    tx.objectStore(STORE_INDEX).put(toMeta(rec));
  };
  await txDone(tx);
}

/**
 * Liga um vídeo salvo a uma run. Se a run ainda não foi gravada, o vídeo entra na próxima
 * gravação do App. Devolve a lista atualizada.
 */
/**
 * Lê, altera e grava a run guardada numa transação só (e a entrada do índice junto). Os patches
 * de metadado passam por aqui: regravar uma cópia lida antes poderia desfazer gerações que o
 * App gravou entre a leitura e a escrita. Devolve a run gravada, ou undefined se ela não existe.
 */
async function patchStoredRun(id: string, mutate: (stored: RunRecord) => RunRecord): Promise<RunRecord | undefined> {
  const db = await openDb();
  if (!db) {
    const stored = memRuns.get(id);
    if (!stored) return undefined;
    const next = mutate(stored);
    memRuns.set(id, structuredCloneSafe(next));
    return structuredCloneSafe(next);
  }
  const tx = db.transaction([STORE_RUNS, STORE_INDEX], 'readwrite');
  const runs = tx.objectStore(STORE_RUNS);
  const getReq = runs.get(id) as IDBRequest<RunRecord | undefined>;
  let saved: RunRecord | undefined;
  getReq.onsuccess = () => {
    const stored = getReq.result;
    if (!stored) return;
    saved = mutate(stored);
    runs.put(saved);
    tx.objectStore(STORE_INDEX).put(toMeta(saved));
  };
  await txDone(tx);
  return saved;
}

export async function attachVideoToRun(runId: string, video: RunVideo): Promise<RunVideo[]> {
  const pending = mergeVideos(pendingVideos.get(runId), [video]);
  pendingVideos.set(runId, pending);
  // Só a lista de vídeos muda; a série guardada fica como está.
  const saved = await patchStoredRun(runId, (stored) => ({ ...stored, videos: mergeVideos(stored.videos, pending) }));
  return saved?.videos ?? pending;
}

export async function listRuns(): Promise<RunRecord[]> {
  const db = await openDb();
  if (!db) return sortNewest([...memRuns.values()].map((r) => structuredCloneSafe(r)));
  const tx = db.transaction(STORE_RUNS, 'readonly');
  const all = await reqToPromise(tx.objectStore(STORE_RUNS).getAll() as IDBRequest<RunRecord[]>);
  return sortNewest(all);
}

/** Lista leve (sem séries nem pensamentos), a mais nova primeiro. Use na lista do histórico. */
export async function listRunMetas(): Promise<RunMeta[]> {
  const db = await openDb();
  if (!db) return sortNewest([...memRuns.values()].map(toMeta));
  const tx = db.transaction(STORE_INDEX, 'readonly');
  const all = await reqToPromise(tx.objectStore(STORE_INDEX).getAll() as IDBRequest<RunMeta[]>);
  return sortNewest(all);
}

export async function getRun(id: string): Promise<RunRecord | undefined> {
  const db = await openDb();
  if (!db) {
    const r = memRuns.get(id);
    return r ? structuredCloneSafe(r) : undefined;
  }
  const tx = db.transaction(STORE_RUNS, 'readonly');
  const r = await reqToPromise(tx.objectStore(STORE_RUNS).get(id) as IDBRequest<RunRecord | undefined>);
  return r ?? undefined;
}

export async function deleteRun(id: string): Promise<void> {
  metaOverrides.delete(id);
  pendingVideos.delete(id);
  const db = await openDb();
  if (!db) {
    memRuns.delete(id);
    return;
  }
  const tx = db.transaction([STORE_RUNS, STORE_INDEX], 'readwrite');
  tx.objectStore(STORE_RUNS).delete(id);
  tx.objectStore(STORE_INDEX).delete(id);
  await txDone(tx);
}

export async function updateRunMeta(id: string, patch: RunMetaPatch): Promise<void> {
  metaOverrides.set(id, { ...metaOverrides.get(id), ...patch });
  // Só os campos de metadado, aplicados sobre a cópia guardada na mesma transação, para não
  // sobrescrever a série que o App está gravando.
  const fields: RunMetaPatch = {};
  if (patch.title !== undefined) fields.title = patch.title;
  if (patch.starred !== undefined) fields.starred = patch.starred;
  if (patch.notes !== undefined) fields.notes = patch.notes;
  if (patch.script !== undefined) fields.script = patch.script;
  await patchStoredRun(id, (stored) => ({ ...stored, ...fields, updatedAt: Date.now() }));
}
