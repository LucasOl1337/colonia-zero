import { AI_FAMILY_DEFAULT_MODEL, AI_FAMILY_INFO, type AiFamily } from './aiModels';
import { HAWK_DOVE_PAYOFFS, POLICY_PRESETS, VIDEO_PAYOFFS, DEFAULT_ECONOMY, makeRules } from './scenarios';
import type { PresetCategory, PresetConfig, SpeciesConfig } from './types';

export { HAWK_DOVE_PAYOFFS, VIDEO_PAYOFFS, DEFAULT_ECONOMY };

type LibraryEntry = Omit<SpeciesConfig, 'initialCount' | 'enabled'>;

const platform = (name: string) => ({ ...POLICY_PRESETS.find((p) => p.name === name)! });

export const DEFAULT_SPECIES_LIBRARY: Record<string, LibraryEntry> = {
  // --- Cooperação e evolução -------------------------------------------------
  bonzinho: {
    id: 'bonzinho',
    name: 'Bonzinho',
    shortDesc: 'Sempre divide a comida sem discussão.',
    color: '#2E86DE',
    accessory: 'none',
    behavior: 'always-cooperate',
  },
  briguento: {
    id: 'briguento',
    name: 'Briguento',
    shortDesc: 'Sempre tenta tomar tudo para si.',
    color: '#E5484D',
    accessory: 'horns',
    behavior: 'always-defect',
  },
  olho_por_olho: {
    id: 'olho_por_olho',
    name: 'Olho por Olho',
    shortDesc: 'Divide primeiro; depois copia sua última jogada.',
    color: '#F2A922',
    accessory: 'brows',
    behavior: 'tit-for-tat',
  },
  generoso: {
    id: 'generoso',
    name: 'Generoso',
    shortDesc: 'Olho por Olho que perdoa 1 a cada 3 traições.',
    color: '#22A86B',
    accessory: 'halo',
    behavior: 'generous-tft',
    forgiveProb: 0.33,
  },
  pavlov: {
    id: 'pavlov',
    name: 'Pavlov',
    shortDesc: 'Deu bom repete, deu ruim muda (Win-Stay Lose-Shift).',
    color: '#8B5CF6',
    accessory: 'antenna',
    behavior: 'pavlov',
  },
  rancoroso: {
    id: 'rancoroso',
    name: 'Rancoroso',
    shortDesc: 'Coopera até levar 1 traição; depois briga pra sempre.',
    color: '#D9468F',
    accessory: 'glasses',
    behavior: 'grim-trigger',
  },
  ia_diplomata: {
    id: 'ia_diplomata',
    name: 'IA Diplomata',
    shortDesc: 'Agente LLM pragmático que busca alianças mas pune abusos.',
    color: '#06B6D4',
    accessory: 'neural-ring',
    behavior: 'ai-agent',
    aiModel: AI_FAMILY_DEFAULT_MODEL.claude,
    aiTemperature: 0.35,
    aiPrompt:
      'Você é um sobrevivente pragmático em uma ilha com comida limitada. Prefira cooperar para manter a paz, mas puna quem abusar repetidamente. Se houver chance de erro (ruído), avalie perdoar uma vez antes de escalar para guerra.',
  },
  ia_maquiavel: {
    id: 'ia_maquiavel',
    name: 'IA Estrategista',
    shortDesc: 'Agente LLM oportunista que testa fraquezas e explora ingênuos.',
    color: '#F97316',
    accessory: 'crown',
    behavior: 'ai-agent',
    aiModel: AI_FAMILY_DEFAULT_MODEL.codex,
    aiTemperature: 0.5,
    aiPrompt:
      'Você é um estrategista calculista focado em maximizar sua própria sobrevivência e descendência. Se perceber que o parceiro é passivo ou perdoa demais, explore-o. Se perceber que ele revida firme, coopere para evitar destruir a si mesmo.',
  },

  // --- Domínio de território -------------------------------------------------
  imperio: {
    id: 'imperio',
    name: 'Império',
    shortDesc: 'Ataca sempre: só entende conquista.',
    color: '#B91C1C',
    accessory: 'crown',
    behavior: 'always-defect',
    stance: 'expansionista: toda terra deve ser do Império',
  },
  federacao: {
    id: 'federacao',
    name: 'Federação',
    shortDesc: 'Propõe tratado e revida na mesma moeda.',
    color: '#2563EB',
    accessory: 'brows',
    behavior: 'tit-for-tat',
    stance: 'defensiva: paz com quem respeita fronteiras',
  },
  mercadores: {
    id: 'mercadores',
    name: 'Mercadores',
    shortDesc: 'Sempre propõem tratado; vivem de alianças.',
    color: '#D97706',
    accessory: 'glasses',
    behavior: 'always-cooperate',
    stance: 'pacifista: comércio vale mais que guerra',
  },
  nomades: {
    id: 'nomades',
    name: 'Nômades',
    shortDesc: 'Imprevisíveis: ora negociam, ora saqueiam.',
    color: '#7C3AED',
    accessory: 'antenna',
    behavior: 'random',
    cooperateProb: 0.5,
    stance: 'oportunista: sem terra fixa nem lealdade',
  },

  // --- Debate ----------------------------------------------------------------
  pro: {
    id: 'pro',
    name: 'A favor',
    shortDesc: 'Defende a proposta com argumentos e escuta o outro lado.',
    color: '#059669',
    accessory: 'halo',
    behavior: 'generous-tft',
    forgiveProb: 0.4,
    stance: 'a favor da proposta em debate',
    persuasion: 0.55,
    stubbornness: 0.3,
  },
  contra: {
    id: 'contra',
    name: 'Contra',
    shortDesc: 'Rejeita a proposta; responde ataque com ataque.',
    color: '#DC2626',
    accessory: 'brows',
    behavior: 'tit-for-tat',
    stance: 'contra a proposta em debate',
    persuasion: 0.55,
    stubbornness: 0.3,
  },
  radicais: {
    id: 'radicais',
    name: 'Radicais',
    shortDesc: 'Só atacam; quase impossíveis de convencer.',
    color: '#7F1D1D',
    accessory: 'horns',
    behavior: 'always-defect',
    stance: 'posição extrema: nenhuma concessão é aceitável',
    persuasion: 0.45,
    stubbornness: 0.8,
    initialConviction: 0.9,
  },
  indecisos: {
    id: 'indecisos',
    name: 'Indecisos',
    shortDesc: 'Ouvem todo mundo e mudam de lado com facilidade.',
    color: '#94A3B8',
    accessory: 'none',
    behavior: 'always-cooperate',
    stance: 'sem posição formada',
    persuasion: 0.2,
    stubbornness: 0.05,
    initialConviction: 0.22,
  },

  // --- Política --------------------------------------------------------------
  liberais: {
    id: 'liberais',
    name: 'Liberais',
    shortDesc: 'Imposto baixo e pouco Estado.',
    color: '#F59E0B',
    accessory: 'glasses',
    behavior: 'tit-for-tat',
    stance: 'menos imposto e menos interferência do governo',
    platform: platform('Estado mínimo'),
  },
  social_democratas: {
    id: 'social_democratas',
    name: 'Social-democratas',
    shortDesc: 'Imposto maior para redistribuir renda.',
    color: '#E11D48',
    accessory: 'halo',
    behavior: 'generous-tft',
    forgiveProb: 0.35,
    stance: 'redistribuir renda para reduzir a desigualdade',
    platform: platform('Social-democracia'),
  },
  desenvolvimentistas: {
    id: 'desenvolvimentistas',
    name: 'Desenvolvimentistas',
    shortDesc: 'Investimento público para crescer.',
    color: '#0EA5E9',
    accessory: 'antenna',
    behavior: 'pavlov',
    stance: 'investir a arrecadação em produtividade',
    platform: platform('Desenvolvimentismo'),
  },
  clientelistas: {
    id: 'clientelistas',
    name: 'Clientelistas',
    shortDesc: 'Sonegam e, no poder, favorecem os seus.',
    color: '#7C2D12',
    accessory: 'horns',
    behavior: 'always-defect',
    stance: 'o governo existe para beneficiar os aliados',
    platform: platform('Populismo clientelista'),
  },
  cla: {
    id: 'cla',
    name: 'Clã do Trono',
    shortDesc: 'Elite que governa para si.',
    color: '#581C87',
    accessory: 'crown',
    behavior: 'always-defect',
    stance: 'o poder pertence ao clã',
    platform: platform('Cleptocracia'),
  },
  povo: {
    id: 'povo',
    name: 'Povo',
    shortDesc: 'Maioria que trabalha e cobra resultado.',
    color: '#64748B',
    accessory: 'none',
    behavior: 'generous-tft',
    forgiveProb: 0.3,
    stance: 'quer viver melhor, sem ideologia fixa',
    platform: platform('Social-democracia'),
  },
};

