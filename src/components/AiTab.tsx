import React, { useMemo, useState } from 'react';
import { Bot, CheckCircle2, CircleAlert, Loader2, RefreshCw, Wifi, WifiOff, Zap } from 'lucide-react';
import { testAiModel } from '../engine/aiClient';
import {
  AI_FAMILY_INFO,
  AI_FAMILY_ORDER,
  familyOfModel,
  type AiBatchMeta,
  type AiFamily,
  type AiStatus,
  type AiTestResult,
} from '../engine/aiModels';
import type { AiThoughtLog } from '../engine/types';

interface AiTabProps {
  aiStatus: AiStatus | null;
  liveLlmEnabled: boolean;
  defaultModel: string;
  routerId?: string;
  aiBusy: boolean;
  thoughts: AiThoughtLog[];
  lastBatch?: AiBatchMeta | null;
  onToggleLiveLlm: (enabled: boolean) => void;
  onChangeDefaultModel: (model: string) => void;
  onChangeRouter: (routerId: string) => void;
  onRefreshStatus: () => void;
}

const KIND_LABEL: Record<string, string> = { move: 'jogada', vote: 'voto', policy: 'governo' };

export const AiTab: React.FC<AiTabProps> = ({
  aiStatus,
  liveLlmEnabled,
  defaultModel,
  routerId,
  aiBusy,
  thoughts,
  lastBatch,
  onToggleLiveLlm,
  onChangeDefaultModel,
  onChangeRouter,
  onRefreshStatus,
}) => {
  const [tests, setTests] = useState<Record<string, AiTestResult | 'running'>>({});
  const [filter, setFilter] = useState<'all' | AiFamily>('all');

  const grouped = useMemo(() => {
    const map = new Map<AiFamily, NonNullable<AiStatus['models']>>();
    for (const m of aiStatus?.models ?? []) {
      const list = map.get(m.family) ?? [];
      list.push(m);
      map.set(m.family, list);
    }
    return map;
  }, [aiStatus]);

  const runTest = async (family: AiFamily) => {
    const model = aiStatus?.familyDefaults[family];
    if (!model) return;
    setTests((t) => ({ ...t, [family]: 'running' }));
    const res = await testAiModel(model, routerId);
    setTests((t) => ({ ...t, [family]: res }));
  };

  const shownThoughts = thoughts.filter((t) => filter === 'all' || familyOfModel(t.model) === filter);
  const fallbackCount = thoughts.filter((t) => t.usedFallback).length;

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">
          Codex e Claude pelo 9Router, Gemini pelo ACP do agy, Grok pela CLI. As chaves ficam no servidor.
        </span>
        <button type="button" className="mini-chip" onClick={onRefreshStatus} title="Rever conexões">
          <RefreshCw size={12} />
        </button>
      </div>

      <div className={`router-status-box ${aiStatus?.ok ? 'is-ok' : 'is-off'}`}>
        {(aiStatus?.channels ?? []).length === 0 && (
          <div className="router-status-row">
            <WifiOff size={15} />
            <div>
              <strong>Verificando conexões…</strong>
              <div className="router-sub">{aiStatus?.error || 'Sem resposta do servidor de IA ainda.'}</div>
            </div>
          </div>
        )}
        {(aiStatus?.channels ?? []).map((c) => (
          <div key={c.id} className="router-status-row">
            {c.ok ? <Wifi size={15} /> : <WifiOff size={15} />}
            <div>
              <strong>{c.label}</strong>
              <div className="router-sub">{c.detail}</div>
            </div>
          </div>
        ))}

        {(aiStatus?.routers.length ?? 0) > 1 && (
          <label className="field-block">
            Roteador 9Router
            <select value={routerId || aiStatus?.routerId} onChange={(e) => onChangeRouter(e.target.value)}>
              {aiStatus!.routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.host})
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="switch-line">
          <span>Chamar os modelos de verdade</span>
          <input type="checkbox" checked={liveLlmEnabled} onChange={(e) => onToggleLiveLlm(e.target.checked)} />
        </label>

        <label className="field-block">
          Modelo padrão dos grupos de IA
          <select value={defaultModel} onChange={(e) => onChangeDefaultModel(e.target.value)}>
            {!aiStatus?.models.some((m) => m.id === defaultModel) && <option value={defaultModel}>{defaultModel}</option>}
            {AI_FAMILY_ORDER.filter((f) => grouped.has(f)).map((f) => (
              <optgroup key={f} label={AI_FAMILY_INFO[f].label}>
                {grouped.get(f)!.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                    {aiStatus?.familyDefaults[f] === m.id ? ' ★' : ''}
                    {m.note ? ` — ${m.note}` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <div className="ai-family-tests">
          {(['codex', 'claude', 'gemini', 'grok'] as AiFamily[]).map((f) => {
            const t = tests[f];
            const info = AI_FAMILY_INFO[f];
            return (
              <div key={f} className="ai-family-test">
                <span className="legend-dot" style={{ backgroundColor: info.color }} />
                <span className="ai-family-name">{info.label}</span>
                <button
                  type="button"
                  className="mini-chip"
                  disabled={t === 'running' || !aiStatus?.familyDefaults[f]}
                  onClick={() => void runTest(f)}
                  title={aiStatus?.familyDefaults[f] ?? 'sem rota'}
                >
                  {t === 'running' ? <Loader2 size={12} className="spin" /> : <Zap size={12} />} Testar
                </button>
                {t && t !== 'running' && (
                  <span className={`ai-test-result ${t.ok ? 'ok' : 'fail'}`} title={t.say || t.error}>
                    {t.ok ? <CheckCircle2 size={12} /> : <CircleAlert size={12} />}{' '}
                    {t.ok ? `${(t.ms / 1000).toFixed(1)}s · ${t.say ?? ''}` : t.error}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="thoughts-header">
        <strong>
          <Bot size={14} /> Pensamentos ao vivo {aiBusy && <span className="pulse-tag">pensando…</span>}
        </strong>
        <span className="muted-count">
          {thoughts.length}
          {fallbackCount > 0 ? ` · ${fallbackCount} na regra local` : ''}
        </span>
      </div>
      {lastBatch && (
        <div className="ai-batch-meta">
          Última leva: {lastBatch.situations} situações → {lastBatch.unique} únicas → {lastBatch.calls} chamadas em{' '}
          {(lastBatch.ms / 1000).toFixed(1)}s{lastBatch.failed ? ` · ${lastBatch.failed} falharam` : ''}
        </div>
      )}
      <div className="thought-filter">
        {(['all', 'codex', 'claude', 'gemini', 'grok'] as const).map((f) => (
          <button key={f} type="button" className={`mini-chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'Todos' : AI_FAMILY_INFO[f].label}
          </button>
        ))}
      </div>

      <div className="thoughts-feed">
        {shownThoughts.length === 0 ? (
          <div className="empty-state">
            Nenhum agente de IA decidiu ainda. Escolha um cenário da categoria <strong>IA</strong> no menu inicial ou
            adicione um grupo de IA e dê Play.
          </div>
        ) : (
          shownThoughts.slice(0, 40).map((t) => {
            const fam = familyOfModel(t.model);
            const tone = t.kind !== 'move' ? 'gov' : t.action === 'cooperate' ? 'coop' : 'defect';
            return (
              <div key={t.id} className={`thought-item ${t.usedFallback ? 'is-fallback' : ''}`}>
                <div className="thought-top">
                  <span className="thought-who">
                    {t.speciesName} {t.kind === 'move' && <small>vs {t.partnerSpeciesName}</small>}
                  </span>
                  <span className={`action-badge ${tone}`}>{t.choiceLabel.toUpperCase()}</span>
                </div>
                <div className="thought-body">“{t.thought}”</div>
                <div className="thought-meta">
                  <span className="legend-dot" style={{ backgroundColor: AI_FAMILY_INFO[fam].color }} /> G{t.generation}
                  {t.kind === 'move' ? `·R${t.round}` : ''} · {KIND_LABEL[t.kind] ?? t.kind} · {t.model}
                  {t.usedFallback ? ' · regra local (modelo falhou)' : ''}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
