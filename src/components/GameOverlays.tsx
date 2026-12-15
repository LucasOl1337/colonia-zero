import React, { useMemo, useState } from 'react';
import { TouchRange } from './TouchRange';
import { Download, Keyboard, ScrollText, Settings, X } from 'lucide-react';
import type { AiModelInfo } from '../engine/aiModels';
import { FAST_AI_MODEL, FAST_AI_MODEL_FALLBACKS, type AiTestResult } from '../engine/aiModels';
import { testAiModel } from '../engine/aiClient';
import { SPEED_OPTIONS, speedLabel, type GameSettings, type SpeedOption } from '../engine/settings';
import type { ScenarioVocab, SpeciesConfig, WorldEvent, WorldEventKind } from '../engine/types';

export const SHORTCUTS: Array<[string, string]> = [
  ['Espaço', 'Rodar / pausar'],
  ['→', 'Avançar 1 geração'],
  ['Shift + →', 'Avançar N gerações (N nas configurações)'],
  ['1 … 6', 'Velocidade 0,5× · 1× · 2× · 5× · 20× · Máx'],
  ['+ / −', 'Mais rápido / mais devagar'],
  ['R', 'Reiniciar (com semente fixa, repete a mesma história)'],
  ['M', 'Menu de cenários'],
  ['C', 'Trocar câmera (ilha → cima → órbita → seguir → close)'],
  ['F', 'Seguir o agente selecionado'],
  ['T / O / I', 'Vista de cima / órbita / ilha'],
  ['Clique no bicho', 'Inspecionar o agente'],
  ['E', 'Log de eventos'],
  ['B', 'Mostrar / esconder o laboratório'],
  ['P', 'Tirar print'],
  ['H', 'Modo gravação limpo (sem interface)'],
  ['F5 / F9', 'Salvar / carregar estado rápido'],
  ['Ctrl + S / Ctrl + O', 'Salvar estado em arquivo / abrir arquivo'],
  ['F11', 'Tela cheia (app de PC)'],
  ['Ctrl + = / − / 0', 'Zoom da interface (app de PC)'],
  ['?', 'Esta ajuda'],
  ['Esc', 'Fecha janelas e painéis'],
];

function Modal({
  title,
  icon,
  onClose,
  children,
  wide,
}: {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="cz-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`cz-modal ${wide ? 'is-wide' : ''}`}>
        <div className="cz-modal-head">
          <span className="cz-modal-title">
            {icon} {title}
          </span>
          <button type="button" className="icon-ghost-btn" onClick={onClose} title="Fechar (Esc)">
            <X size={16} />
          </button>
        </div>
        <div className="cz-modal-body">{children}</div>
      </div>
    </div>
  );
}

export const HelpOverlay: React.FC<{ onClose: () => void; version?: string }> = ({ onClose, version }) => (
  <Modal title="Atalhos do teclado" icon={<Keyboard size={16} />} onClose={onClose}>
    <div className="cz-keys">
      {SHORTCUTS.map(([k, d]) => (
        <div key={k} className="cz-key-row">
          <kbd>{k}</kbd>
          <span>{d}</span>
        </div>
      ))}
    </div>
    <p className="cz-modal-foot">
      Arraste para girar a câmera, role para zoom, botão direito para mover. {version ? `Versão ${version}.` : ''}
    </p>
  </Modal>
);

interface SettingsProps {
  settings: GameSettings;
  models: AiModelInfo[];
  onChange: (s: GameSettings) => void;
  onClose: () => void;
  version?: string;
  onOpenFolder?: (kind: 'prints' | 'videos' | 'saves') => void;
}

