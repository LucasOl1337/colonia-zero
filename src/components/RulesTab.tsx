import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { HAWK_DOVE_PAYOFFS, VIDEO_PAYOFFS } from '../engine/presets';
import { DEFAULT_VOCAB, REGIME_INFO, hasFixedPopulation, usesWealth } from '../engine/scenarios';
import type {
  DebateRules,
  EconomyRules,
  FoodPayoffs,
  PoliticsRules,
  RegimeKind,
  ScenarioVocab,
  SimulationRules,
  SocietyRules,
  SpeciesConfig,
  TerritoryRules,
} from '../engine/types';
import './setup.css';
import { TouchRange } from './TouchRange';

export const pct = (v: number) => `${Math.round(v * 100)}%`;

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  hint?: string;
  /** Marca curta ao lado do rótulo (por exemplo, "ao reiniciar"). */
  tag?: string;
  onChange: (v: number) => void;
}

/** Slider com rótulo, valor formatado e dica curta. Compartilhado pelas abas e pelo menu inicial. */
export const SliderField: React.FC<SliderFieldProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  hint,
  tag,
  onChange,
}) => (
  <label className="slider-field">
    <div className="slider-label">
      <span>
        {label}
        {tag && <em className="cz-tag">{tag}</em>}
      </span>
      <strong>{format ? format(value) : value}</strong>
    </div>
    <TouchRange min={min} max={max} step={step} value={value} onValue={onChange} />
    {hint && <small className="cz-hint">{hint}</small>}
  </label>
);

interface RulesTabProps {
  rules: SimulationRules;
  onChangeRules: (next: SimulationRules) => void;
  mode?: 'live' | 'draft';
  /** Grupos que podem começar no poder (autocracia). */
  speciesForRuling?: SpeciesConfig[];
}

const VOCAB_FIELDS: Array<{ key: keyof ScenarioVocab; label: string; hint: string }> = [
  { key: 'coopLabel', label: 'Jogada branda', hint: 'Infinitivo: "Dividir"' },
  { key: 'defectLabel', label: 'Jogada dura', hint: 'Infinitivo: "Tomar"' },
  { key: 'coopPast', label: 'Branda no passado', hint: '"dividiu"' },
  { key: 'defectPast', label: 'Dura no passado', hint: '"tomou"' },
  { key: 'groupLabel', label: 'Nome do grupo', hint: '"Espécie", "Partido"' },
  { key: 'groupLabelPlural', label: 'Plural do grupo', hint: '"Espécies"' },
  { key: 'spotLabel', label: 'Ponto de encontro', hint: '"Montinho", "Tribuna"' },
  { key: 'timeLabel', label: 'Passo de tempo', hint: '"Geração", "Ano"' },
];

