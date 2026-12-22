import React from 'react';
import { ALLOCATION_LABEL, SYSTEM_PRESETS, describeSystem } from '../engine/societies';
import type { AllocationMode, EconomicSystem } from '../engine/types';
import { SliderField, pct } from './RulesTab';

interface SystemEditorProps {
  system: EconomicSystem | undefined;
  onChange: (next: EconomicSystem) => void;
}

type NumKey = Exclude<{ [K in keyof EconomicSystem]: EconomicSystem[K] extends number ? K : never }[keyof EconomicSystem], undefined>;

const FIELDS: Array<{ group: string; items: Array<{ key: NumKey; label: string; hint: string; max?: number; step?: number; fmt?: (n: number) => string }> }> = [
  {
    group: 'Propriedade e incentivo',
    items: [
      { key: 'privateProperty', label: 'Propriedade privada', hint: 'Quanto do capital e da renda dele é de cada pessoa (o resto é coletivo).' },
      { key: 'payForWork', label: 'Pagamento por produção', hint: 'Renda segue o que cada um produziu (alto) ou a necessidade (baixo). Alto = mais esforço e mais desigualdade.' },
      { key: 'investRate', label: 'Poupança privada', hint: 'Fração da sobra de cada um que vira capital próprio.', max: 0.6 },
      { key: 'credit', label: 'Crédito / alavancagem', hint: 'Acelera o investimento na alta e traz crises (Minsky).' },
    ],
  },
  {
    group: 'Coordenação e informação',
    items: [
      { key: 'infoQuality', label: 'Qualidade da informação', hint: 'O quanto quem decide enxerga a economia real (Hayek).' },
      { key: 'planLag', label: 'Atraso do plano', hint: 'Plano central: anos de atraso dos dados usados nas cotas.', max: 6, step: 1, fmt: (n) => `${n} ano${n === 1 ? '' : 's'}` },
    ],
  },
  {
    group: 'Estado e redistribuição',
    items: [
      { key: 'taxRate', label: 'Imposto', hint: 'Fração da renda privada recolhida.', max: 0.9 },
      { key: 'redistribution', label: 'Redistribuição', hint: 'Fração do tesouro devolvida igual para todos.' },
      { key: 'welfareFloor', label: 'Piso de comida', hint: 'Ração mínima garantida (fração da necessidade).' },
      { key: 'publicInvestment', label: 'Investimento público', hint: 'Fração do tesouro que vira capital coletivo (máquinas, canais, escola).' },
      { key: 'research', label: 'Pesquisa', hint: 'Fração do produto gasta em tecnologia.', max: 0.1, step: 0.001, fmt: (n) => `${(n * 100).toFixed(1)}%` },
      { key: 'researchYield', label: 'Rendimento da pesquisa', hint: 'Quanto da pesquisa vira tecnologia de uso geral. No plano central é baixo: a fábrica não ganha por inovar.' },
      { key: 'eliteCapture', label: 'Desvio da elite', hint: 'Fração do que entra no tesouro capturada pelos 10% mais ricos.' },
    ],
  },
  {
    group: 'Normas e poder',
    items: [
      { key: 'monitoring', label: 'Fiscalização', hint: 'Sanção ao corpo mole e cuidado com a terra (Ostrom; Fehr e Gächter).' },
      { key: 'solidarity', label: 'Solidariedade / ideologia', hint: 'Esforço sem pagamento; perde força em grupo grande (kibutz).' },
      { key: 'repression', label: 'Repressão', hint: 'Segura revoltas, mas tira esforço e inovação.' },
      { key: 'exitFreedom', label: 'Liberdade de sair', hint: 'Deixa as pessoas emigrarem e aceita imigrantes.' },
      { key: 'tradeOpenness', label: 'Abertura ao comércio', hint: 'Disposição de comerciar com outras sociedades.' },
      { key: 'militarism', label: 'Exército permanente', hint: 'Fatia da população em armas (não produz).', max: 0.4 },
      { key: 'aggression', label: 'Agressividade', hint: 'Disposição de atacar vizinhos quando falta terra.' },
    ],
  },
];

/** Editor do sistema econômico de uma sociedade: preset + todos os parâmetros. */
export const SystemEditor: React.FC<SystemEditorProps> = ({ system, onChange }) => {
  const sys: EconomicSystem = system ?? { ...SYSTEM_PRESETS[0] };
  const set = (patch: Partial<EconomicSystem>) => onChange({ ...sys, ...patch });
  return (
    <div className="cz-subbox">
      <div className="cz-subbox-title">Sistema econômico e político</div>
      <div className="cz-chip-row">
        {SYSTEM_PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            className={`mini-chip ${sys.name === p.name ? 'cz-chip-on' : ''}`}
            title={describeSystem(p)}
            onClick={() => onChange({ ...p })}
          >
            {p.name.replace(/ \(.*\)$/, '')}
          </button>
        ))}
      </div>
      <label className="cz-field">
        Nome do sistema
        <input type="text" value={sys.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <label className="cz-field">
        Quem decide o que produzir
        <select value={sys.allocation} onChange={(e) => set({ allocation: e.target.value as AllocationMode })}>
          {(Object.keys(ALLOCATION_LABEL) as AllocationMode[]).map((k) => (
            <option key={k} value={k}>
              {ALLOCATION_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {FIELDS.map((g) => (
        <React.Fragment key={g.group}>
          <div className="cz-hint cz-system-group">{g.group}</div>
          {g.items.map((f) => (
            <SliderField
              key={f.key}
              label={f.label}
              value={sys[f.key]}
              min={0}
              max={f.max ?? 1}
              step={f.step ?? 0.01}
              format={f.fmt ?? pct}
              hint={f.hint}
              onChange={(n) => set({ [f.key]: n } as Partial<EconomicSystem>)}
            />
          ))}
        </React.Fragment>
      ))}
      <small className="cz-hint">{describeSystem(sys)}</small>
    </div>
  );
};
