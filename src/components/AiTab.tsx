import React from 'react';
import { Bot, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { AiRouterStatus } from '../engine/aiClient';
import type { AiThoughtLog } from '../engine/types';

interface AiTabProps {
  routerStatus: AiRouterStatus | null;
  liveLlmEnabled: boolean;
  defaultModel: string;
  aiBusy: boolean;
  thoughts: AiThoughtLog[];
  onToggleLiveLlm: (enabled: boolean) => void;
  onChangeDefaultModel: (model: string) => void;
  onRefreshStatus: () => void;
}

export const AiTab: React.FC<AiTabProps> = ({
  routerStatus,
  liveLlmEnabled,
  defaultModel,
  aiBusy,
  thoughts,
  onToggleLiveLlm,
  onChangeDefaultModel,
  onRefreshStatus,
}) => {
  const connected = Boolean(routerStatus?.ok);

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">Conecte agentes LLM reais via 9Router sem expor chaves.</span>
        <button type="button" className="mini-chip" onClick={onRefreshStatus} title="Rever conexão">
          <RefreshCw size={12} />
        </button>
      </div>

      <div className={`router-status-box ${connected ? 'is-ok' : 'is-off'}`}>
        <div className="router-status-row">
          {connected ? <Wifi size={15} /> : <WifiOff size={15} />}
          <div>
            <strong>{routerStatus?.routerName ?? 'Verificando 9Router...'}</strong>
            <div className="router-sub">
              {connected
                ? `${routerStatus?.models.length ?? 0} modelos disponíveis (${routerStatus?.baseUrl})`
                : routerStatus?.error || 'Offline — usando heurística local'}
            </div>
          </div>
        </div>

        <label className="switch-line">
          <span>Decisões por LLM ao vivo</span>
          <input
            type="checkbox"
            checked={liveLlmEnabled}
            onChange={(e) => onToggleLiveLlm(e.target.checked)}
          />
        </label>

        <label className="field-block">
          Modelo padrão dos Agentes IA
          <select
            value={defaultModel}
            onChange={(e) => onChangeDefaultModel(e.target.value)}
            disabled={!connected}
          >
            {(routerStatus?.models || []).length === 0 ? (
              <option value={defaultModel}>{defaultModel || 'Sem modelos'}</option>
            ) : (
              routerStatus!.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))
            )}
          </select>
        </label>
      </div>

      <div className="thoughts-header">
        <strong>
          <Bot size={14} /> Pensamentos ao vivo {aiBusy && <span className="pulse-tag">pensando...</span>}
        </strong>
        <span className="muted-count">{thoughts.length}</span>
      </div>

      <div className="thoughts-feed">
        {thoughts.length === 0 ? (
          <div className="empty-state">
            Nenhum agente de IA decidiu ainda. Escolha o preset <strong>Arena de Agentes IA</strong> ou
            crie uma espécie IA e dê Play.
          </div>
        ) : (
          thoughts.slice(0, 24).map((t) => (
            <div key={t.id} className="thought-item">
              <div className="thought-top">
                <span className="thought-who">
                  {t.speciesName} <small>vs {t.partnerSpeciesName}</small>
                </span>
                <span className={`action-badge ${t.action === 'cooperate' ? 'coop' : 'defect'}`}>
                  {t.action === 'cooperate' ? 'DIVIDIU' : 'TOMOU'}
                </span>
              </div>
              <div className="thought-body">“{t.thought}”</div>
              <div className="thought-meta">
                G{t.generation}·R{t.round} · {t.model}
                {t.usedFallback ? ' (fallback)' : ''}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