export const SettingsModal: React.FC<SettingsProps> = ({ settings, models, onChange, onClose, version, onOpenFolder }) => {
  const set = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => onChange({ ...settings, [k]: v });
  const [fastTest, setFastTest] = useState<AiTestResult | 'running' | null>(null);
  const runFastTest = async () => {
    setFastTest('running');
    setFastTest(await testAiModel(settings.fastAiModel));
  };
  const fastChoices = useMemo(() => {
    const ids = [FAST_AI_MODEL, ...FAST_AI_MODEL_FALLBACKS];
    for (const m of models) if (/flash|haiku|luna|fast|lite/i.test(m.id) && !ids.includes(m.id)) ids.push(m.id);
    if (!ids.includes(settings.fastAiModel)) ids.unshift(settings.fastAiModel);
    return ids;
  }, [models, settings.fastAiModel]);

  return (
    <Modal title="Configurações" icon={<Settings size={16} />} onClose={onClose}>
      <div className="cz-settings">
        <div className="cz-set-group">
          <div className="cz-set-title">Imagem e som</div>
          <label className="cz-set-row">
            <span>Qualidade gráfica</span>
            <select value={settings.quality} onChange={(e) => set('quality', e.target.value as GameSettings['quality'])}>
              <option value="alta">Alta (sombras suaves, resolução cheia)</option>
              <option value="media">Média</option>
              <option value="baixa">Baixa (sem sombra, mais leve)</option>
            </select>
          </label>
          <label className="cz-set-row">
            <span>Som dos eventos</span>
            <input type="checkbox" checked={settings.sound} onChange={(e) => set('sound', e.target.checked)} />
          </label>
          <label className="cz-set-row">
            <span>Volume</span>
            <TouchRange
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              disabled={!settings.sound}
              onValue={(value) => set('volume', value)}
            />
          </label>
          <label className="cz-set-row">
            <span>Dicas flutuantes sobre os bichos</span>
            <input type="checkbox" checked={settings.callouts} onChange={(e) => set('callouts', e.target.checked)} />
          </label>
          <label className="cz-set-row">
            <span>Idioma</span>
            <select value={settings.language} onChange={() => set('language', 'pt-BR')}>
              <option value="pt-BR">Português (Brasil)</option>
            </select>
          </label>
        </div>

        <div className="cz-set-group">
          <div className="cz-set-title">Simulação</div>
          <label className="cz-set-row">
            <span>Velocidade inicial</span>
            <select value={settings.startSpeed} onChange={(e) => set('startSpeed', Number(e.target.value) as SpeedOption)}>
              {SPEED_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {speedLabel(v)}
                </option>
              ))}
            </select>
          </label>
          <label className="cz-set-row">
            <span>“Avançar N” pula</span>
            <input
              type="number"
              min={1}
              max={5000}
              value={settings.advanceN}
              onChange={(e) => set('advanceN', Math.max(1, Math.min(5000, Math.round(Number(e.target.value) || 1))))}
            />
          </label>
          <label className="cz-set-row">
            <span>Pausar ao chegar nas gerações do cenário</span>
            <input type="checkbox" checked={settings.pauseAtEnd} onChange={(e) => set('pauseAtEnd', e.target.checked)} />
          </label>
        </div>

        <div className="cz-set-group">
          <div className="cz-set-title">IA</div>
          <label className="cz-set-row">
            <span>Modo IA rápida (todos os grupos de IA usam um modelo rápido)</span>
            <input type="checkbox" checked={settings.fastAi} onChange={(e) => set('fastAi', e.target.checked)} />
          </label>
          <label className="cz-set-row">
            <span>Modelo rápido</span>
            <span className="cz-seed-row">
              <select
                value={settings.fastAiModel}
                onChange={(e) => {
                  setFastTest(null);
                  set('fastAiModel', e.target.value);
                }}
              >
                {fastChoices.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
              <button type="button" className="btn-secondary-sm" disabled={fastTest === 'running'} onClick={() => void runFastTest()}>
                {fastTest === 'running' ? 'Testando…' : 'Testar'}
              </button>
            </span>
          </label>
          {fastTest && fastTest !== 'running' && (
            <p className={`cz-set-hint ${fastTest.ok ? 'is-ok' : 'is-err'}`}>
              {fastTest.ok
                ? `Respondeu em ${(fastTest.ms / 1000).toFixed(1).replace('.', ',')} s.`
                : `Não respondeu: ${(fastTest.error ?? '').slice(0, 140)}. Escolha outro da lista.`}
            </p>
          )}
          <p className="cz-set-hint">
            Respostas iguais ficam em cache enquanto o app está aberto: repetir uma run com a mesma semente sai bem mais rápido.
          </p>
        </div>

        {onOpenFolder && (
          <div className="cz-set-group">
            <div className="cz-set-title">Pastas</div>
            <div className="cz-chip-row">
              <button type="button" className="btn-secondary-sm" onClick={() => onOpenFolder('prints')}>
                Prints
              </button>
              <button type="button" className="btn-secondary-sm" onClick={() => onOpenFolder('saves')}>
                Estados e exportações
              </button>
              <button type="button" className="btn-secondary-sm" onClick={() => onOpenFolder('videos')}>
                Vídeos
              </button>
            </div>
          </div>
        )}
      </div>
      <p className="cz-modal-foot">As configurações ficam salvas neste computador. {version ? `Versão ${version}.` : ''}</p>
    </Modal>
  );
};

