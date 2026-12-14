/**
 * Salvar e carregar o estado completo de uma simulação: configuração, população, histórico e
 * a posição do gerador aleatório. Carregar continua exatamente de onde parou.
 */
import type { SimConfig } from './appTypes';
import { sanitizeConfig } from './configStore';
import { SimulationEngine } from './simulator';
import type { EngineSaveState, WorldEvent } from './types';

export const SAVE_FORMAT = 'colonia-zero-save';

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: 1;
  savedAt: number;
  config: SimConfig;
  engine: EngineSaveState;
  events: WorldEvent[];
}

export function buildSave(config: SimConfig, engine: SimulationEngine, events: WorldEvent[], now = Date.now()): SaveFile {
  return {
    format: SAVE_FORMAT,
    version: 1,
    savedAt: now,
    config: structuredClone(config),
    engine: engine.exportState(),
    events: structuredClone(events),
  };
}

export function saveToJson(save: SaveFile): string {
  return JSON.stringify(save);
}

/** Lê um arquivo de estado; erros viram mensagens em português para o usuário. */
export function parseSave(text: string): { save: SaveFile; engine: SimulationEngine } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  const r = raw as Partial<SaveFile> | null;
  if (!r || r.format !== SAVE_FORMAT) {
    throw new Error('Este arquivo não é um estado salvo do Colônia Zero (para cenário, use Importar JSON no menu).');
  }
  if (r.version !== 1 || !r.engine || !r.config) throw new Error('Estado salvo de uma versão que este app não conhece.');
  const config = sanitizeConfig(r.config);
  // As regras e os grupos valem como estavam no motor na hora de salvar
  config.rules = structuredClone(r.engine.rules);
  config.species = structuredClone(r.engine.species);
  const engine = SimulationEngine.fromState(r.engine);
  const save: SaveFile = {
    format: SAVE_FORMAT,
    version: 1,
    savedAt: typeof r.savedAt === 'number' ? r.savedAt : Date.now(),
    config,
    engine: r.engine,
    events: Array.isArray(r.events) ? r.events : [],
  };
  return { save, engine };
}

const QUICK_KEY = 'cz.quicksave';

export function quickSave(save: SaveFile): boolean {
  try {
    window.localStorage.setItem(QUICK_KEY, saveToJson(save));
    return true;
  } catch {
    return false;
  }
}

export function quickLoadText(): string | null {
  try {
    return window.localStorage.getItem(QUICK_KEY);
  } catch {
    return null;
  }
}