export const RulesTab: React.FC<RulesTabProps> = ({ rules, onChangeRules, mode = 'live', speciesForRuling }) => {
  const [vocabOpen, setVocabOpen] = useState(false);
  const live = mode === 'live';
  const restartTag = live ? 'ao reiniciar' : undefined;
  const v = rules.vocab;
  const scenario = rules.scenario;

  const patch = (partial: Partial<SimulationRules>) => onChangeRules({ ...rules, ...partial });
  const patchPayoff = (p: Partial<FoodPayoffs>) => patch({ payoffs: { ...rules.payoffs, ...p } });
  const patchEconomy = (p: Partial<EconomyRules>) => patch({ economy: { ...rules.economy, ...p } });
  const patchTerritory = (p: Partial<TerritoryRules>) => patch({ territory: { ...rules.territory, ...p } });
  const patchDebate = (p: Partial<DebateRules>) => patch({ debate: { ...rules.debate, ...p } });
  const patchPolitics = (p: Partial<PoliticsRules>) => patch({ politics: { ...rules.politics, ...p } });
  const patchVocab = (p: Partial<ScenarioVocab>) => patch({ vocab: { ...rules.vocab, ...p } });
  const patchSocieties = (p: Partial<SocietyRules>) => patch({ societies: { ...rules.societies, ...p } });
  const isSocieties = scenario === 'societies';
  const soc = rules.societies;

  const setSeed = (seed: number | undefined) => {
    const next: SimulationRules = { ...rules };
    if (seed === undefined) delete next.seed;
    else next.seed = seed;
    onChangeRules(next);
  };

  const isVideo = (Object.keys(VIDEO_PAYOFFS) as Array<keyof FoodPayoffs>).every(
    (k) => rules.payoffs[k] === VIDEO_PAYOFFS[k],
  );
  const isHawkDove = (Object.keys(HAWK_DOVE_PAYOFFS) as Array<keyof FoodPayoffs>).every(
    (k) => rules.payoffs[k] === HAWK_DOVE_PAYOFFS[k],
  );
  const c = v.coopLabel.toLowerCase();
  const d = v.defectLabel.toLowerCase();
  const pol = rules.politics;
  const money = (n: number) => `R$ ${n}`;

  return (
    <div className={`tab-stack cz-rules ${live ? '' : 'is-draft'}`}>
      {live && (
        <div className="section-head">
          <span className="section-hint">Mudanças valem já no próximo ciclo; as marcadas valem ao reiniciar.</span>
        </div>
      )}

      {/* ------------------------------ Geral ------------------------------ */}
      <div className="rules-group">
        <div className="group-title">Ambiente</div>
        <small className="cz-hint">{isSocieties ? 'Defina o tamanho da ilha e quantas pessoas cabem nela.' : 'Escolha quantas duplas podem se encontrar por ciclo e quanto tempo dura cada encontro.'} No celular, arraste para os lados para ajustar.</small>
        <SliderField
          label={`${v.spotLabel}s (pontos de encontro)`}
          value={rules.foodSpots}
          min={4}
          max={80}
          tag={isSocieties ? restartTag : undefined}
          hint={isSocieties ? 'Parcelas de terra da ilha, repartidas entre as sociedades e o vale.' : 'Cada ponto recebe até duas pessoas por ciclo.'}
          onChange={(n) => patch({ foodSpots: n })}
        />
        <SliderField
          label="População máxima"
          value={rules.maxPopulation}
          min={10}
          max={isSocieties ? 600 : 400}
          step={5}
          hint={
            isSocieties
              ? 'Teto da ilha; cada sociedade cresce até a fatia proporcional à terra que controla.'
              : hasFixedPopulation(scenario)
                ? 'Teto de segurança; neste cenário a população não cresce.'
                : 'Teto de nascimentos.'
          }
          onChange={(n) => patch({ maxPopulation: n })}
        />
        {!isSocieties && (<>
        <SliderField
          label="Rodadas por encontro (memória)"
          value={rules.roundsPerEncounter}
          min={1}
          max={15}
          hint="Mais rodadas = a dupla lembra o que o outro fez."
          onChange={(n) => patch({ roundsPerEncounter: n })}
        />
        <SliderField
          label="Erro acidental (ruído)"
          value={rules.errorRate}
          min={0}
          max={0.25}
          step={0.01}
          format={pct}
          hint={`Chance de querer ${c} e acabar fazendo "${d}" (e vice-versa).`}
          onChange={(n) => patch({ errorRate: n })}
        />
        {!hasFixedPopulation(scenario) && (
          <SliderField
            label="Mutação ao nascer"
            value={rules.mutationRate}
            min={0}
            max={0.08}
            step={0.001}
            format={(n) => `${(n * 100).toFixed(1)}%`}
            hint="Chance de um filhote nascer em outro grupo."
            onChange={(n) => patch({ mutationRate: n })}
          />
        )}
        </>)}
        <div className="cz-inline-field">
          <label className="cz-check">
            <input
              type="checkbox"
              checked={rules.seed !== undefined}
              onChange={(e) => setSeed(e.target.checked ? Math.floor(Math.random() * 1e6) : undefined)}
            />
            Semente fixa (resultado repetível)
          </label>
          {rules.seed !== undefined && (
            <input
              className="cz-num"
              type="number"
              min={0}
              value={rules.seed}
              onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
          )}
          {restartTag && <em className="cz-tag">{restartTag}</em>}
        </div>
      </div>

      {/* ----------------------------- Payoffs ----------------------------- */}
      {scenario === 'food-dilemma' && (
        <div className="rules-group">
          <div className="group-title-row">
            <span className="group-title">Matriz de sobrevivência</span>
            <div className="pill-switch">
              <button type="button" className={isVideo ? 'active' : ''} onClick={() => patch({ payoffs: { ...VIDEO_PAYOFFS } })}>
                Vídeo
              </button>
              <button
                type="button"
                className={isHawkDove ? 'active' : ''}
                onClick={() => patch({ payoffs: { ...HAWK_DOVE_PAYOFFS } })}
              >
                Hawk-Dove
              </button>
            </div>
          </div>
          <SliderField label={`Sozinho no ${v.spotLabel.toLowerCase()}: chance de filhote`} value={rules.payoffs.soloReproduceProb} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ soloReproduceProb: n })} />
          <SliderField label={`Os dois ${v.coopPast}: sobrevivem`} value={rules.payoffs.coopCoopSurvive} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ coopCoopSurvive: n })} />
          <SliderField label={`Os dois ${v.coopPast}: filhote`} value={rules.payoffs.coopCoopReproduce} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ coopCoopReproduce: n })} />
          <SliderField label={`Quem ${v.defectPast} de quem ${v.coopPast}: sobrevive`} value={rules.payoffs.defectVsCoopSurvive} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ defectVsCoopSurvive: n })} />
          <SliderField label={`Quem ${v.defectPast} de quem ${v.coopPast}: filhote`} value={rules.payoffs.defectVsCoopReproduce} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ defectVsCoopReproduce: n })} />
          <SliderField label={`Quem ${v.coopPast} e foi explorado: sobrevive`} value={rules.payoffs.coopVsDefectSurvive} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ coopVsDefectSurvive: n })} />
          <SliderField label={`Os dois ${v.defectPast} (briga): sobrevivem`} value={rules.payoffs.defectVsDefectSurvive} min={0} max={1} step={0.01} format={pct} onChange={(n) => patchPayoff({ defectVsDefectSurvive: n })} />
        </div>
      )}

      {/* ----------------------------- Economia ---------------------------- */}
      {usesWealth(scenario) && (
        <div className="rules-group">
          <div className="group-title">Economia</div>
          <SliderField label="Saldo inicial por pessoa" value={rules.economy.initialWealth} min={10} max={1000} step={10} format={money} tag={restartTag} onChange={(n) => patchEconomy({ initialWealth: n })} />
          <SliderField label="Fração negociada por rodada" value={rules.economy.tradeStakePct} min={0.02} max={0.6} step={0.01} format={pct} hint="Quanto do saldo entra em jogo em cada troca." onChange={(n) => patchEconomy({ tradeStakePct: n })} />
          <SliderField label={`Excedente quando os dois ${v.coopPast}`} value={rules.economy.coopSurplusPct} min={0} max={0.3} step={0.005} format={(n) => `+${(n * 100).toFixed(1)}%`} hint="Riqueza nova criada pela cooperação." onChange={(n) => patchEconomy({ coopSurplusPct: n })} />
          <SliderField label={`Ganho de quem ${v.defectPast}`} value={rules.economy.defectStealMultiplier} min={0} max={3} step={0.05} format={(n) => `×${n.toFixed(2)}`} hint="Multiplicador sobre o valor em jogo ao explorar." onChange={(n) => patchEconomy({ defectStealMultiplier: n })} />
          <SliderField label="Perda quando os dois brigam" value={rules.economy.fightLossPct} min={0} max={0.5} step={0.002} format={(n) => `${(n * 100).toFixed(1)}%`} onChange={(n) => patchEconomy({ fightLossPct: n })} />
          <label className="cz-check">
            <input type="checkbox" checked={rules.economy.enableReproduction} onChange={(e) => patchEconomy({ enableReproduction: e.target.checked })} />
            Ricos podem gerar novos membros
          </label>
        </div>
      )}

      {/* ---------------------------- Território --------------------------- */}
      {scenario === 'territory' && (
        <div className="rules-group">
          <div className="group-title">Território e combate</div>
          <SliderField label="Força inicial" value={rules.territory.initialPower} min={1} max={50} tag={restartTag} onChange={(n) => patchTerritory({ initialPower: n })} />
          <SliderField label="Ganho de força num tratado" value={rules.territory.allianceGain} min={0} max={0.5} step={0.01} format={pct} hint="Para cada lado, quando os dois propõem tratado." onChange={(n) => patchTerritory({ allianceGain: n })} />
          <SliderField label="Saque de quem ataca um pacífico" value={rules.territory.plunderPct} min={0} max={0.5} step={0.01} format={pct} onChange={(n) => patchTerritory({ plunderPct: n })} />
          <SliderField label="Custo de uma batalha" value={rules.territory.battleCostPct} min={0} max={0.5} step={0.01} format={pct} hint="Força perdida pelos dois lados." onChange={(n) => patchTerritory({ battleCostPct: n })} />
          <SliderField label="Bônus de quem defende a própria terra" value={rules.territory.homeBonus} min={0} max={1} step={0.05} format={(n) => `+${pct(n)}`} onChange={(n) => patchTerritory({ homeBonus: n })} />
          <SliderField label="Bônus por território controlado" value={rules.territory.supportPerSpot} min={0} max={0.05} step={0.001} format={(n) => `+${(n * 100).toFixed(1)}%`} onChange={(n) => patchTerritory({ supportPerSpot: n })} />
          <SliderField label="Letalidade" value={rules.territory.lethality} min={0} max={1} step={0.01} format={pct} hint="Chance de o derrotado morrer." onChange={(n) => patchTerritory({ lethality: n })} />
          <SliderField label="Assimilação" value={rules.territory.assimilationProb} min={0} max={1} step={0.01} format={pct} hint="Chance de o derrotado que sobrevive trocar de facção." onChange={(n) => patchTerritory({ assimilationProb: n })} />
          <SliderField label="Crescimento" value={rules.territory.growthProb} min={0} max={1} step={0.01} format={pct} hint="Chance de o vencedor (ou colonos em paz) ganhar um membro." onChange={(n) => patchTerritory({ growthProb: n })} />
          <SliderField label="Domínio total a partir de" value={rules.territory.dominationPct} min={0.5} max={1} step={0.01} format={pct} hint="Fatia dos territórios que encerra a disputa." onChange={(n) => patchTerritory({ dominationPct: n })} />
          <label className="cz-check">
            <input type="checkbox" checked={rules.territory.kinPeace} onChange={(e) => patchTerritory({ kinPeace: e.target.checked })} />
            Membros da mesma facção não se atacam
          </label>
        </div>
      )}

      {/* ------------------------------ Debate ----------------------------- */}
      {scenario === 'debate' && (
        <div className="rules-group">
          <div className="group-title">Debate</div>
          <label className="cz-field">
            Tema em disputa
            <input type="text" value={rules.debate.topic} onChange={(e) => patchDebate({ topic: e.target.value })} placeholder="Ex.: A escola deve proibir celular?" />
          </label>
          <SliderField label="Convicção inicial" value={rules.debate.initialConviction} min={0.05} max={1} step={0.01} format={pct} tag={restartTag} hint="Vale para grupos sem convicção própria." onChange={(n) => patchDebate({ initialConviction: n })} />
          <SliderField label={`Perda de quem perde ao ${c}`} value={rules.debate.dialogShift} min={0} max={0.5} step={0.01} format={pct} hint="Troca de argumentos honesta: o argumento mais fraco cede." onChange={(n) => patchDebate({ dialogShift: n })} />
          <SliderField label={`Perda de quem dialoga e sofre "${d}"`} value={rules.debate.attackShift} min={0} max={0.5} step={0.01} format={pct} onChange={(n) => patchDebate({ attackShift: n })} />
          <SliderField label="Radicalização quando os dois atacam" value={rules.debate.entrenchGain} min={0} max={0.3} step={0.01} format={(n) => `+${pct(n)}`} onChange={(n) => patchDebate({ entrenchGain: n })} />
          <SliderField label="Bolha (conversa entre iguais)" value={rules.debate.echoGain} min={0} max={0.2} step={0.01} format={(n) => `+${pct(n)}`} hint="Convicção ganha falando só com quem concorda." onChange={(n) => patchDebate({ echoGain: n })} />
          <SliderField label="Convicção de quem acabou de mudar" value={rules.debate.convertedConviction} min={0.05} max={1} step={0.01} format={pct} onChange={(n) => patchDebate({ convertedConviction: n })} />
          <SliderField label="Consenso a partir de" value={rules.debate.consensusPct} min={0.5} max={1} step={0.01} format={pct} hint="Fatia da população numa bancada que encerra o debate." onChange={(n) => patchDebate({ consensusPct: n })} />
        </div>
      )}

      {/* ----------------------------- Política ---------------------------- */}
      {scenario === 'politics' && (
        <div className="rules-group">
          <div className="group-title">Governo e regime</div>
          <label className="cz-field">
            Regime político
            <select value={pol.regime} onChange={(e) => patchPolitics({ regime: e.target.value as RegimeKind })}>
              {(Object.keys(REGIME_INFO) as RegimeKind[]).map((k) => (
                <option key={k} value={k}>
                  {REGIME_INFO[k].label}
                </option>
              ))}
            </select>
          </label>
          <div className="cz-explain">{REGIME_INFO[pol.regime].how}</div>
          {pol.regime !== 'anarquia' && (
            <SliderField label="Duração do mandato" value={pol.termLength} min={1} max={30} format={(n) => `${n} ${v.timeLabel.toLowerCase()}${n === 1 ? '' : 's'}`} hint="Ciclos entre uma escolha de líder e a próxima." onChange={(n) => patchPolitics({ termLength: n })} />
          )}
          {(pol.regime === 'democracia' || pol.regime === 'oligarquia') && (
            <SliderField label="Lealdade partidária" value={pol.loyalty} min={0} max={1} step={0.01} format={pct} hint="Chance de votar no próprio grupo sem pesar propostas." onChange={(n) => patchPolitics({ loyalty: n })} />
          )}
          {pol.regime === 'oligarquia' && (
            <SliderField label="Fatia mais rica que vota" value={pol.oligarchyPct} min={0.01} max={0.5} step={0.01} format={pct} onChange={(n) => patchPolitics({ oligarchyPct: n })} />
          )}
          {pol.regime === 'autocracia' && (
            <>
              <label className="cz-field">
                Quem começa no poder
                <select
                  value={pol.rulingSpeciesId ?? ''}
                  onChange={(e) => {
                    const next = { ...pol };
                    if (e.target.value) next.rulingSpeciesId = e.target.value;
                    else delete next.rulingSpeciesId;
                    patch({ politics: next });
                  }}
                >
                  <option value="">O mais rico toma o poder</option>
                  {(speciesForRuling ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  {pol.rulingSpeciesId && !(speciesForRuling ?? []).some((s) => s.id === pol.rulingSpeciesId) && (
                    <option value={pol.rulingSpeciesId}>{pol.rulingSpeciesId}</option>
                  )}
                </select>
              </label>
              <SliderField label="Aprovação mínima antes do golpe" value={pol.revoltThreshold} min={0} max={0.9} step={0.01} format={pct} hint="Abaixo disso o povo derruba o líder." onChange={(n) => patchPolitics({ revoltThreshold: n })} />
              <SliderField label="Custo de um golpe" value={pol.revoltCostPct} min={0} max={0.5} step={0.01} format={pct} hint="Riqueza que todos perdem na revolta." onChange={(n) => patchPolitics({ revoltCostPct: n })} />
            </>
          )}
          {pol.regime !== 'anarquia' && (
            <>
              <SliderField label="Retorno do investimento público" value={pol.publicReturn} min={0} max={8} step={0.1} format={(n) => `×${n.toFixed(1)}`} hint="Quanto cada real investido vira produtividade." onChange={(n) => patchPolitics({ publicReturn: n })} />
              <label className="cz-check">
                <input type="checkbox" checked={pol.aiLeaderChoosesPolicy} onChange={(e) => patchPolitics({ aiLeaderChoosesPolicy: e.target.checked })} />
                Líder de IA escolhe a plataforma do mandato
              </label>
            </>
          )}
        </div>
      )}

      {/* ----------------------------- Sociedades -------------------------- */}
      {isSocieties && (
        <div className="rules-group">
          <div className="group-title">Mundo das sociedades</div>
          <div className="cz-explain cz-premise">
            ⚖️ O resultado vale só para as premissas deste modelo, não prova que um sistema é melhor no mundo real. Cada
            sistema é um conjunto de parâmetros (aba de grupos → Editar) e você pode mudar tudo. Mecanismos e fontes em
            docs/pesquisa-sistemas-economicos.md.
          </div>
          <SliderField
            label="Ano do contato"
            value={soc.contactYear}
            min={0}
            max={200}
            format={(n) => (n === 0 ? 'nunca (isoladas)' : `ano ${n}`)}
            hint="Até lá cada sociedade se desenvolve sozinha; depois o vale abre e vem comércio, migração e guerra."
            onChange={(n) => patchSocieties({ contactYear: n })}
          />
          <SliderField label="Vale central neutro" value={soc.valleyShare} min={0} max={0.5} step={0.01} format={pct} tag={restartTag} hint="Fatia da ilha que começa sem dono." onChange={(n) => patchSocieties({ valleyShare: n })} />
          <SliderField label="Fertilidade do vale" value={soc.valleyRichness} min={0.5} max={3} step={0.05} format={(n) => `×${n.toFixed(2)}`} tag={restartTag} hint="Em relação à terra de cada sociedade." onChange={(n) => patchSocieties({ valleyRichness: n })} />
          <SliderField label="Capital inicial por pessoa" value={soc.initialWealth} min={0} max={20} step={0.5} tag={restartTag} hint="Fica com cada pessoa ou com o coletivo, conforme a propriedade do sistema." onChange={(n) => patchSocieties({ initialWealth: n })} />
          <SliderField label="Mandato do governo" value={soc.termYears} min={1} max={20} format={(n) => `${n} ano${n === 1 ? '' : 's'}`} hint="De quanto em quanto tempo cada governo (IA ou regra) escolhe a política." onChange={(n) => patchSocieties({ termYears: n })} />
          <SliderField label="Tributo de quem se submete" value={soc.tributeRate} min={0} max={0.6} step={0.01} format={pct} hint="Fatia da produção paga ao vencedor." onChange={(n) => patchSocieties({ tributeRate: n })} />
          <SliderField label="Limite de revolta" value={soc.revoltThreshold} min={0.1} max={0.9} step={0.01} format={pct} hint="Descontentamento (fome, desigualdade, desvio, repressão, submissão) acima disso pode virar revolta." onChange={(n) => patchSocieties({ revoltThreshold: n })} />
          <label className="cz-check">
            <input type="checkbox" checked={soc.allowTrade} onChange={(e) => patchSocieties({ allowTrade: e.target.checked })} />
            Comércio entre sociedades (ganho mútuo e difusão de tecnologia)
          </label>
          <label className="cz-check">
            <input type="checkbox" checked={soc.allowMigration} onChange={(e) => patchSocieties({ allowMigration: e.target.checked })} />
            Migração (gente sai de onde vive pior, os mais habilidosos primeiro)
          </label>
          <label className="cz-check">
            <input type="checkbox" checked={soc.allowWar} onChange={(e) => patchSocieties({ allowWar: e.target.checked })} />
            Guerra, conquista e submissão
          </label>
        </div>
      )}

      {/* ---------------------------- Vocabulário -------------------------- */}
      <div className="rules-group cz-vocab">
        <button type="button" className="cz-collapse" onClick={() => setVocabOpen(!vocabOpen)}>
          {vocabOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="group-title">Vocabulário da história</span>
          <span className="cz-hint">
            {v.coopLabel} × {v.defectLabel} · {v.groupLabelPlural}
          </span>
        </button>
        {vocabOpen && (
          <>
            <div className="cz-vocab-grid">
              {VOCAB_FIELDS.map((f) => (
                <label key={f.key} className="cz-field">
                  {f.label}
                  <input type="text" value={v[f.key]} placeholder={f.hint} onChange={(e) => patchVocab({ [f.key]: e.target.value })} />
                </label>
              ))}
            </div>
            <label className="cz-field">
              Contexto contado aos agentes de IA
              <textarea rows={4} value={v.context} onChange={(e) => patchVocab({ context: e.target.value })} />
            </label>
            <button type="button" className="btn-secondary-sm cz-self-start" onClick={() => patch({ vocab: { ...DEFAULT_VOCAB[scenario] } })}>
              <RotateCcw size={13} /> Restaurar padrão do cenário
            </button>
          </>
        )}
      </div>
    </div>
  );
};