const KIND_LABEL: Record<WorldEventKind, string> = {
  election: 'Eleição',
  coup: 'Golpe',
  domination: 'Domínio',
  consensus: 'Consenso',
  policy: 'Governo',
  contact: 'Contato',
  war: 'Guerra',
  peace: 'Paz',
  alliance: 'Aliança',
  revolt: 'Revolta',
  famine: 'Fome',
  crisis: 'Crise',
};

export const EVENT_ICON: Record<WorldEventKind, string> = {
  election: '🗳️',
  coup: '⚔️',
  domination: '🏴',
  consensus: '🤝',
  policy: '📜',
  contact: '🧭',
  war: '⚔️',
  peace: '🕊️',
  alliance: '🤝',
  revolt: '✊',
  famine: '🥀',
  crisis: '📉',
};

interface EventLogProps {
  events: WorldEvent[];
  species: SpeciesConfig[];
  vocab: ScenarioVocab;
  onClose: () => void;
  onExport: () => void;
  onJump?: (generation: number) => void;
}

export const EventLogPanel: React.FC<EventLogProps> = ({ events, species, vocab, onClose, onExport }) => {
  const [filter, setFilter] = useState<'all' | WorldEventKind>('all');
  const kinds = useMemo(() => [...new Set(events.map((e) => e.kind))], [events]);
  const shown = events.filter((e) => filter === 'all' || e.kind === filter).slice().reverse();
  const colorOf = (id?: string) => species.find((s) => s.id === id)?.color;
  return (
    <aside className="hud-card cz-eventlog" aria-label="Log de eventos">
      <div className="cz-eventlog-head">
        <strong>
          <ScrollText size={14} /> Log de eventos
        </strong>
        <span className="muted-count">{events.length}</span>
        <button type="button" className="mini-chip" onClick={onExport} title="Exportar o log em CSV">
          <Download size={12} />
        </button>
        <button type="button" className="icon-ghost-btn" onClick={onClose} title="Fechar (E)">
          <X size={14} />
        </button>
      </div>
      {kinds.length > 1 && (
        <div className="thought-filter">
          <button type="button" className={`mini-chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
            Todos
          </button>
          {kinds.map((k) => (
            <button key={k} type="button" className={`mini-chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
              {EVENT_ICON[k]} {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      )}
      <div className="cz-eventlog-list">
        {shown.length === 0 && <div className="empty-state">Nada aconteceu ainda. Eleições, golpes, domínio e consenso aparecem aqui.</div>}
        {shown.map((e, i) => (
          <div key={`${e.generation}-${i}`} className={`timeline-item kind-${e.kind}`}>
            <span>{EVENT_ICON[e.kind]}</span>
            <span className="timeline-gen">
              {vocab.timeLabel.slice(0, 1)}
              {e.generation}
            </span>
            {colorOf(e.speciesId) && <span className="legend-dot" style={{ backgroundColor: colorOf(e.speciesId) }} />}
            <span className="timeline-text">{e.text}</span>
          </div>
        ))}
      </div>
    </aside>
  );
};

export function eventsToCsv(events: WorldEvent[], species: SpeciesConfig[]): string {
  const name = (id?: string) => species.find((s) => s.id === id)?.name ?? id ?? '';
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = ['geracao,tipo,grupo,texto'];
  for (const e of events) lines.push([e.generation, e.kind, q(name(e.speciesId)), q(e.text)].join(','));
  return lines.join('\n') + '\n';
}