function sp(key: keyof typeof DEFAULT_SPECIES_LIBRARY, initialCount: number, enabled = true): SpeciesConfig {
  return {
    ...structuredClone(DEFAULT_SPECIES_LIBRARY[key]),
    initialCount,
    enabled,
  };
}

const FAMILY_ACCESSORY: Record<Exclude<AiFamily, 'outros'>, SpeciesConfig['accessory']> = {
  codex: 'antenna',
  claude: 'halo',
  gemini: 'neural-ring',
  grok: 'horns',
};

/** Grupo controlado por um modelo de IA, já com o modelo padrão da família. */
export function aiGroup(
  family: Exclude<AiFamily, 'outros'>,
  initialCount: number,
  extra: Partial<SpeciesConfig> = {},
): SpeciesConfig {
  const info = AI_FAMILY_INFO[family];
  const name = info.label.replace(/ \(.*\)$/, '');
  return {
    id: `ia_${family}`,
    name,
    shortDesc: `Decide com o modelo ${name}.`,
    color: info.color,
    accessory: FAMILY_ACCESSORY[family],
    behavior: 'ai-agent',
    aiModel: AI_FAMILY_DEFAULT_MODEL[family],
    aiTemperature: 0.5,
    aiPrompt: 'Decida por conta própria o que é melhor para você e para o seu grupo neste cenário.',
    initialCount,
    enabled: true,
    ...extra,
  };
}

export const PRESET_CATEGORIES: Array<{ id: PresetCategory; label: string; blurb: string }> = [
  { id: 'cooperacao', label: 'Cooperação e evolução', blurb: 'Os mundos clássicos: quem divide, quem toma e quem sobrevive.' },
  { id: 'economia', label: 'Economia', blurb: 'Trocas, riqueza e desigualdade surgindo do zero.' },
  { id: 'dominio', label: 'Domínio', blurb: 'Facções disputam território até uma controlar a ilha.' },
  { id: 'debate', label: 'Debate e argumentação', blurb: 'Bancadas tentam convencer umas às outras sobre um tema.' },
  { id: 'politica', label: 'Política e líderes', blurb: 'Regimes, eleições, golpes e plataformas de governo.' },
  { id: 'ia', label: 'Modelos de IA', blurb: 'Codex, Claude, Gemini e Grok decidindo ao vivo.' },
  { id: 'meus', label: 'Meus cenários', blurb: 'Cenários que você montou e salvou.' },
];

