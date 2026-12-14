/**
 * Configurações do jogo que valem para todas as simulações e ficam salvas no aparelho
 * (no app de PC, no perfil ~/.config/colonia-zero).
 */
import { FAST_AI_MODEL } from './aiModels';

export type GraphicsQuality = 'baixa' | 'media' | 'alta';
/** Velocidades do relógio. 100 = máxima (quantas gerações couberem em cada quadro). */
export type SpeedOption = 0.5 | 1 | 2 | 5 | 20 | 100;
export const SPEED_OPTIONS: SpeedOption[] = [0.5, 1, 2, 5, 20, 100];
export const MAX_SPEED: SpeedOption = 100;

export interface GameSettings {
  quality: GraphicsQuality;
  sound: boolean;
  /** 0–1 */
  volume: number;
  language: 'pt-BR';
  /** Velocidade com que cada simulação começa. */
  startSpeed: SpeedOption;
  /** Quantas gerações o botão "Avançar N" pula. */
  advanceN: number;
  /** Força um modelo rápido em todos os grupos de IA (testes sem esperar). */
  fastAi: boolean;
  fastAiModel: string;
  /** Pausa quando a simulação chega ao número de gerações do cenário. */
  pauseAtEnd: boolean;
  /** Mostra as dicas flutuantes sobre os bichinhos. */
  callouts: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'alta',
  sound: true,
  volume: 0.35,
  language: 'pt-BR',
  startSpeed: 1,
  advanceN: 10,
  fastAi: false,
  fastAiModel: FAST_AI_MODEL,
  pauseAtEnd: true,
  callouts: true,
};

const KEY = 'cz.settings';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Completa e corrige o que vier salvo (versões antigas, arquivo editado à mão). */
export function sanitizeSettings(raw: unknown): GameSettings {
  const s: Partial<GameSettings> = raw && typeof raw === 'object' ? (raw as Partial<GameSettings>) : {};
  const out: GameSettings = { ...DEFAULT_SETTINGS };
  if (s.quality === 'baixa' || s.quality === 'media' || s.quality === 'alta') out.quality = s.quality;
  if (typeof s.sound === 'boolean') out.sound = s.sound;
  if (typeof s.volume === 'number' && Number.isFinite(s.volume)) out.volume = Math.min(1, Math.max(0, s.volume));
  if (typeof s.startSpeed === 'number' && (SPEED_OPTIONS as number[]).includes(s.startSpeed)) out.startSpeed = s.startSpeed;
  if (typeof s.advanceN === 'number' && Number.isFinite(s.advanceN)) out.advanceN = Math.min(5000, Math.max(1, Math.round(s.advanceN)));
  if (typeof s.fastAi === 'boolean') out.fastAi = s.fastAi;
  if (typeof s.fastAiModel === 'string' && s.fastAiModel.trim()) out.fastAiModel = s.fastAiModel.trim();
  if (typeof s.pauseAtEnd === 'boolean') out.pauseAtEnd = s.pauseAtEnd;
  if (typeof s.callouts === 'boolean') out.callouts = s.callouts;
  return out;
}

/** Celular ou tablet (tela de toque): começa com gráfico médio para não estourar a memória de vídeo. */
export function isTouchDevice(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function deviceDefaults(): GameSettings {
  return { ...DEFAULT_SETTINGS, quality: isTouchDevice() ? 'media' : DEFAULT_SETTINGS.quality };
}

export function loadSettings(): GameSettings {
  const st = storage();
  if (!st) return deviceDefaults();
  try {
    const raw = st.getItem(KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : deviceDefaults();
  } catch {
    return deviceDefaults();
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    storage()?.setItem(KEY, JSON.stringify(sanitizeSettings(s)));
  } catch {
    // sem espaço ou modo privado: segue com o que está na memória
  }
}

export function speedLabel(v: SpeedOption): string {
  return v === MAX_SPEED ? 'Máx' : `${String(v).replace('.', ',')}×`;
}

export function nextSpeed(v: SpeedOption, dir: 1 | -1): SpeedOption {
  const i = SPEED_OPTIONS.indexOf(v);
  const j = Math.min(SPEED_OPTIONS.length - 1, Math.max(0, (i < 0 ? 1 : i) + dir));
  return SPEED_OPTIONS[j];
}
