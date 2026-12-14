/**
 * Contratos compartilhados entre o App, o menu inicial, o histórico de runs e o estúdio de vídeo.
 * Mudar algo aqui afeta os quatro: prefira acrescentar campos opcionais.
 */
import type {
  AiThoughtLog,
  GenerationSnapshot,
  ScenarioId,
  SimulationRules,
  SpeciesConfig,
  WorldEvent,
} from './types';

/** Preferências de IA escolhidas no menu inicial ou na aba IA. */
export interface AiPrefs {
  /** Chamar os modelos de verdade; desligado, os grupos de IA usam a regra local. */
  enabled: boolean;
  /** Modelo usado pelos grupos de IA que não fixaram um modelo próprio. */
  defaultModel: string;
  /** Roteador 9Router escolhido (hostinger, railway...). Vazio = padrão do servidor. */
  routerId?: string;
}

/** Tudo o que define uma simulação antes de ela começar. */
export interface SimConfig {
  /** Preset de origem (ou id do cenário salvo pelo usuário). */
  presetId: string;
  /** Nome exibido no HUD, no histórico e no título do vídeo. */
  name: string;
  rules: SimulationRules;
  species: SpeciesConfig[];
  ai: AiPrefs;
  /** A semente em `rules.seed` foi sorteada pelo app (não escolhida): repetir a run usa ela uma vez só. */
  seedAuto?: boolean;
  /** Duração planejada em gerações (o relógio pausa ao chegar, se a configuração mandar). */
  generations?: number;
}

/** Snapshot enxuto guardado no histórico (sem os pensamentos de IA, que ficam em `thoughts`). */
export type StoredSnapshot = Omit<GenerationSnapshot, 'aiThoughts'>;

/** Uma run gravada: configuração, série temporal, eventos e falas marcantes. */
export interface RunRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Título editável (padrão: nome do cenário + data). */
  title: string;
  presetId: string;
  scenario: ScenarioId;
  config: SimConfig;
  generations: number;
  history: StoredSnapshot[];
  events: WorldEvent[];
  /** Até ~300 pensamentos de IA, os mais recentes por último. */
  thoughts: AiThoughtLog[];
  /** Modelos de IA que participaram. */
  aiModels: string[];
  /** Run terminou (domínio, consenso, extinção) ou foi parada pelo usuário. */
  finished: boolean;
  /** Frase-resumo do resultado, gerada ao salvar. */
  summary: string;
  /** Usuário marcou como favorita. */
  starred?: boolean;
  /** Notas livres do usuário (roteiro do vídeo, observações). */
  notes?: string;
  /** Vídeos gravados desta run e salvos na pasta de vídeos (o saveRun preserva a lista guardada). */
  videos?: Array<{ path: string; mp4Path?: string; format: 'landscape' | 'shorts'; durationMs: number; createdAt: number }>;
  /** Roteiro de narração escrito por IA (o saveRun preserva o guardado, como os vídeos). */
  script?: {
    model: string;
    createdAt: number;
    title: string;
    hook: string;
    segments: Array<{ t: number; text: string }>;
    description: string;
    tags: string[];
    /** Estilo pedido ('documentario' | 'empolgado' | 'curto'). */
    style?: string;
    /** Segundos por geração usados no tempo dos segmentos. */
    secondsPerGeneration?: number;
  };
}

/** Estado do HUD que o estúdio de vídeo desenha por cima da cena 3D. */
export interface VideoOverlayState {
  title: string;
  subtitle: string;
  scenario: ScenarioId;
  /** "Geração", "Rodada", "Ciclo"... conforme o vocabulário do cenário. */
  genLabel: string;
  generation: number;
  /** Grupos vivos, na ordem da legenda. `value` é a métrica principal do cenário. */
  groups: Array<{ id: string; name: string; color: string; count: number; value: number; valueLabel: string }>;
  /** Série da métrica principal por geração (para o mini gráfico). */
  series: Array<{ generation: number; values: Record<string, number> }>;
  /** Últimos eventos (eleição, golpe, domínio...), o mais novo por último. */
  events: WorldEvent[];
  /** Última fala de IA a mostrar como legenda, se houver. */
  thought?: { speaker: string; color: string; text: string; model?: string };
  /** Linha de governo (política): líder, regime, aprovação. */
  governmentLine?: string;
  /** Trecho do roteiro de narração (IA) a mostrar como legenda neste momento. */
  narration?: string;
}