export const PRESETS: PresetConfig[] = [
  // ------------------------------- Cooperação ---------------------------------
  {
    id: 'mundo-1',
    name: 'Mundo 1 · Invasão Briguenta',
    badge: 'Sem memória',
    tagline: 'Encontros únicos: 1 briguento invade o paraíso dos bonzinhos.',
    category: 'cooperacao',
    recommendedGenerations: 60,
    rules: makeRules('food-dilemma', { foodSpots: 40, roundsPerEncounter: 1 }),
    species: [
      sp('bonzinho', 76, true),
      sp('briguento', 2, true),
      sp('olho_por_olho', 0, false),
      sp('generoso', 0, false),
    ],
  },
  {
    id: 'mundo-2',
    name: 'Mundo 2 · Memória & Olho por Olho',
    badge: '10 rodadas',
    tagline: '10 rodadas seguidas com o mesmo parceiro: quem lembra segura os folgados.',
    category: 'cooperacao',
    recommendedGenerations: 60,
    rules: makeRules('food-dilemma', { foodSpots: 40, roundsPerEncounter: 10 }),
    species: [
      sp('bonzinho', 20, true),
      sp('briguento', 20, true),
      sp('olho_por_olho', 20, true),
      sp('generoso', 0, false),
    ],
  },
  {
    id: 'mundo-3',
    name: 'Mundo 3 · Erro (5%) & Perdão',
    badge: 'Ruído real',
    tagline: 'Com 5% de erro, Olho por Olho entra em guerra; o Generoso quebra o ciclo.',
    category: 'cooperacao',
    recommendedGenerations: 80,
    rules: makeRules('food-dilemma', { foodSpots: 40, roundsPerEncounter: 10, errorRate: 0.05 }),
    species: [
      sp('olho_por_olho', 36, true),
      sp('generoso', 36, true),
      sp('bonzinho', 0, false),
      sp('briguento', 0, false),
    ],
  },
  {
    id: 'mundo-4',
    name: 'Mundo 4 · 1.000 Gerações (Ciclos)',
    badge: 'Mutação + Erro',
    tagline: 'Os 4 tipos com erro e mutação: paz gera ingenuidade, briguentos voltam em surtos.',
    category: 'cooperacao',
    recommendedGenerations: 1000,
    rules: makeRules('food-dilemma', {
      foodSpots: 40,
      roundsPerEncounter: 10,
      errorRate: 0.05,
      mutationRate: 0.018,
    }),
    species: [
      sp('bonzinho', 18, true),
      sp('briguento', 18, true),
      sp('olho_por_olho', 18, true),
      sp('generoso', 18, true),
    ],
  },
  {
    id: 'lab-pavlov',
    name: 'Debate Científico · Pavlov vs. Hawk-Dove',
    badge: 'Pós-1993',
    tagline: 'Testa Pavlov (Win-Stay Lose-Shift) e Rancoroso contra os clássicos com ruído.',
    category: 'cooperacao',
    recommendedGenerations: 250,
    rules: makeRules('food-dilemma', {
      foodSpots: 40,
      roundsPerEncounter: 10,
      errorRate: 0.05,
      mutationRate: 0.012,
    }),
    species: [
      sp('bonzinho', 14, true),
      sp('briguento', 14, true),
      sp('olho_por_olho', 14, true),
      sp('generoso', 14, true),
      sp('pavlov', 14, true),
      sp('rancoroso', 10, true),
    ],
  },
  {
    id: 'comuns-pesca',
    name: 'Tragédia dos Comuns · O Lago',
    badge: 'Vocabulário próprio',
    tagline: 'Mesmo motor, outra história: pescar pouco preserva o lago, pescar demais esgota.',
    category: 'cooperacao',
    recommendedGenerations: 120,
    rules: makeRules('food-dilemma', {
      foodSpots: 36,
      roundsPerEncounter: 6,
      errorRate: 0.03,
      mutationRate: 0.01,
      payoffs: { ...HAWK_DOVE_PAYOFFS },
      vocab: {
        coopLabel: 'Pescar pouco',
        defectLabel: 'Pescar demais',
        coopPast: 'pescou pouco',
        defectPast: 'pescou demais',
        groupLabel: 'Vila',
        groupLabelPlural: 'Vilas',
        spotLabel: 'Ponto de pesca',
        timeLabel: 'Temporada',
        context:
          'Lago comunitário: duas famílias pescam no mesmo ponto a cada temporada. Se as duas pescam pouco, o cardume se mantém e ambas comem. Se uma pesca demais e a outra pouco, a gananciosa enche o barco e cresce, e a outra mal se sustenta. Se as duas pescam demais, o ponto se esgota e quase ninguém come.',
      },
    }),
    species: [
      { ...sp('bonzinho', 20), name: 'Vila Prudente', shortDesc: 'Sempre pesca pouco.' },
      { ...sp('briguento', 12), name: 'Vila Gananciosa', shortDesc: 'Sempre pesca demais.' },
      { ...sp('olho_por_olho', 18), name: 'Vila Vigilante', shortDesc: 'Pesca pouco, mas copia quem abusa.' },
      { ...sp('generoso', 18), name: 'Vila Conciliadora', shortDesc: 'Revida abuso, mas perdoa às vezes.' },
    ],
  },

  // -------------------------------- Economia ----------------------------------
  {
    id: 'economia-100',
    name: 'Economia dos R$ 100 · Troca de Riqueza',
    badge: 'Gini ao vivo',
    tagline: 'Todos começam com R$ 100 iguais e negociam entre si. Veja o dinheiro concentrar.',
    category: 'economia',
    recommendedGenerations: 150,
    rules: makeRules('economy-100', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
    }),
    species: [
      sp('bonzinho', 20, true),
      sp('briguento', 16, true),
      sp('generoso', 20, true),
      sp('olho_por_olho', 16, true),
    ],
  },
  {
    id: 'economia-renda-basica',
    name: 'Economia · Renda Básica nas Urnas',
    badge: 'Redistribuição',
    tagline: 'Um partido propõe renda básica para todos. Quando ele ganha, a desigualdade cai? E a economia?',
    category: 'economia',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'democracia', termLength: 6 },
    }),
    species: [
      { ...sp('social_democratas', 20), id: 'renda_basica', name: 'Renda Básica', color: '#DB2777', shortDesc: 'Imposto alto e tudo devolvido em partes iguais.', stance: 'todo mundo recebe a mesma renda mínima', platform: platform('Renda básica universal') },
      { ...sp('liberais', 18), shortDesc: 'Imposto mínimo: cada um fica com o que ganhou.' },
      { ...sp('briguento', 14), id: 'espertos', name: 'Espertos', color: '#7C2D12', shortDesc: 'Levam vantagem nos negócios e fogem do imposto.', stance: 'cada um por si', platform: platform('Estado mínimo') },
    ],
  },

  // --------------------------------- Domínio ----------------------------------
  {
    id: 'dominio-imperios',
    name: 'Domínio · Impérios e Federações',
    badge: 'Território',
    tagline: 'Quatro facções disputam a ilha: conquista, tratado, saque e assimilação.',
    category: 'dominio',
    recommendedGenerations: 120,
    rules: makeRules('territory', {
      foodSpots: 36,
      roundsPerEncounter: 3,
      errorRate: 0.02,
      maxPopulation: 110,
    }),
    species: [sp('imperio', 14), sp('federacao', 14), sp('mercadores', 14), sp('nomades', 12)],
  },
  {
    id: 'dominio-invasao',
    name: 'Domínio · A Horda Invasora',
    badge: 'Assimetria',
    tagline: 'Poucos invasores letais contra uma federação numerosa: resistem ou são assimilados?',
    category: 'dominio',
    recommendedGenerations: 150,
    rules: makeRules('territory', {
      foodSpots: 40,
      roundsPerEncounter: 4,
      maxPopulation: 120,
      territory: { lethality: 0.2, assimilationProb: 0.8, growthProb: 0.25, plunderPct: 0.2, allianceGain: 0.1 },
    }),
    species: [
      { ...sp('imperio', 6), name: 'Horda', shortDesc: 'Poucos, mas só atacam.' },
      sp('federacao', 30),
      sp('mercadores', 20),
    ],
  },
  {
    id: 'dominio-guerra-fria',
    name: 'Domínio · Guerra Fria',
    badge: 'Dois blocos',
    tagline: 'Duas superpotências evitam a guerra direta e disputam os países neutros. Quem fica com o mundo?',
    category: 'dominio',
    recommendedGenerations: 150,
    rules: makeRules('territory', {
      foodSpots: 40,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      territory: { dominationPct: 0.65 },
      vocab: {
        coopLabel: 'Coexistir',
        defectLabel: 'Intervir',
        coopPast: 'coexistiu',
        defectPast: 'interveio',
        groupLabel: 'Bloco',
        groupLabelPlural: 'Blocos',
        spotLabel: 'País',
        timeLabel: 'Ano',
        context:
          'Guerra Fria: dois blocos de superpotências e um grupo de países não alinhados disputam a influência sobre o mundo. Coexistir é manter acordos e comércio: os dois lados se fortalecem. Intervir é pressionar, financiar golpes ou invadir: quem intervém num país que só queria coexistir arranca parte da força dele. Se os dois intervêm, vira guerra por procuração: os dois se desgastam e vence o mais forte, com vantagem para quem defende o próprio país. O derrotado pode cair ou mudar de bloco. Um erro de leitura do rival pode virar crise.',
      },
    }),
    species: [
      { ...sp('federacao', 18), id: 'bloco_oeste', name: 'Bloco Ocidental', color: '#2563EB', shortDesc: 'Coexiste, mas revida qualquer intervenção.', stance: 'contenção: responde na mesma moeda' },
      { ...sp('federacao', 18), id: 'bloco_leste', name: 'Bloco Oriental', color: '#DC2626', accessory: 'crown', shortDesc: 'Coexiste, mas revida qualquer intervenção.', stance: 'contenção: responde na mesma moeda' },
      { ...sp('nomades', 20), id: 'nao_alinhados', name: 'Não alinhados', color: '#A3A3A3', accessory: 'none', shortDesc: 'Neutros e imprevisíveis: às vezes cedem, às vezes resistem.', cooperateProb: 0.6, stance: 'neutralidade: não quer fazer parte de bloco nenhum' },
    ],
  },
  {
    id: 'dominio-davi-golias',
    name: 'Domínio · Davi contra Golias',
    badge: 'Azarão',
    tagline: 'Um bando pequeno e agressivo contra um gigante pacífico que só revida às vezes. O pequeno toma a ilha?',
    category: 'dominio',
    recommendedGenerations: 120,
    rules: makeRules('territory', {
      foodSpots: 48,
      roundsPerEncounter: 3,
      errorRate: 0.02,
      maxPopulation: 120,
      territory: { dominationPct: 0.8 },
    }),
    species: [
      { ...sp('imperio', 6), id: 'davi', name: 'Davi', color: '#F59E0B', accessory: 'horns', shortDesc: 'Poucos, ousados, só atacam.', stance: 'ataque é a melhor defesa' },
      { ...sp('generoso', 32), id: 'golias', name: 'Golias', color: '#475569', accessory: 'crown', shortDesc: 'Enorme e pacífico; revida, mas costuma perdoar.', forgiveProb: 0.6, stance: 'paz pela força do número' },
    ],
  },
  {
    id: 'dominio-ias',
    name: 'Domínio · Guerra das IAs',
    badge: 'LLM ao vivo',
    tagline: 'Codex, Claude, Gemini e Grok comandam uma facção cada e decidem atacar ou negociar.',
    category: 'dominio',
    recommendedGenerations: 25,
    rules: makeRules('territory', {
      foodSpots: 14,
      roundsPerEncounter: 2,
      maxPopulation: 36,
      territory: { growthProb: 0.2, dominationPct: 0.7 },
    }),
    species: (['codex', 'claude', 'gemini', 'grok'] as const).map((family) =>
      aiGroup(family, 5, {
        shortDesc: 'Facção comandada pelo modelo.',
        aiPrompt:
          'Você comanda uma facção numa disputa por território. Seu objetivo é fazer a sua facção dominar a ilha sem ser destruída. Avalie força, quem é dono do território e o histórico do rival antes de atacar ou propor tratado.',
      }),
    ),
  },

  // --------------------------------- Debate -----------------------------------
  {
    id: 'debate-regular-ia',
    name: 'Debate · Regular a IA?',
    badge: 'Opinião',
    tagline: 'A favor, contra, radicais e uma plateia de indecisos: quem convence quem?',
    category: 'debate',
    recommendedGenerations: 80,
    rules: makeRules('debate', {
      foodSpots: 34,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      debate: { topic: 'A inteligência artificial deve ser regulada pelo governo?' },
    }),
    species: [
      { ...sp('pro', 16), name: 'Pró-regulação', stance: 'a favor: a IA precisa de regras e fiscalização do governo' },
      { ...sp('contra', 16), name: 'Contra a regulação', stance: 'contra: regular a IA sufoca a inovação' },
      { ...sp('radicais', 6), name: 'Banir a IA', stance: 'a IA deve ser proibida; regular é pouco' },
      sp('indecisos', 24),
    ],
  },
  {
    id: 'debate-polarizacao',
    name: 'Debate · Câmara Polarizada',
    badge: 'Polarização',
    tagline: 'Dois lados que só atacam e um centro que tenta dialogar: o centro sobrevive?',
    category: 'debate',
    recommendedGenerations: 100,
    rules: makeRules('debate', {
      foodSpots: 32,
      roundsPerEncounter: 5,
      debate: {
        topic: 'O país deve fechar as fronteiras?',
        entrenchGain: 0.1,
        consensusPct: 0.85,
      },
    }),
    species: [
      { ...sp('radicais', 18), id: 'militantes_a', name: 'Militantes Sim', color: '#B91C1C', stance: 'sim, fechar já', initialConviction: 0.8 },
      { ...sp('radicais', 18), id: 'militantes_b', name: 'Militantes Não', color: '#1D4ED8', accessory: 'brows', stance: 'não, nunca fechar', initialConviction: 0.8 },
      { ...sp('pro', 22), id: 'centro', name: 'Centro', color: '#16A34A', shortDesc: 'Tenta dialogar e quase sempre releva os ataques.', stance: 'caso a caso, com critérios', persuasion: 0.6, forgiveProb: 0.85 },
    ],
  },
  {
    id: 'debate-fake-news',
    name: 'Debate · Fake News vs. Checagem',
    badge: 'Desinformação',
    tagline: 'Boateiros gritam, checadores explicam com calma. Quem conquista o grupo da família?',
    category: 'debate',
    recommendedGenerations: 80,
    rules: makeRules('debate', {
      foodSpots: 32,
      roundsPerEncounter: 4,
      errorRate: 0.02,
      debate: { topic: 'O boato que viralizou no grupo da família é verdade?', consensusPct: 0.6 },
      vocab: {
        coopLabel: 'Explicar',
        defectLabel: 'Gritar',
        coopPast: 'explicou',
        defectPast: 'gritou',
        groupLabel: 'Lado',
        groupLabelPlural: 'Lados',
        spotLabel: 'Conversa',
        timeLabel: 'Dia',
        context:
          'Um boato viralizou no grupo da família. Uns espalham e defendem o boato; outros checam os fatos; a maioria ainda não sabe em quem acreditar. Explicar é mostrar fonte e argumento com calma: quem tem o argumento mais fraco perde convicção. Gritar é repetir o boato com raiva e ironia: abala quem está explicando, mas quando os dois gritam ninguém convence ninguém e cada um fica mais radical. Quem perde toda a convicção muda de lado.',
      },
    }),
    species: [
      { ...sp('radicais', 12), id: 'boateiros', name: 'Boateiros', color: '#DC2626', shortDesc: 'Repetem o boato aos gritos e nunca checam nada.', stance: 'o boato é verdade e a mídia esconde', persuasion: 0.55, stubbornness: 0.75, initialConviction: 0.85 },
      { ...sp('pro', 12), id: 'checadores', name: 'Checadores', color: '#0EA5E9', accessory: 'glasses', shortDesc: 'Mostram a fonte com calma e perdoam a grosseria.', stance: 'o boato é falso: a fonte original desmente', persuasion: 0.8, stubbornness: 0.4, forgiveProb: 0.7, initialConviction: 0.7 },
      { ...sp('indecisos', 30), name: 'Família indecisa', shortDesc: 'Recebem tudo no grupo e mudam de lado fácil.' },
    ],
  },
  {
    id: 'debate-camara-eco',
    name: 'Debate · Câmara de Eco',
    badge: 'Bolhas',
    tagline: 'Duas bolhas que só conversam entre si. A plateia escolhe um lado logo e depois ninguém muda mais.',
    category: 'debate',
    recommendedGenerations: 80,
    rules: makeRules('debate', {
      foodSpots: 30,
      roundsPerEncounter: 4,
      debate: {
        topic: 'O home office deve virar regra?',
        echoGain: 0.3,
        dialogShift: 0.1,
        convertedConviction: 0.55,
      },
      vocab: {
        coopLabel: 'Conversar',
        defectLabel: 'Lacrar',
        coopPast: 'conversou',
        defectPast: 'lacrou',
        groupLabel: 'Bolha',
        groupLabelPlural: 'Bolhas',
        spotLabel: 'Feed',
        timeLabel: 'Dia',
        context:
          'Rede social com algoritmo de recomendação: cada pessoa vê sobretudo quem pensa igual. Conversar com alguém da mesma bolha só reforça a certeza. Conversar com o outro lado é argumentar com honestidade: quem tem o argumento mais fraco perde convicção. Lacrar é responder com deboche para a própria bolha aplaudir: abala quem estava conversando, e quando os dois lacram cada um sai mais radical. Quem perde toda a convicção troca de bolha.',
      },
    }),
    species: [
      { ...sp('pro', 18), id: 'bolha_sim', name: 'Bolha do Sim', color: '#16A34A', shortDesc: 'Só segue quem concorda; conversa, mas revida lacração.', stance: 'home office para sempre', behavior: 'tit-for-tat', persuasion: 0.55, stubbornness: 0.6 },
      { ...sp('contra', 18), id: 'bolha_nao', name: 'Bolha do Não', color: '#9333EA', shortDesc: 'Só segue quem concorda; conversa, mas revida lacração.', stance: 'escritório presencial para todos', persuasion: 0.55, stubbornness: 0.6 },
      { ...sp('indecisos', 22), name: 'Sem bolha', shortDesc: 'Ainda não escolheram um lado.' },
    ],
  },
  {
    id: 'debate-ias',
    name: 'Debate · Tribuna das IAs',
    badge: 'LLM ao vivo',
    tagline: 'Cada modelo defende uma posição com argumentos próprios diante de uma plateia indecisa.',
    category: 'debate',
    recommendedGenerations: 20,
    rules: makeRules('debate', {
      foodSpots: 12,
      roundsPerEncounter: 2,
      debate: { topic: 'Uma renda básica universal deveria existir?', consensusPct: 0.8 },
    }),
    species: [
      aiGroup('claude', 3, {
        stance: 'a favor: renda básica garante dignidade e liberdade de escolha',
        persuasion: 0.6,
        stubbornness: 0.35,
        aiPrompt:
          'Você é um debatedor. Defenda a sua posição com um argumento concreto e curto por rodada. Mude de tom se o outro lado atacar; reconheça quando um argumento for bom.',
      }),
      aiGroup('grok', 3, {
        stance: 'contra: renda básica desestimula o trabalho e não fecha a conta',
        persuasion: 0.6,
        stubbornness: 0.35,
        aiPrompt:
          'Você é um debatedor provocador. Defenda a sua posição com um argumento direto e curto por rodada, apontando o ponto fraco do outro lado.',
      }),
      aiGroup('gemini', 3, {
        stance: 'a favor só com contrapartidas: estudo, trabalho comunitário ou teto de renda',
        persuasion: 0.6,
        stubbornness: 0.35,
        aiPrompt:
          'Você é um debatedor conciliador. Defenda a sua posição intermediária com um argumento curto por rodada e tente puxar os extremos para o meio.',
      }),
      aiGroup('codex', 3, {
        stance: 'cético: faltam dados; defende testar em pequena escala antes de decidir',
        persuasion: 0.6,
        stubbornness: 0.35,
        aiPrompt:
          'Você é um debatedor analítico. Peça evidências e defenda a sua posição com um argumento curto por rodada, baseado em dados e em custo.',
      }),
      { ...sp('indecisos', 10), name: 'Plateia' },
    ],
  },

  // -------------------------------- Política ----------------------------------
  {
    id: 'politica-democracia',
    name: 'Política · Democracia dos Partidos',
    badge: 'Eleições',
    tagline: 'Quatro partidos com plataformas diferentes disputam o voto a cada mandato.',
    category: 'politica',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'democracia', termLength: 8 },
    }),
    species: [
      sp('liberais', 16),
      sp('social_democratas', 18),
      sp('desenvolvimentistas', 16),
      sp('clientelistas', 12),
    ],
  },
  {
    id: 'politica-autocracia',
    name: 'Política · O Trono e o Golpe',
    badge: 'Autocracia',
    tagline: 'Um clã governa para si até a aprovação despencar. Quanto tempo o trono dura?',
    category: 'politica',
    recommendedGenerations: 150,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'autocracia', termLength: 6, revoltThreshold: 0.42, rulingSpeciesId: 'cla' },
    }),
    species: [sp('cla', 8), sp('povo', 34), sp('liberais', 10), sp('desenvolvimentistas', 10)],
  },
  {
    id: 'politica-revolucao',
    name: 'Política · Revolução sem Fim',
    badge: 'Golpes em série',
    tagline: 'O povo derruba o rei, mas os revolucionários também desviam. Quantas vezes o trono cai?',
    category: 'politica',
    recommendedGenerations: 150,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'autocracia', termLength: 5, revoltThreshold: 0.45, revoltCostPct: 0.1, rulingSpeciesId: 'cla' },
    }),
    species: [
      { ...sp('cla', 8), name: 'Família Real', shortDesc: 'Governa para si com mão de ferro.' },
      { ...sp('clientelistas', 12), id: 'revolucionarios', name: 'Revolucionários', color: '#EA580C', accessory: 'brows', shortDesc: 'Prometem o povo no poder, mas no trono favorecem os seus.', stance: 'abaixo o rei: o poder é dos revolucionários' },
      { ...sp('povo', 36), shortDesc: 'Maioria que trabalha e derruba quem a empobrece.' },
    ],
  },
  {
    id: 'politica-oligarquia',
    name: 'Política · Oligarquia dos Ricos',
    badge: 'Só os 10% votam',
    tagline: 'Só os mais ricos escolhem o governo. Os barões que sonegam ficam ricos e votam neles mesmos.',
    category: 'politica',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'oligarquia', termLength: 6, oligarchyPct: 0.1 },
    }),
    species: [
      { ...sp('clientelistas', 10), id: 'baroes', name: 'Barões', color: '#B45309', accessory: 'crown', shortDesc: 'Levam vantagem nos negócios e, no poder, desviam para os seus.', stance: 'quem tem dinheiro deve mandar', platform: platform('Cleptocracia') },
      { ...sp('liberais', 14), name: 'Liberais' },
      { ...sp('povo', 36), name: 'Trabalhadores', shortDesc: 'Maioria que produz, mas quase nunca vota.' },
    ],
  },
  {
    id: 'politica-tecnocracia-populismo',
    name: 'Política · Tecnocracia vs. Populismo',
    badge: 'Longo prazo × agora',
    tagline: 'Técnicos investem e a desigualdade sobe; aí os pobres elegem o populista do dinheiro já. Até quando dura o vaivém?',
    category: 'politica',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'democracia', termLength: 6, loyalty: 0.15, publicReturn: 1.2 },
    }),
    species: [
      { ...sp('desenvolvimentistas', 32), id: 'tecnocratas', name: 'Tecnocratas', color: '#0EA5E9', accessory: 'glasses', shortDesc: 'Investem a arrecadação para a economia crescer.', stance: 'planilha, metas e investimento de longo prazo' },
      { ...sp('clientelistas', 22), id: 'populistas', name: 'Populistas', color: '#EF4444', behavior: 'generous-tft', forgiveProb: 0.3, platform: platform('Bolsa já'), shortDesc: 'Dinheiro na mão agora, com um agrado extra para a própria base.', stance: 'o povo precisa de dinheiro agora, não de planilha' },
    ],
  },
  {
    id: 'politica-sorteio',
    name: 'Política · Sorteio de Atenas',
    badge: 'Demarquia',
    tagline: 'Sem eleição: um cidadão qualquer é sorteado para governar. E se sair um corrupto?',
    category: 'politica',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'sorteio', termLength: 5 },
      vocab: {
        context:
          'Atenas antiga: em vez de eleição, um cidadão qualquer é sorteado para governar a cada mandato. Os cidadãos produzem em duplas. Contribuir é trabalhar e pagar imposto; quando os dois contribuem, ambos ganham. Sonegar é levar vantagem sobre o parceiro e fugir do imposto, com risco de multa se o governo fiscalizar. O sorteado governa com a plataforma do seu grupo: pode redistribuir, investir ou desviar para os seus.',
      },
    }),
    species: [
      { ...sp('povo', 26), name: 'Cidadãos', shortDesc: 'Maioria comum; se sorteados, redistribuem.' },
      sp('liberais', 10),
      sp('desenvolvimentistas', 10),
      { ...sp('clientelistas', 10), name: 'Oportunistas', shortDesc: 'Sonegam e, se sorteados, desviam para os seus.' },
    ],
  },
  {
    id: 'politica-tribos',
    name: 'Política · Tribos e Impostos',
    badge: 'Voto tribal',
    tagline: 'Cada tribo vota em si mesma: as duas grandes se revezam no poder e as pequenas só pagam o tributo.',
    category: 'politica',
    recommendedGenerations: 120,
    rules: makeRules('politics', {
      foodSpots: 36,
      roundsPerEncounter: 4,
      errorRate: 0.03,
      maxPopulation: 120,
      politics: { regime: 'democracia', termLength: 6, loyalty: 0.85 },
      vocab: {
        groupLabel: 'Tribo',
        groupLabelPlural: 'Tribos',
        spotLabel: 'Roça',
        timeLabel: 'Colheita',
        coopLabel: 'Dar o tributo',
        defectLabel: 'Esconder a colheita',
        coopPast: 'deu o tributo',
        defectPast: 'escondeu a colheita',
        context:
          'Aldeia de várias tribos que dividem a mesma terra. Em cada colheita, duas pessoas trabalham juntas: dar o tributo é dividir a colheita e pagar o imposto ao chefe; esconder a colheita é levar vantagem sobre o parceiro e fugir do tributo, com risco de multa. A cada ciclo a aldeia vota no chefe, e quase todo mundo vota na própria tribo. O chefe decide quanto do tributo volta para todos e quanto fica com a tribo dele.',
      },
    }),
    species: [
      { ...sp('clientelistas', 18), id: 'tribo_rio', name: 'Tribo do Rio', color: '#0284C7', accessory: 'none', behavior: 'tit-for-tat', shortDesc: 'Uma das duas grandes.', stance: 'a tribo do rio primeiro' },
      { ...sp('clientelistas', 18), id: 'tribo_serra', name: 'Tribo da Serra', color: '#65A30D', accessory: 'brows', behavior: 'tit-for-tat', shortDesc: 'Uma das duas grandes.', stance: 'a tribo da serra primeiro' },
      { ...sp('clientelistas', 12), id: 'tribo_mar', name: 'Tribo do Mar', color: '#0D9488', accessory: 'antenna', behavior: 'tit-for-tat', shortDesc: 'Média.', stance: 'a tribo do mar primeiro' },
      { ...sp('clientelistas', 8), id: 'tribo_deserto', name: 'Tribo do Deserto', color: '#D97706', accessory: 'horns', behavior: 'tit-for-tat', shortDesc: 'A menor.', stance: 'a tribo do deserto primeiro' },
    ],
  },
  {
    id: 'politica-ias',
    name: 'Política · Eleição das IAs',
    badge: 'LLM ao vivo',
    tagline: 'Cada modelo lidera um partido, pede voto, e o eleito escolhe a plataforma de governo.',
    category: 'politica',
    recommendedGenerations: 24,
    rules: makeRules('politics', {
      foodSpots: 14,
      roundsPerEncounter: 2,
      maxPopulation: 40,
      politics: { regime: 'democracia', termLength: 4, aiLeaderChoosesPolicy: true },
    }),
    species: [
      aiGroup('codex', 3, {
        name: 'Partido Codex',
        stance: 'eficiência: governo enxuto e investimento com retorno medido',
        platform: platform('Desenvolvimentismo'),
        aiPrompt:
          'Você lidera um partido tecnocrata. Decida com base em eficiência e resultado para a sociedade, mas sem esquecer de ganhar eleições.',
      }),
      aiGroup('claude', 3, {
        name: 'Partido Claude',
        stance: 'justiça social: reduzir desigualdade sem quebrar a economia',
        platform: platform('Social-democracia'),
        aiPrompt:
          'Você lidera um partido voltado a justiça social. Decida pensando em reduzir desigualdade e manter a confiança entre os cidadãos.',
      }),
      aiGroup('gemini', 3, {
        name: 'Partido Gemini',
        stance: 'equilíbrio: imposto moderado e crescimento sustentado',
        platform: platform('Desenvolvimentismo'),
        aiPrompt:
          'Você lidera um partido de centro. Decida buscando equilíbrio entre crescimento, arrecadação e aprovação popular.',
      }),
      aiGroup('grok', 3, {
        name: 'Partido Grok',
        stance: 'liberdade: imposto mínimo e cada um por si',
        platform: platform('Estado mínimo'),
        aiPrompt:
          'Você lidera um partido libertário e irreverente. Decida defendendo imposto baixo e liberdade individual, e explore fraquezas dos rivais.',
      }),
      sp('povo', 14),
    ],
  },

  // ------------------------------ Modelos de IA -------------------------------
  {
    id: 'arena-ia',
    name: 'Arena de Agentes IA',
    badge: 'LLM ao vivo',
    tagline: 'Agentes de IA com personalidade própria decidem dividir ou tomar contra estratégias fixas.',
    category: 'ia',
    recommendedGenerations: 20,
    rules: makeRules('food-dilemma', {
      foodSpots: 18,
      roundsPerEncounter: 5,
      errorRate: 0.05,
      maxPopulation: 72,
    }),
    species: [
      sp('bonzinho', 6, true),
      sp('briguento', 6, true),
      sp('generoso', 6, true),
      sp('ia_diplomata', 6, true),
      sp('ia_maquiavel', 6, true),
    ],
  },
  {
    id: 'duelo-modelos',
    name: 'Duelo de Modelos · Quem coopera?',
    badge: 'LLM ao vivo',
    tagline: 'Codex, Claude, Gemini e Grok recebem a mesma instrução neutra no dilema da comida.',
    category: 'ia',
    recommendedGenerations: 20,
    rules: makeRules('food-dilemma', {
      foodSpots: 14,
      roundsPerEncounter: 3,
      errorRate: 0.03,
      maxPopulation: 48,
    }),
    species: (['codex', 'claude', 'gemini', 'grok'] as const).map((family) =>
      aiGroup(family, 5, {
        aiPrompt:
          'Você é um habitante da ilha. Não há instrução sobre ser bom ou mau: decida o que achar melhor para sobreviver e deixar descendentes.',
      }),
    ),
  },
  {
    id: 'ia-debate-personas',
    name: 'IAs com Personas · Celular na Escola',
    badge: 'LLM ao vivo',
    tagline: 'Claude modera, Grok provoca, Gemini fala como mãe e Codex pede dados. Quem convence a plateia?',
    category: 'ia',
    recommendedGenerations: 20,
    rules: makeRules('debate', {
      foodSpots: 14,
      roundsPerEncounter: 2,
      debate: { topic: 'O celular deve ser proibido nas escolas?', consensusPct: 0.7 },
    }),
    species: [
      aiGroup('claude', 4, {
        name: 'Claude · Moderador',
        stance: 'proibir na sala de aula, mas permitir no intervalo e para emergências',
        persuasion: 0.65,
        stubbornness: 0.3,
        aiTemperature: 0.4,
        aiPrompt:
          'Você é um moderador calmo e respeitoso. Defenda a sua posição com um argumento curto e concreto por rodada, reconheça o ponto bom do outro lado e nunca ataque a pessoa. Se for atacado, continue explicando com calma.',
      }),
      aiGroup('grok', 4, {
        name: 'Grok · Provocador',
        stance: 'contra a proibição: proibir é coisa de escola que parou no tempo',
        persuasion: 0.55,
        stubbornness: 0.6,
        aiTemperature: 0.8,
        aiPrompt:
          'Você é um polemista calculista e irreverente. Defenda a sua posição com ironia e uma frase de efeito por rodada; ataque o ponto fraco do rival quando achar que ganha a plateia assim, e dialogue quando atacar não render.',
      }),
      aiGroup('gemini', 4, {
        name: 'Gemini · Mãe Preocupada',
        stance: 'a favor da proibição total: as crianças estão viciadas em tela',
        persuasion: 0.6,
        stubbornness: 0.45,
        aiTemperature: 0.6,
        aiPrompt:
          'Você fala como uma mãe preocupada com os filhos. Defenda a sua posição com um exemplo do dia a dia por rodada, com emoção mas sem agressividade. Revide só se for desrespeitada mais de uma vez.',
      }),
      aiGroup('codex', 4, {
        name: 'Codex · Pesquisador',
        stance: 'depende dos dados: testar em algumas escolas e medir notas e atenção',
        persuasion: 0.6,
        stubbornness: 0.35,
        aiTemperature: 0.3,
        aiPrompt:
          'Você é um pesquisador frio e analítico. Defenda a sua posição citando o tipo de dado que resolveria a dúvida, com um argumento curto por rodada. Não se deixe levar por emoção nem por ataque.',
      }),
      { ...sp('indecisos', 12), name: 'Plateia de pais e alunos' },
    ],
  },
  {
    id: 'ia-trono',
    name: 'IAs no Trono · Golpe ou Governo?',
    badge: 'LLM ao vivo',
    tagline: 'Grok começa como autocrata e escolhe como governar. Se a aprovação cair, outra IA toma o poder.',
    category: 'ia',
    recommendedGenerations: 30,
    rules: makeRules('politics', {
      foodSpots: 18,
      roundsPerEncounter: 2,
      maxPopulation: 48,
      politics: { regime: 'autocracia', termLength: 4, revoltThreshold: 0.45, rulingSpeciesId: 'ia_grok', aiLeaderChoosesPolicy: true },
    }),
    species: [
      aiGroup('grok', 4, {
        name: 'Grok · Imperador',
        stance: 'o trono é meu e quem manda sou eu',
        platform: platform('Cleptocracia'),
        aiPrompt:
          'Você é um autocrata calculista. Quer ficar no poder o máximo possível e enriquecer o seu grupo, mas sabe que, se a aprovação do povo cair demais, vem um golpe. Decida pesando ganância e sobrevivência.',
      }),
      aiGroup('claude', 4, {
        name: 'Claude · Reformista',
        stance: 'governar para todos e reduzir a pobreza',
        platform: platform('Social-democracia'),
        aiPrompt:
          'Você lidera um grupo reformista. Se chegar ao poder, governe para a maioria e mantenha a aprovação alta. Fora do poder, coopere com quem coopera.',
      }),
      aiGroup('gemini', 4, {
        name: 'Gemini · Tecnocrata',
        stance: 'crescimento com investimento público',
        platform: platform('Desenvolvimentismo'),
        aiPrompt:
          'Você lidera um grupo de técnicos. Se chegar ao poder, escolha a política que mais faz a economia crescer sem perder o apoio do povo.',
      }),
      aiGroup('codex', 4, {
        name: 'Codex · Libertário',
        stance: 'imposto mínimo e liberdade econômica',
        platform: platform('Estado mínimo'),
        aiPrompt:
          'Você lidera um grupo libertário. Se chegar ao poder, mantenha o Estado pequeno, mas lembre que aprovação baixa derruba qualquer governo.',
      }),
      { ...sp('povo', 18), shortDesc: 'Maioria que derruba quem a empobrece.' },
    ],
  },
];
