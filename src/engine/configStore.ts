/**
 * Persistência do menu inicial no navegador: última configuração usada, cenários do usuário
 * e importação/exportação em JSON. Tudo sai e entra como cópia profunda.
 */
import type { AiPrefs, SimConfig } from './appTypes';
import { normalizeRules, SCENARIO_INFO } from './scenarios';
import type { AccessoryKind, BehaviorKind, PresetConfig, SimulationRules, SpeciesConfig } from './types';

const LAST_CONFIG_KEY = 'cz.lastConfig';
const CUSTOM_SCENARIOS_KEY = 'cz.customScenarios';

const DEFAULT_AI: AiPrefs = { enabled: true, defaultModel: '' };

const BEHAVIORS: BehaviorKind[] = [
  'always-cooperate',
  'always-defect',
  'tit-for-tat',
  'generous-tft',
  'pavlov',
  'grim-trigger',
  'random',
  'ai-agent',
];

const ACCESSORIES: AccessoryKind[] = ['none', 'horns', 'brows', 'halo', 'antenna', 'crown', 'neural-ring', 'glasses'];

const FALLBACK_COLORS = ['#2E86DE', '#E5484D', '#F2A922', '#22A86B', '#8B5CF6', '#06B6D4', '#F97316', '#EC4899'];

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(key, JSON.stringify(value));
  } catch {
    // Cota cheia ou modo privado: a simulação segue sem salvar.
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const clamp01 = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : undefined;

function sanitizeSpecies(raw: unknown, index: number, usedIds: Set<string>): SpeciesConfig {
  if (!isObject(raw)) throw new Error(`Grupo ${index + 1} inválido.`);
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Grupo ${index + 1}`;
  let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `grupo_${index + 1}`;
  while (usedIds.has(id)) id = `${id}_${index + 1}`;
  usedIds.add(id);
  const behavior = BEHAVIORS.includes(raw.behavior as BehaviorKind) ? (raw.behavior as BehaviorKind) : 'always-cooperate';
  const accessory = ACCESSORIES.includes(raw.accessory as AccessoryKind) ? (raw.accessory as AccessoryKind) : 'none';
  const count = typeof raw.initialCount === 'number' && Number.isFinite(raw.initialCount) ? raw.initialCount : 10;
  const species: SpeciesConfig = {
    ...(structuredClone(raw) as unknown as SpeciesConfig),
    id,
    name,
    shortDesc: typeof raw.shortDesc === 'string' ? raw.shortDesc : '',
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.color) ? raw.color : FALLBACK_COLORS[index % FALLBACK_COLORS.length],
    accessory,
    behavior,
    initialCount: Math.max(0, Math.min(500, Math.round(count))),
    enabled: raw.enabled !== false,
  };
  for (const key of ['forgiveProb', 'cooperateProb', 'persuasion', 'stubbornness', 'initialConviction'] as const) {
    if (key in raw) {
      const v = clamp01(raw[key]);
      if (v === undefined) delete species[key];
      else species[key] = v;
    }
  }
  if (species.platform !== undefined) {
    const p = isObject(species.platform) ? species.platform : null;
    if (!p) delete species.platform;
    else {
      species.platform = {
        name: typeof p.name === 'string' ? p.name : 'Plataforma',
        taxRate: clamp01(p.taxRate) ?? 0.2,
        redistribution: clamp01(p.redistribution) ?? 0.3,
        favoritism: clamp01(p.favoritism) ?? 0,
        enforcement: clamp01(p.enforcement) ?? 0.5,
      };
    }
  }
  return species;
}

/** Valida uma configuração vinda de fora (JSON, localStorage) e completa o que faltar. */
export function sanitizeConfig(raw: unknown, fallbackAi: AiPrefs = DEFAULT_AI): SimConfig {
  if (!isObject(raw)) throw new Error('O arquivo não contém uma configuração.');
  // Aceita tanto um SimConfig quanto um PresetConfig exportado (mesmos campos rules/species).
  const src = isObject(raw.config) && !('rules' in raw) ? raw.config : raw;
  if (!isObject(src.rules)) throw new Error('Faltam as regras ("rules").');
  if (!Array.isArray(src.species) || src.species.length === 0) throw new Error('Faltam os grupos ("species").');
  const rulesRaw = structuredClone(src.rules) as unknown as SimulationRules;
  if (typeof rulesRaw.scenario !== 'string' || !(rulesRaw.scenario in SCENARIO_INFO)) {
    rulesRaw.scenario = 'food-dilemma';
  }
  const rules = normalizeRules(rulesRaw);
  const used = new Set<string>();
  const species = src.species.map((s, i) => sanitizeSpecies(s, i, used));
  if (rules.politics.rulingSpeciesId && !used.has(rules.politics.rulingSpeciesId)) {
    delete rules.politics.rulingSpeciesId;
  }
  const aiRaw = isObject(src.ai) ? src.ai : {};
  const ai: AiPrefs = {
    enabled: typeof aiRaw.enabled === 'boolean' ? aiRaw.enabled : fallbackAi.enabled,
    defaultModel: typeof aiRaw.defaultModel === 'string' ? aiRaw.defaultModel : fallbackAi.defaultModel,
  };
  const routerId = typeof aiRaw.routerId === 'string' ? aiRaw.routerId : fallbackAi.routerId;
  if (routerId) ai.routerId = routerId;
  const name = typeof src.name === 'string' && src.name.trim() ? src.name.trim() : 'Cenário importado';
  const presetId = typeof src.presetId === 'string' ? src.presetId : typeof src.id === 'string' ? src.id : 'importado';
  const gensRaw = typeof src.generations === 'number' ? src.generations : src.recommendedGenerations;
  const out: SimConfig = { presetId, name, rules, species, ai };
  if (typeof src.seedAuto === 'boolean') out.seedAuto = src.seedAuto;
  if (typeof gensRaw === 'number' && Number.isFinite(gensRaw) && gensRaw > 0) out.generations = clampGenerations(gensRaw);
  return out;
}

export function loadLastConfig(): SimConfig | null {
  const raw = readJson(LAST_CONFIG_KEY);
  if (!raw) return null;
  try {
    return sanitizeConfig(raw);
  } catch {
    return null;
  }
}

export function saveLastConfig(c: SimConfig): void {
  writeJson(LAST_CONFIG_KEY, structuredClone(c));
}

function readCustomRaw(): unknown[] {
  const raw = readJson(CUSTOM_SCENARIOS_KEY);
  return Array.isArray(raw) ? raw : [];
}

export function listCustomScenarios(): PresetConfig[] {
  const out: PresetConfig[] = [];
  for (const item of readCustomRaw()) {
    if (!isObject(item) || typeof item.id !== 'string') continue;
    try {
      const cfg = sanitizeConfig(item);
      out.push({
        id: item.id,
        name: typeof item.name === 'string' ? item.name : cfg.name,
        badge: typeof item.badge === 'string' ? item.badge : 'Meu',
        tagline: typeof item.tagline === 'string' ? item.tagline : '',
        category: 'meus',
        rules: cfg.rules,
        species: cfg.species,
        recommendedGenerations:
          typeof item.recommendedGenerations === 'number' ? item.recommendedGenerations : 100,
        custom: true,
      });
    } catch {
      // Item corrompido: ignora sem derrubar a lista.
    }
  }
  return out;
}

/** Salva (ou substitui, se já houver um com o mesmo nome) um cenário do usuário. */
export function saveCustomScenario(config: SimConfig, meta: { name: string; tagline: string }): PresetConfig {
  const name = meta.name.trim() || config.name || 'Meu cenário';
  const list = listCustomScenarios();
  const existing = list.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
  const preset: PresetConfig = {
    id: existing?.id ?? `meu-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    name,
    badge: SCENARIO_INFO[config.rules.scenario]?.label.split(' ')[0] ?? 'Meu',
    tagline: meta.tagline.trim() || SCENARIO_INFO[config.rules.scenario]?.summary || '',
    category: 'meus',
    rules: structuredClone(config.rules),
    species: structuredClone(config.species),
    recommendedGenerations: config.generations ?? existing?.recommendedGenerations ?? 100,
    custom: true,
  };
  const next = existing ? list.map((p) => (p.id === existing.id ? preset : p)) : [...list, preset];
  writeJson(CUSTOM_SCENARIOS_KEY, next);
  return structuredClone(preset);
}

export function deleteCustomScenario(id: string): void {
  writeJson(
    CUSTOM_SCENARIOS_KEY,
    listCustomScenarios().filter((p) => p.id !== id),
  );
}

export function exportConfigJson(config: SimConfig): string {
  return JSON.stringify({ app: 'colonia-zero', version: 1, ...structuredClone(config) }, null, 2);
}

/** Lê um JSON exportado (configuração ou preset). Lança Error com mensagem em português se for inválido. */
export function importConfigJson(text: string, fallbackAi?: AiPrefs): SimConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  return sanitizeConfig(parsed, fallbackAi);
}

export function configFromPreset(preset: PresetConfig, ai: AiPrefs): SimConfig {
  return {
    presetId: preset.id,
    name: preset.name,
    rules: normalizeRules(structuredClone(preset.rules)),
    species: structuredClone(preset.species),
    ai: structuredClone(ai),
    generations: preset.recommendedGenerations,
  };
}

export const MAX_GENERATIONS = 100_000;

export function clampGenerations(n: number): number {
  return Math.min(MAX_GENERATIONS, Math.max(1, Math.round(n)));
}
