import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  Clapperboard,
  Captions,
  Copy,
  Crown,
  FileJson,
  FileSpreadsheet,
  Film,
  Flag,
  GitCompare,
  Handshake,
  History,
  Loader2,
  Quote,
  RotateCcw,
  ScrollText,
  Search,
  Skull,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Vote,
  X,
  Zap,
} from 'lucide-react';
import type { RunRecord, StoredSnapshot } from '../engine/appTypes';
import {
  DEFAULT_SECONDS_PER_GENERATION,
  buildRunDigest,
  deleteRun,
  getRun,
  listRunMetas,
  mainMetricOf,
  modelFamilyLabel,
  notableThoughts,
  pluralTime,
  rankGroups,
  runMilestones,
  runToCsv,
  runToJson,
  secondaryMetricOf,
  updateRunMeta,
  youtubePackage,
  type MilestoneKind,
  type RunMeta,
  type RunMetaPatch,
  type RunVideo,
} from '../engine/runHistory';
import { familyOfModel, AI_FAMILY_DEFAULT_MODEL, AI_FAMILY_INFO, AI_FAMILY_ORDER, type AiStatus } from '../engine/aiModels';
import { fetchAiStatus, requestNarration } from '../engine/aiClient';
import {
  NARRATION_STYLES,
  formatMmSs,
  isNarrationStyle,
  scriptToSrt,
  scriptToText,
  type NarrationStyle,
} from '../engine/narration';
import { MAX_COMPARE, compareRow, fmtCompare, shareSeries, toggleCompare } from '../engine/runCompare';
import { SCENARIO_INFO } from '../engine/scenarios';
import type { ScenarioId } from '../engine/types';
import './history.css';

export interface HistoryPanelProps {
  open: boolean;
  onClose: () => void;
  /** id da run em andamento, destacada e atualizada ao vivo */
  currentRunId?: string;
  /** incrementa quando a run atual é salva, para recarregar a lista */
  refreshKey?: number;
  /** recarregar a configuração da run no simulador (rodar de novo) */
  onRerun: (record: RunRecord) => void;
  /** abrir o estúdio de vídeo para esta run */
  onMakeVideo?: (record: RunRecord) => void;
}

const SCENARIO_COLORS: Record<ScenarioId, string> = {
  'food-dilemma': '#16a34a',
  'economy-100': '#ca8a04',
  territory: '#dc2626',
  debate: '#7c3aed',
  politics: '#2563eb',
  societies: '#0d9488',
};

const SCENARIO_SHORT: Record<ScenarioId, string> = {
  'food-dilemma': 'Cooperação',
  'economy-100': 'Economia',
  territory: 'Domínio',
  debate: 'Debate',
  politics: 'Política',
  societies: 'Sociedades',
};

const MILESTONE_ICON: Record<MilestoneKind, React.ComponentType<{ size?: number }>> = {
  election: Vote,
  coup: Zap,
  domination: Crown,
  consensus: Handshake,
  policy: ScrollText,
  contact: Flag,
  war: Zap,
  peace: Handshake,
  alliance: Handshake,
  revolt: Zap,
  famine: Skull,
  crisis: TrendingUp,
  extinction: Skull,
  lead: TrendingUp,
  start: Flag,
  end: Flag,
};

const MILESTONE_LABEL: Record<MilestoneKind, string> = {
  election: 'Eleição',
  coup: 'Golpe',
  domination: 'Domínio',
  consensus: 'Consenso',
  policy: 'Plataforma',
  contact: 'Contato',
  war: 'Guerra',
  peace: 'Paz',
  alliance: 'Aliança',
  revolt: 'Revolta',
  famine: 'Fome',
  crisis: 'Crise',
  extinction: 'Extinção',
  lead: 'Virada',
  start: 'Início',
  end: 'Fim',
};

const PAGE = 120;

function fmtDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function modelColor(model: string): string {
  return AI_FAMILY_INFO[familyOfModel(model)].color;
}

function slug(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'run'
  );
}

function download(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* cai no método antigo */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function ModelChip({ model }: { model: string }) {
  return (
    <span className="hist-model-chip" title={model} style={{ ['--chip' as string]: modelColor(model) }}>
      <Bot size={11} />
      {modelFamilyLabel(model)}
    </span>
  );
}

function ScenarioChip({ scenario }: { scenario: ScenarioId }) {
  return (
    <span className="hist-scn-chip" style={{ ['--chip' as string]: SCENARIO_COLORS[scenario] }} title={SCENARIO_INFO[scenario].label}>
      {SCENARIO_SHORT[scenario]}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------------

const RunListItem = React.memo(function RunListItem({
  meta,
  active,
  live,
  onSelect,
  onToggleStar,
  compared,
  compareFull,
  onToggleCompare,
}: {
  meta: RunMeta;
  active: boolean;
  live: boolean;
  onSelect: (id: string) => void;
  onToggleStar: (id: string, starred: boolean) => void;
  compared: boolean;
  compareFull: boolean;
  onToggleCompare: (id: string) => void;
}) {
  const families = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of meta.aiModels) {
      const l = modelFamilyLabel(m);
      if (!seen.has(l)) seen.set(l, m);
    }
    return [...seen.values()];
  }, [meta.aiModels]);
  return (
    <li
      className={`hist-item${active ? ' is-active' : ''}${live ? ' is-live' : ''}`}
      onClick={() => onSelect(meta.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(meta.id);
        }
      }}
      tabIndex={0}
      role="option"
      aria-selected={active}
    >
      <div className="hist-item-top">
        <span className="hist-item-title">{meta.title}</span>
        <button
          type="button"
          className={`hist-cmp-toggle${compared ? ' is-on' : ''}`}
          title={compared ? 'Tirar da comparação' : compareFull ? `Já há ${MAX_COMPARE} runs na comparação` : 'Comparar com outras runs'}
          aria-pressed={compared}
          disabled={!compared && compareFull}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCompare(meta.id);
          }}
        >
          {compared ? <Check size={11} /> : <GitCompare size={11} />}
          Comparar
        </button>
        <button
          type="button"
          className={`hist-star${meta.starred ? ' is-on' : ''}`}
          title={meta.starred ? 'Tirar dos favoritos' : 'Marcar como favorita'}
          aria-pressed={!!meta.starred}
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar(meta.id, !meta.starred);
          }}
        >
          <Star size={14} />
        </button>
      </div>
      <div className="hist-item-meta">
        <ScenarioChip scenario={meta.scenario} />
        {live && <span className="hist-live-badge">ao vivo</span>}
        {!live && !meta.finished && <span className="hist-muted-badge">parada</span>}
        <span>{fmtDate(meta.createdAt)}</span>
        <span>· {meta.generations} ger.</span>
        {meta.videos && meta.videos.length > 0 && (
          <span className="hist-video-badge" title={`${meta.videos.length} vídeo(s) gravado(s)`}>
            <Film size={11} /> {meta.videos.length}
          </span>
        )}
      </div>
      <p className="hist-item-summary">{meta.summary}</p>
      {(families.length > 0 || meta.spark.length > 1) && (
        <div className="hist-item-foot">
          <div className="hist-item-models">
            {families.map((m) => (
              <ModelChip key={m} model={m} />
            ))}
          </div>
          {meta.spark.length > 1 && <Spark values={meta.spark} color={meta.config.species.find((s) => s.enabled)?.color} />}
        </div>
      )}
    </li>
  );
});

function Spark({ values, color }: { values: number[]; color?: string }) {
  const w = 64;
  const h = 18;
  const d = values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 1 - v * (h - 2)).toFixed(1)}`)
    .join(' ');
  return (
    <svg className="hist-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
      <path d={d} fill="none" stroke={color ?? '#0f766e'} strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Gráfico da run
// ---------------------------------------------------------------------------

interface ChartProps {
  rec: RunRecord;
}

function RunChart({ rec }: ChartProps) {
  const [mode, setMode] = useState<'stack' | 'lines'>('stack');
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const metric = mainMetricOf(rec.scenario);
  const secondary = secondaryMetricOf(rec.scenario);

  const W = 720;
  const H = 240;
  const padL = 44;
  const padR = secondary ? 40 : 12;
  const padT = 12;
  const padB = 24;
  const iw = W - padL - padR;
  const ih = H - padT - padB;

  const samples = useMemo<StoredSnapshot[]>(() => {
    const h = rec.history;
    const step = h.length > 320 ? Math.ceil(h.length / 320) : 1;
    const out: StoredSnapshot[] = [];
    for (let i = 0; i < h.length; i += step) out.push(h[i]);
    if (h.length && out[out.length - 1] !== h[h.length - 1]) out.push(h[h.length - 1]);
    return out;
  }, [rec.history]);

  const groups = useMemo(() => {
    const ids = new Set<string>();
    for (const s of samples) for (const [k, v] of Object.entries(s[metric.key])) if (v > 0) ids.add(k);
    return rec.config.species
      .filter((sp) => ids.has(sp.id))
      .map((sp) => ({ id: sp.id, name: sp.name, color: sp.color }))
      .concat([...ids].filter((id) => !rec.config.species.some((sp) => sp.id === id)).map((id) => ({ id, name: id, color: '#94a3b8' })));
  }, [samples, metric.key, rec.config.species]);

  const g0 = samples[0]?.generation ?? 0;
  const g1 = samples[samples.length - 1]?.generation ?? 1;
  const xFor = useCallback((g: number) => padL + (g1 === g0 ? iw : ((g - g0) / (g1 - g0)) * iw), [g0, g1, iw]);

  const maxY = useMemo(() => {
    let m = 1;
    for (const s of samples) {
      const vals = groups.map((g) => s[metric.key][g.id] ?? 0);
      m = Math.max(m, mode === 'stack' ? vals.reduce((a, b) => a + b, 0) : Math.max(0, ...vals));
    }
    return m * 1.04;
  }, [samples, groups, metric.key, mode]);
  const yFor = (v: number) => padT + ih - (v / maxY) * ih;

  const paths = useMemo(() => {
    if (samples.length < 2) return [];
    const base = new Array<number>(samples.length).fill(0);
    return groups.map((g) => {
      const top: string[] = [];
      const bot: string[] = [];
      samples.forEach((s, i) => {
        const v = s[metric.key][g.id] ?? 0;
        const x = xFor(s.generation).toFixed(1);
        if (mode === 'stack') {
          bot.push(`${x},${yFor(base[i]).toFixed(1)}`);
          base[i] += v;
          top.push(`${x},${yFor(base[i]).toFixed(1)}`);
        } else {
          top.push(`${x},${yFor(v).toFixed(1)}`);
        }
      });
      const d = mode === 'stack' ? `M${top.join(' L')} L${bot.reverse().join(' L')} Z` : `M${top.join(' L')}`;
      return { ...g, d };
    });
  }, [samples, groups, metric.key, mode, maxY, xFor]);

  const secPath = useMemo(() => {
    if (!secondary || samples.length < 2) return '';
    let d = '';
    let pen = false;
    for (const s of samples) {
      const v = secondary.value(s);
      if (v === null || !Number.isFinite(v)) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${xFor(s.generation).toFixed(1)},${(padT + ih - Math.max(0, Math.min(1, v)) * ih).toFixed(1)} `;
      pen = true;
    }
    return d;
  }, [secondary, samples, xFor, ih]);

  const markers = useMemo(
    () =>
      rec.events
        .filter((e) => e.kind !== 'policy')
        .slice(-60)
        .map((e) => ({ ...e, x: xFor(e.generation) })),
    [rec.events, xFor],
  );

  const ticks = useMemo(() => {
    const n = 5;
    return Array.from({ length: n + 1 }, (_, i) => (maxY / 1.04) * (i / n));
  }, [maxY]);
  const fmtVal = (v: number) =>
    metric.key === 'wealthBySpecies' ? (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : Math.round(v).toString()) : Math.round(v).toString();

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || samples.length < 2) return;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const g = g0 + ((x - padL) / iw) * (g1 - g0);
    let best = 0;
    let bd = Infinity;
    samples.forEach((s, i) => {
      const d = Math.abs(s.generation - g);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHover(best);
  };

  const hs = hover !== null ? samples[hover] : null;
  const hoverLeftPct = hs ? (xFor(hs.generation) / W) * 100 : 0;

  if (samples.length < 2) {
    return <div className="hist-chart-empty">Poucos dados para o gráfico: a run tem {samples.length} ponto.</div>;
  }

  return (
    <div className="hist-chart">
      <div className="hist-chart-head">
        <div className="hist-legend">
          {groups.map((g) => (
            <span key={g.id} className="hist-legend-item">
              <i style={{ background: g.color }} />
              {g.name}
            </span>
          ))}
          {secondary && (
            <span className="hist-legend-item">
              <i className="is-line" />
              {secondary.label}
            </span>
          )}
        </div>
        <div className="hist-seg" role="group" aria-label="Tipo de gráfico">
          <button type="button" className={mode === 'stack' ? 'is-on' : ''} onClick={() => setMode('stack')}>
            Empilhado
          </button>
          <button type="button" className={mode === 'lines' ? 'is-on' : ''} onClick={() => setMode('lines')}>
            Linhas
          </button>
        </div>
      </div>
      <div className="hist-chart-wrap" onMouseLeave={() => setHover(null)}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="hist-chart-svg" onMouseMove={onMove} role="img" aria-label={`${metric.label} por grupo ao longo da run`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={yFor(t)} y2={yFor(t)} className="hist-grid" />
              <text x={padL - 6} y={yFor(t) + 3} className="hist-axis" textAnchor="end">
                {fmtVal(t)}
              </text>
            </g>
          ))}
          {secondary &&
            [0, 0.5, 1].map((v) => (
              <text key={v} x={W - padR + 6} y={padT + ih - v * ih + 3} className="hist-axis hist-axis-sec">
                {v.toFixed(1)}
              </text>
            ))}
          {paths.map((p) =>
            mode === 'stack' ? (
              <path key={p.id} d={p.d} fill={p.color} fillOpacity={0.88} stroke="#fff" strokeWidth={0.6} />
            ) : (
              <path key={p.id} d={p.d} fill="none" stroke={p.color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
            ),
          )}
          {secPath && <path d={secPath} fill="none" stroke="#0f172a" strokeWidth={1.8} strokeDasharray="5 4" strokeLinecap="round" />}
          {markers.map((m, i) => (
            <g key={`${m.generation}-${i}`}>
              <line x1={m.x} x2={m.x} y1={padT} y2={padT + ih} className={`hist-marker hist-marker-${m.kind}`} />
              <circle cx={m.x} cy={padT + 3} r={3.2} className={`hist-marker-dot hist-marker-${m.kind}`}>
                <title>{`${MILESTONE_LABEL[m.kind]} · ${m.generation}: ${m.text}`}</title>
              </circle>
            </g>
          ))}
          <text x={padL} y={H - 6} className="hist-axis">
            {g0}
          </text>
          <text x={W - padR} y={H - 6} className="hist-axis" textAnchor="end">
            {g1}
          </text>
          <text x={padL + iw / 2} y={H - 6} className="hist-axis" textAnchor="middle">
            {rec.config.rules.vocab.timeLabel} · {metric.label}
          </text>
          {hs && <line x1={xFor(hs.generation)} x2={xFor(hs.generation)} y1={padT} y2={padT + ih} className="hist-crosshair" />}
        </svg>
        {hs && (
          <div className={`hist-tip${hoverLeftPct > 60 ? ' is-left' : ''}`} style={{ left: `${hoverLeftPct}%` }}>
            <strong>
              {rec.config.rules.vocab.timeLabel} {hs.generation}
            </strong>
            {groups
              .map((g) => ({ ...g, v: hs[metric.key][g.id] ?? 0 }))
              .sort((a, b) => b.v - a.v)
              .slice(0, 8)
              .map((g) => (
                <span key={g.id}>
                  <i style={{ background: g.color }} />
                  {g.name}
                  <b>{metric.key === 'wealthBySpecies' ? `R$${Math.round(g.v)}` : Math.round(g.v)}</b>
                </span>
              ))}
            {secondary && secondary.value(hs) !== null && (
              <span>
                <i className="is-line" />
                {secondary.label}
                <b>{(secondary.value(hs) ?? 0).toFixed(2)}</b>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vídeos gravados da run
// ---------------------------------------------------------------------------

function RunVideos({ videos }: { videos: RunVideo[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const onCopy = async (path: string) => {
    const ok = await copyText(path);
    setCopied(ok ? path : null);
    window.setTimeout(() => setCopied((c) => (c === path ? null : c)), 1800);
  };
  return (
    <section className="hist-section">
      <h4 className="hist-h">
        Vídeos desta run <span className="hist-h-note">{videos.length}</span>
      </h4>
      <ul className="hist-videos">
        {videos
          .slice()
          .reverse()
          .map((v) => {
            const main = v.mp4Path ?? v.path;
            return (
              <li key={v.path}>
                <Film size={14} className="hist-video-ico" />
                <div className="hist-video-main">
                  <span className="hist-video-name" title={main}>
                    {fileName(main)}
                  </span>
                  <span className="hist-video-meta">
                    <b>{v.format === 'shorts' ? 'Shorts 9:16' : '16:9'}</b> · {fmtDuration(v.durationMs)} · {fmtDate(v.createdAt)}
                    {v.mp4Path && v.mp4Path !== v.path ? ` · original ${fileName(v.path)}` : ''}
                  </span>
                </div>
                <button type="button" className="btn-secondary-sm" onClick={() => void onCopy(main)} title={`Copiar caminho: ${main}`}>
                  {copied === main ? <Check size={13} /> : <Copy size={13} />}
                  {copied === main ? 'Copiado' : 'Copiar caminho'}
                </button>
              </li>
            );
          })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Roteiro com IA
// ---------------------------------------------------------------------------

type RunScript = NonNullable<RunRecord['script']>;

interface ScriptSectionProps {
  rec: RunRecord;
  spg: number;
  onSpgChange: (v: number) => void;
  onSave: (script: RunScript) => void;
  onUseInPackage: (script: RunScript) => void;
}

function ScriptSection({ rec, spg, onSpgChange, onSave, onUseInPackage }: ScriptSectionProps) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [model, setModel] = useState('');
  const [style, setStyle] = useState<NarrationStyle>(isNarrationStyle(rec.script?.style) ? rec.script.style : 'documentario');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [script, setScript] = useState<RunScript | null>(rec.script ?? null);
  const [flash, setFlash] = useState<'copied' | 'used' | 'fail' | null>(null);
  const routerId = rec.config.ai.routerId;

  useEffect(() => {
    let alive = true;
    void fetchAiStatus(routerId).then((st) => {
      if (!alive) return;
      setStatus(st);
      setModel((cur) => cur || st.familyDefaults.claude || AI_FAMILY_DEFAULT_MODEL.claude);
    });
    return () => {
      alive = false;
    };
  }, [routerId]);

  const groups = useMemo(() => {
    const models = status?.models ?? [];
    return AI_FAMILY_ORDER.map((fam) => ({ fam, models: models.filter((m) => m.family === fam) })).filter((g) => g.models.length > 0);
  }, [status]);
  const selected = model || AI_FAMILY_DEFAULT_MODEL.claude;
  const inCatalog = groups.some((g) => g.models.some((m) => m.id === selected));

  const flashFor = (f: 'copied' | 'used' | 'fail') => {
    setFlash(f);
    window.setTimeout(() => setFlash((cur) => (cur === f ? null : cur)), 2000);
  };

  const generate = async () => {
    setBusy(true);
    setError(null);
    const res = await requestNarration(buildRunDigest(rec), { model: selected, style, secondsPerGeneration: spg, routerId });
    setBusy(false);
    if (!res.ok || !res.script) {
      setError(res.error || 'o modelo não devolveu um roteiro');
      return;
    }
    const next: RunScript = {
      ...res.script,
      model: res.model || selected,
      createdAt: Date.now(),
      style,
      secondsPerGeneration: res.secondsPerGeneration,
    };
    setScript(next);
    onSave(next);
  };

  const base = `${slug(rec.title)}-${rec.id.slice(-6)}`;
  const scriptSpg = script?.secondsPerGeneration;

  return (
    <section className="hist-section hist-ai-script">
      <h4 className="hist-h">
        <Sparkles size={15} /> Roteiro com IA <span className="hist-h-note">narração fiel aos dados da run</span>
      </h4>
      <div className="hist-ai-controls">
        <label>
          Modelo
          <select value={selected} onChange={(e) => setModel(e.target.value)} disabled={busy}>
            {!inCatalog && <option value={selected}>{selected}</option>}
            {groups.map((g) => (
              <optgroup key={g.fam} label={AI_FAMILY_INFO[g.fam].label}>
                {g.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                    {m.id === status?.familyDefaults[g.fam] ? ' (padrão)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Estilo
          <select value={style} onChange={(e) => isNarrationStyle(e.target.value) && setStyle(e.target.value)} disabled={busy}>
            {(Object.keys(NARRATION_STYLES) as NarrationStyle[]).map((k) => (
              <option key={k} value={k}>
                {NARRATION_STYLES[k].label} · {NARRATION_STYLES[k].hint}
              </option>
            ))}
          </select>
        </label>
        <label className="hist-ai-spg">
          s por {rec.config.rules.vocab.timeLabel.toLowerCase()}
          <input
            type="number"
            min={0.2}
            max={20}
            step={0.05}
            value={spg}
            disabled={busy}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) onSpgChange(v);
            }}
          />
        </label>
        <button type="button" className="btn-primary-sm" onClick={() => void generate()} disabled={busy || rec.history.length < 2}>
          {busy ? <Loader2 size={14} className="hist-spin" /> : <Sparkles size={14} />}
          {busy ? 'Escrevendo…' : script ? 'Gerar de novo' : 'Gerar roteiro'}
        </button>
      </div>
      {status && !status.ok && <p className="hist-empty-note">IA indisponível agora: {status.error ?? 'sem rota de modelo'}.</p>}
      {busy && <p className="hist-empty-note">O modelo está escrevendo o roteiro; pode levar até 90 s.</p>}
      {error && <p className="hist-error">Não deu para gerar o roteiro: {error}</p>}
      {script && (
        <div className="hist-ai-result">
          <div className="hist-ai-meta">
            <ModelChip model={script.model} />
            <span>{fmtDate(script.createdAt)}</span>
            {isNarrationStyle(script.style) && <span>· {NARRATION_STYLES[script.style].label}</span>}
            {scriptSpg !== undefined && (
              <span title="Ritmo usado nos tempos do roteiro">
                · {scriptSpg} s por {rec.config.rules.vocab.timeLabel.toLowerCase()}
                {Math.abs(scriptSpg - spg) > 0.001 ? ' (ajustado ao estilo)' : ''}
              </span>
            )}
          </div>
          <div className="hist-pkg-field">
            <span>Título ({script.title.length}/90)</span>
            <div className="hist-pkg-title">{script.title}</div>
          </div>
          <ol className="hist-ai-lines">
            {script.segments.map((seg, i) => (
              <li key={`${seg.t}-${i}`}>
                <time>{formatMmSs(seg.t)}</time>
                <p>{seg.text}</p>
              </li>
            ))}
          </ol>
          <div className="hist-ai-actions">
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={async () => flashFor((await copyText(scriptToText(script))) ? 'copied' : 'fail')}
            >
              {flash === 'copied' ? <Check size={13} /> : <Copy size={13} />}
              {flash === 'copied' ? 'Copiado' : flash === 'fail' ? 'Não deu para copiar' : 'Copiar roteiro'}
            </button>
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() => {
                onUseInPackage(script);
                flashFor('used');
              }}
            >
              {flash === 'used' ? <Check size={13} /> : <Clapperboard size={13} />}
              {flash === 'used' ? 'No pacote' : 'Usar no pacote YouTube'}
            </button>
            <button type="button" className="btn-secondary-sm" onClick={() => download(`${base}.srt`, scriptToSrt(script), 'application/x-subrip;charset=utf-8')}>
              <Captions size={13} /> Baixar legendas .srt
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Detalhe
// ---------------------------------------------------------------------------

interface DetailProps {
  rec: RunRecord;
  live: boolean;
  onRerun: (r: RunRecord) => void;
  onMakeVideo?: (r: RunRecord) => void;
  onMetaChange: (id: string, patch: RunMetaPatch) => void;
  onDeleted: (id: string) => void;
}

function RunDetail({ rec, live, onRerun, onMakeVideo, onMetaChange, onDeleted }: DetailProps) {
  const [title, setTitle] = useState(rec.title);
  const [notes, setNotes] = useState(rec.notes ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const [showPkg, setShowPkg] = useState(false);
  const [spg, setSpg] = useState(DEFAULT_SECONDS_PER_GENERATION);
  const [allEvents, setAllEvents] = useState(false);
  /** Título, descrição e tags vindos do roteiro de IA ("Usar no pacote YouTube"). */
  const [pkgFromScript, setPkgFromScript] = useState<Pick<NonNullable<RunRecord['script']>, 'title' | 'description' | 'tags'> | null>(null);

  const vocab = rec.config.rules.vocab;
  const ranked = useMemo(() => rankGroups(rec), [rec]);
  const metric = mainMetricOf(rec.scenario);
  const milestones = useMemo(() => runMilestones(rec), [rec]);
  const quotes = useMemo(() => notableThoughts(rec.thoughts), [rec.thoughts]);
  const buildPkg = useCallback(() => {
    const auto = youtubePackage(rec, spg);
    if (!pkgFromScript) return auto;
    return {
      title: pkgFromScript.title || auto.title,
      description: `${pkgFromScript.description.trim()}\n\nCAPÍTULOS\n${auto.chapters}\n\nFeito com o simulador Colônia Zero.`,
      chapters: auto.chapters,
      tags: pkgFromScript.tags.length ? pkgFromScript.tags : auto.tags,
    };
  }, [rec, spg, pkgFromScript]);
  const pkg = useMemo(() => (showPkg ? buildPkg() : null), [buildPkg, showPkg]);
  const last = rec.history[rec.history.length - 1];

  const commitTitle = () => {
    const t = title.trim();
    if (t && t !== rec.title) onMetaChange(rec.id, { title: t });
    else setTitle(rec.title);
  };
  const commitNotes = () => {
    if (notes !== (rec.notes ?? '')) onMetaChange(rec.id, { notes });
  };

  const pkgText = (p: ReturnType<typeof youtubePackage>) => `${p.title}\n\n${p.description}\n\nTags: ${p.tags.join(', ')}\n`;

  const onCopy = async () => {
    const ok = await copyText(pkgText(buildPkg()));
    setCopied(ok ? 'ok' : 'fail');
    if (!ok) setShowPkg(true);
    window.setTimeout(() => setCopied(null), 2200);
  };

  const base = `${slug(rec.title)}-${rec.id.slice(-6)}`;
  const shownMilestones = allEvents ? milestones : milestones.slice(0, 40);

  return (
    <div className="hist-detail-inner">
      <header className="hist-detail-head">
        <input
          className="hist-title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setTitle(rec.title);
              e.stopPropagation();
            }
          }}
          aria-label="Título da run"
        />
        <div className="hist-detail-sub">
          <ScenarioChip scenario={rec.scenario} />
          {live ? <span className="hist-live-badge">ao vivo</span> : rec.finished ? <span className="hist-done-badge">terminada</span> : <span className="hist-muted-badge">parada</span>}
          <span>{fmtDate(rec.createdAt)}</span>
          <span>
            · {rec.generations} {pluralTime(vocab.timeLabel, rec.generations)}
          </span>
          {rec.config.rules.seed !== undefined && <span>· semente {rec.config.rules.seed}</span>}
        </div>
        <p className="hist-summary">{rec.summary}</p>
      </header>

      <div className="hist-actions">
        <button type="button" className="btn-primary-sm" onClick={() => onRerun(rec)}>
          <RotateCcw size={14} /> Rodar de novo
        </button>
        {onMakeVideo && (
          <button type="button" className="btn-primary-sm hist-btn-video" onClick={() => onMakeVideo(rec)}>
            <Clapperboard size={14} /> Fazer vídeo
          </button>
        )}
        <button type="button" className="btn-secondary-sm" onClick={onCopy}>
          {copied === 'ok' ? <Check size={14} /> : <Copy size={14} />}
          {copied === 'ok' ? 'Copiado' : copied === 'fail' ? 'Não deu para copiar' : 'Copiar pacote YouTube'}
        </button>
        <button type="button" className="btn-secondary-sm" onClick={() => download(`${base}.json`, runToJson(rec), 'application/json')}>
          <FileJson size={14} /> JSON
        </button>
        <button type="button" className="btn-secondary-sm" onClick={() => download(`${base}.csv`, runToCsv(rec), 'text/csv;charset=utf-8')}>
          <FileSpreadsheet size={14} /> CSV
        </button>
        <span className="hist-actions-spacer" />
        {confirmDelete ? (
          <span className="hist-confirm" role="alert">
            Apagar esta run?
            <button
              type="button"
              className="hist-btn-danger"
              onClick={async () => {
                await deleteRun(rec.id);
                onDeleted(rec.id);
              }}
            >
              Apagar
            </button>
            <button type="button" className="btn-secondary-sm" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </button>
          </span>
        ) : (
          <button type="button" className="btn-danger-ghost hist-btn-delete" onClick={() => setConfirmDelete(true)} disabled={live} title={live ? 'A run ao vivo não pode ser apagada' : 'Apagar run'}>
            <Trash2 size={14} /> Apagar
          </button>
        )}
      </div>

      {rec.videos && rec.videos.length > 0 && <RunVideos videos={rec.videos} />}

      <section className="hist-section">
        <RunChart rec={rec} />
      </section>

      <section className="hist-section hist-grid-2">
        <div>
          <h4 className="hist-h">
            {vocab.groupLabelPlural} <span className="hist-h-note">início → fim</span>
          </h4>
          <ul className="hist-groups">
            {ranked.map((g) => {
              const sp = rec.config.species.find((s) => s.id === g.id);
              const model = sp?.behavior === 'ai-agent' ? sp.aiModel || rec.config.ai.defaultModel : undefined;
              return (
                <li key={g.id}>
                  <i className="hist-dot" style={{ background: g.color }} />
                  <span className="hist-group-name">{g.name}</span>
                  {model && <ModelChip model={model} />}
                  <span className="hist-group-val">
                    {sp?.initialCount ?? 0} → <b>{g.count}</b>
                    {metric.key !== 'counts' && (
                      <em>{metric.key === 'wealthBySpecies' ? ` · R$${Math.round(g.value)}` : ` · ${Math.round(g.value)} terr.`}</em>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {rec.aiModels.length > 0 && (
            <div className="hist-models-row">
              <span className="hist-h-note">Modelos:</span>
              {rec.aiModels.map((m) => (
                <span key={m} className="hist-model-full" title={m}>
                  <i style={{ background: modelColor(m) }} />
                  {m}
                </span>
              ))}
              {!rec.config.ai.enabled && <span className="hist-h-note">(IA desligada: regra local)</span>}
            </div>
          )}
          {last && (
            <dl className="hist-stats">
              <div>
                <dt>Vivos</dt>
                <dd>{last.totalAlive}</dd>
              </div>
              <div>
                <dt>Gini</dt>
                <dd>{last.gini.toFixed(2)}</dd>
              </div>
              {rec.scenario === 'debate' && (
                <div>
                  <dt>Convicção</dt>
                  <dd>{last.avgConviction.toFixed(2)}</dd>
                </div>
              )}
              {last.government && (
                <div>
                  <dt>Aprovação</dt>
                  <dd>{Math.round(last.government.approval * 100)}%</dd>
                </div>
              )}
              <div>
                <dt>Eventos</dt>
                <dd>{rec.events.length}</dd>
              </div>
            </dl>
          )}
        </div>

        <div>
          <h4 className="hist-h">
            Linha do tempo <span className="hist-h-note">{milestones.length}</span>
          </h4>
          {milestones.length === 0 ? (
            <p className="hist-empty-note">Nenhum evento marcante nesta run.</p>
          ) : (
            <ol className="hist-timeline">
              {shownMilestones.map((m, i) => {
                const Icon = MILESTONE_ICON[m.kind];
                const color = m.speciesId ? rec.config.species.find((s) => s.id === m.speciesId)?.color : undefined;
                return (
                  <li key={`${m.generation}-${m.kind}-${i}`} className={`hist-ev hist-ev-${m.kind}`}>
                    <span className="hist-ev-icon" style={color ? { ['--ev' as string]: color } : undefined}>
                      <Icon size={13} />
                    </span>
                    <span className="hist-ev-gen">{m.generation}</span>
                    <span className="hist-ev-text">{m.text}</span>
                  </li>
                );
              })}
            </ol>
          )}
          {milestones.length > 40 && (
            <button type="button" className="hist-link" onClick={() => setAllEvents((v) => !v)}>
              {allEvents ? 'Mostrar menos' : `Mostrar todos (${milestones.length})`}
            </button>
          )}
        </div>
      </section>

      {quotes.length > 0 && (
        <section className="hist-section">
          <h4 className="hist-h">
            Falas marcantes das IAs <span className="hist-h-note">{rec.thoughts.length} pensamentos gravados</span>
          </h4>
          <ul className="hist-quotes">
            {quotes.map((q) => {
              const color = rec.config.species.find((s) => s.id === q.speciesId)?.color ?? '#64748b';
              return (
                <li key={q.id} style={{ ['--q' as string]: color }}>
                  <Quote size={14} className="hist-quote-ico" />
                  <p>{q.thought}</p>
                  <footer>
                    <b>{q.speciesName}</b>
                    <ModelChip model={q.model} />
                    <span>
                      {vocab.timeLabel} {q.generation} · {q.choiceLabel}
                    </span>
                  </footer>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ScriptSection
        rec={rec}
        spg={spg}
        onSpgChange={setSpg}
        onSave={(script) => onMetaChange(rec.id, { script })}
        onUseInPackage={(script) => {
          setPkgFromScript({ title: script.title, description: script.description, tags: script.tags });
          setShowPkg(true);
        }}
      />

      <section className="hist-section">
        <h4 className="hist-h">Notas e roteiro</h4>
        <textarea
          className="hist-notes"
          value={notes}
          placeholder="Ideias para o vídeo, momentos para cortar, observações…"
          onChange={(e) => setNotes(e.target.value)}
          onBlur={commitNotes}
          rows={3}
        />
      </section>

      <section className="hist-section">
        <button type="button" className={`hist-collapse${showPkg ? ' is-open' : ''}`} onClick={() => setShowPkg((v) => !v)} aria-expanded={showPkg}>
          <ChevronDown size={15} /> Pacote para o YouTube
        </button>
        {showPkg && pkg && (
          <div className="hist-pkg">
            {pkgFromScript && (
              <p className="hist-pkg-from-ai">
                <Sparkles size={13} /> Título, descrição e tags do roteiro com IA (capítulos automáticos).
                <button type="button" className="hist-link" onClick={() => setPkgFromScript(null)}>
                  Voltar ao automático
                </button>
              </p>
            )}
            <label className="hist-pkg-spg">
              Segundos por {vocab.timeLabel.toLowerCase()} no vídeo
              <input
                type="number"
                min={0.2}
                max={20}
                step={0.05}
                value={spg}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) setSpg(v);
                }}
              />
            </label>
            <div className="hist-pkg-field">
              <span>Título ({pkg.title.length}/90)</span>
              <div className="hist-pkg-title">{pkg.title}</div>
            </div>
            <div className="hist-pkg-field">
              <span>Descrição</span>
              <pre>{pkg.description}</pre>
            </div>
            <div className="hist-pkg-field">
              <span>Tags</span>
              <div className="hist-pkg-tags">
                {pkg.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Comparar runs
// ---------------------------------------------------------------------------

function CompareChart({ rec, maxGen }: { rec: RunRecord; maxGen: number }) {
  const series = useMemo(() => shareSeries(rec), [rec]);
  const row = useMemo(() => compareRow(rec), [rec]);
  const W = 360;
  const H = 150;
  const padL = 32;
  const padR = 8;
  const padT = 8;
  const padB = 20;
  const iw = W - padL - padR;
  const ih = H - padT - padB;
  const xFor = (g: number) => padL + (maxGen > 0 ? (g / maxGen) * iw : 0);
  const yFor = (v: number) => padT + ih - v * ih;

  const paths = useMemo(() => {
    const pts = series.points;
    if (pts.length < 2) return [];
    const base = new Array<number>(pts.length).fill(0);
    return series.groups.map((g) => {
      const top: string[] = [];
      const bot: string[] = [];
      pts.forEach((p, i) => {
        const x = xFor(p.generation).toFixed(1);
        bot.push(`${x},${yFor(base[i]).toFixed(1)}`);
        base[i] += p.shares[g.id] ?? 0;
        top.push(`${x},${yFor(base[i]).toFixed(1)}`);
      });
      return { ...g, d: `M${top.join(' L')} L${bot.reverse().join(' L')} Z` };
    });
  }, [series, maxGen]); // xFor/yFor dependem só de maxGen

  return (
    <div className="hist-cmp-card">
      <div className="hist-cmp-card-head">
        <strong title={rec.title}>{rec.title}</strong>
        <ScenarioChip scenario={rec.scenario} />
      </div>
      {paths.length === 0 ? (
        <div className="hist-chart-empty">Poucos dados para o gráfico.</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="hist-cmp-svg" role="img" aria-label={`${row.metricLabel}: fatia de cada grupo em ${rec.title}`}>
          {[0, 0.5, 1].map((v) => (
            <g key={v}>
              <line x1={padL} x2={W - padR} y1={yFor(v)} y2={yFor(v)} className="hist-grid" />
              <text x={padL - 5} y={yFor(v) + 3} className="hist-axis" textAnchor="end">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          {paths.map((p) => (
            <path key={p.id} d={p.d} fill={p.color} fillOpacity={0.88} stroke="#fff" strokeWidth={0.5}>
              <title>{p.name}</title>
            </path>
          ))}
          {row.resolvedAt !== null && (
            <line x1={xFor(row.resolvedAt)} x2={xFor(row.resolvedAt)} y1={padT} y2={padT + ih} className="hist-marker hist-marker-domination" />
          )}
          <text x={padL} y={H - 5} className="hist-axis">
            0
          </text>
          <text x={W - padR} y={H - 5} className="hist-axis" textAnchor="end">
            {maxGen}
          </text>
          <text x={padL + iw / 2} y={H - 5} className="hist-axis" textAnchor="middle">
            {row.metricLabel} (fatia)
          </text>
        </svg>
      )}
      <div className="hist-legend hist-cmp-legend">
        {series.groups.map((g) => (
          <span key={g.id} className="hist-legend-item">
            <i style={{ background: g.color }} />
            {g.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function RunCompare({ ids, onBack, onRemove }: { ids: string[]; onBack: () => void; onRemove: (id: string) => void }) {
  const [recs, setRecs] = useState<Record<string, RunRecord | null>>({});
  const key = ids.join('|');
  useEffect(() => {
    let alive = true;
    Promise.all(ids.map((id) => getRun(id).then((r) => [id, r ?? null] as const))).then((pairs) => {
      if (alive) setRecs(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, [key]); // ids muda de identidade a cada render; a chave basta

  const loaded = useMemo(() => ids.map((id) => recs[id]).filter((r): r is RunRecord => !!r), [recs, key]);
  const rows = useMemo(() => loaded.map(compareRow), [loaded]);
  const maxGen = Math.max(1, ...rows.map((r) => r.generations));
  const pending = ids.some((id) => !(id in recs));

  const cells: Array<{ label: string; get: (r: (typeof rows)[number]) => React.ReactNode }> = [
    { label: 'Cenário', get: (r) => <ScenarioChip scenario={r.scenario} /> },
    { label: 'Duração', get: (r) => `${r.generations} ${pluralTime(r.timeLabel, r.generations)}` },
    {
      label: 'Vencedor / à frente',
      get: (r) =>
        r.winner ? (
          <span className="hist-cmp-winner">
            <i style={{ background: r.winner.color }} />
            {r.winner.name}
            <small>
              {r.winner.dominant ? 'domínio · ' : ''}
              {fmtCompare.pct(r.winner.share)} {r.metricLabel.toLowerCase()}
            </small>
          </span>
        ) : (
          fmtCompare.dash
        ),
    },
    { label: 'Domínio / consenso em', get: (r) => (r.resolvedAt === null ? fmtCompare.dash : `${r.timeLabel.toLowerCase()} ${r.resolvedAt}`) },
    { label: 'Eleições', get: (r) => fmtCompare.int(r.elections) },
    { label: 'Golpes', get: (r) => fmtCompare.int(r.coups) },
    { label: 'Conversões', get: (r) => fmtCompare.int(r.conversions) },
    { label: 'Gini final', get: (r) => fmtCompare.gini(r.finalGini) },
    { label: 'Modelos de IA', get: (r) => fmtCompare.list(r.models) },
    { label: 'Semente', get: (r) => fmtCompare.seed(r.seed) },
  ];

  return (
    <div className="hist-detail-inner hist-cmp">
      <header className="hist-detail-head hist-cmp-head">
        <button type="button" className="btn-secondary-sm" onClick={onBack}>
          <ArrowLeft size={14} /> Voltar
        </button>
        <h2>
          <GitCompare size={17} /> Comparar {ids.length} runs
        </h2>
      </header>
      {pending && loaded.length === 0 ? (
        <p className="hist-empty-note">Carregando runs…</p>
      ) : (
        <>
          <section className="hist-section">
            <h4 className="hist-h">Métrica principal por grupo · mesma escala (fatia de 0 a 100%) e mesmo eixo de tempo</h4>
            <div className="hist-cmp-grid">
              {loaded.map((r) => (
                <CompareChart key={r.id} rec={r} maxGen={maxGen} />
              ))}
            </div>
          </section>
          <section className="hist-section">
            <h4 className="hist-h">Tabela</h4>
            <div className="hist-cmp-table-wrap">
              <table className="hist-cmp-table">
                <thead>
                  <tr>
                    <th />
                    {rows.map((r) => (
                      <th key={r.id} scope="col">
                        <span className="hist-cmp-th">
                          <span title={r.title}>{r.title}</span>
                          <button type="button" className="hist-cmp-remove" title="Tirar da comparação" onClick={() => onRemove(r.id)}>
                            <X size={12} />
                          </button>
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cells.map((c) => (
                    <tr key={c.label}>
                      <th scope="row">{c.label}</th>
                      {rows.map((r) => (
                        <td key={r.id}>{c.get(r)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ids.some((id) => recs[id] === null) && <p className="hist-empty-note">Alguma run escolhida não existe mais no histórico.</p>}
          </section>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

export function HistoryPanel({ open, onClose, currentRunId, refreshKey = 0, onRerun, onMakeVideo }: HistoryPanelProps) {
  const [metas, setMetas] = useState<RunMeta[] | null>(null);
  const [query, setQuery] = useState('');
  const [scenario, setScenario] = useState<ScenarioId | 'all'>('all');
  const [starredFirst, setStarredFirst] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<RunRecord | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const loadSeq = useRef(0);

  // Lista leve: recarrega ao abrir e quando a run atual é salva.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    listRunMetas()
      .then((list) => {
        if (alive) {
          setMetas(list);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => alive && setLoadError(String(err)));
    return () => {
      alive = false;
    };
  }, [open, refreshKey]);

  // Seleção padrão: a run ao vivo ou a mais recente.
  useEffect(() => {
    if (!open || !metas) return;
    if (selectedId && metas.some((m) => m.id === selectedId)) return;
    const pick = (currentRunId && metas.find((m) => m.id === currentRunId)) || metas[0];
    setSelectedId(pick ? pick.id : null);
  }, [open, metas, selectedId, currentRunId]);

  // Registro completo só da run escolhida (e atualizado ao vivo se for a atual).
  const liveSelected = selectedId !== null && selectedId === currentRunId;
  useEffect(() => {
    if (!open || !selectedId) {
      setSelected(null);
      return;
    }
    const seq = ++loadSeq.current;
    getRun(selectedId).then((r) => {
      if (seq === loadSeq.current) setSelected(r ?? null);
    });
    // refreshKey só importa para a run ao vivo
  }, [open, selectedId, liveSelected ? refreshKey : 0]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => setLimit(PAGE), [query, scenario, starredFirst]);

  const counts = useMemo(() => {
    const c: Partial<Record<ScenarioId, number>> = {};
    for (const m of metas ?? []) c[m.scenario] = (c[m.scenario] ?? 0) + 1;
    return c;
  }, [metas]);

  const filtered = useMemo(() => {
    if (!metas) return [];
    const q = query
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim();
    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase();
    let list = metas.filter((m) => {
      if (scenario !== 'all' && m.scenario !== scenario) return false;
      if (!q) return true;
      const hay = norm(
        [m.title, m.summary, m.notes ?? '', m.config.name, ...m.config.species.map((s) => s.name), ...m.aiModels.map(modelFamilyLabel), SCENARIO_SHORT[m.scenario]].join(' '),
      );
      return q.split(/\s+/).every((w) => hay.includes(w));
    });
    if (starredFirst) list = list.slice().sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || b.createdAt - a.createdAt);
    return list;
  }, [metas, query, scenario, starredFirst]);

  const onMetaChange = useCallback(
    (id: string, patch: RunMetaPatch) => {
      const { script: _script, ...metaPatch } = patch;
      setMetas((prev) => prev?.map((m) => (m.id === id ? { ...m, ...metaPatch } : m)) ?? prev);
      setSelected((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
      void updateRunMeta(id, patch);
    },
    [],
  );
  const onToggleStar = useCallback((id: string, starred: boolean) => onMetaChange(id, { starred }), [onMetaChange]);
  const onSelect = useCallback((id: string) => {
    setSelectedId(id);
    setComparing(false);
  }, []);
  const onToggleCompare = useCallback((id: string) => setCompareIds((prev) => toggleCompare(prev, id)), []);
  // Runs apagadas saem da comparação; com menos de 2, volta ao detalhe.
  useEffect(() => {
    if (!metas) return;
    setCompareIds((prev) => (prev.every((id) => metas.some((m) => m.id === id)) ? prev : prev.filter((id) => metas.some((m) => m.id === id))));
  }, [metas]);
  useEffect(() => {
    if (compareIds.length < 2) setComparing(false);
  }, [compareIds.length]);
  const onDeleted = useCallback((id: string) => {
    setMetas((prev) => prev?.filter((m) => m.id !== id) ?? prev);
    setSelectedId(null);
    setSelected(null);
  }, []);

  if (!open) return null;

  return (
    <div className="hist-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hist-panel" role="dialog" aria-modal="true" aria-label="Histórico de runs">
        <aside className="hist-side">
          <div className="hist-side-head">
            <h3>
              <History size={17} /> Histórico
              <span className="hist-count">{metas?.length ?? 0}</span>
            </h3>
            {compareIds.length >= 2 && (
              <button
                type="button"
                className={`hist-cmp-open${comparing ? ' is-on' : ''}`}
                onClick={() => setComparing(true)}
                title="Comparar as runs marcadas lado a lado"
              >
                <GitCompare size={13} /> Comparar ({compareIds.length})
              </button>
            )}
            {compareIds.length > 0 && (
              <button type="button" className="hist-link hist-cmp-clear" onClick={() => setCompareIds([])} title="Desmarcar todas">
                limpar
              </button>
            )}
            <button type="button" className="icon-ghost-btn hist-close-mobile" onClick={onClose} title="Fechar (Esc)">
              <X size={18} />
            </button>
          </div>
          <label className="hist-search">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por título, grupo, modelo…" />
            {query && (
              <button type="button" onClick={() => setQuery('')} title="Limpar busca">
                <X size={12} />
              </button>
            )}
          </label>
          <div className="hist-filters">
            <button type="button" className={scenario === 'all' ? 'is-on' : ''} onClick={() => setScenario('all')}>
              Todos
            </button>
            {(Object.keys(SCENARIO_SHORT) as ScenarioId[])
              .filter((s) => counts[s])
              .map((s) => (
                <button
                  key={s}
                  type="button"
                  className={scenario === s ? 'is-on' : ''}
                  style={{ ['--chip' as string]: SCENARIO_COLORS[s] }}
                  onClick={() => setScenario(scenario === s ? 'all' : s)}
                >
                  {SCENARIO_SHORT[s]} <small>{counts[s]}</small>
                </button>
              ))}
            <button type="button" className={`hist-filter-star${starredFirst ? ' is-on' : ''}`} onClick={() => setStarredFirst((v) => !v)} title="Favoritas primeiro" aria-pressed={starredFirst}>
              <Star size={12} /> primeiro
            </button>
          </div>
          {loadError && <p className="hist-error">Não foi possível ler o histórico: {loadError}</p>}
          {metas === null ? (
            <p className="hist-empty-note">Carregando…</p>
          ) : filtered.length === 0 ? (
            <div className="hist-empty">
              <History size={28} />
              <p>{metas.length === 0 ? 'Nenhuma run gravada ainda. Dê Play numa simulação: ela aparece aqui sozinha.' : 'Nenhuma run com esse filtro.'}</p>
            </div>
          ) : (
            <ul className="hist-list" role="listbox" aria-label="Runs gravadas">
              {filtered.slice(0, limit).map((m) => (
                <RunListItem
                  key={m.id}
                  meta={m}
                  active={!comparing && m.id === selectedId}
                  live={m.id === currentRunId}
                  onSelect={onSelect}
                  onToggleStar={onToggleStar}
                  compared={compareIds.includes(m.id)}
                  compareFull={compareIds.length >= MAX_COMPARE}
                  onToggleCompare={onToggleCompare}
                />
              ))}
              {filtered.length > limit && (
                <li className="hist-more">
                  <button type="button" className="hist-link" onClick={() => setLimit((l) => l + PAGE)}>
                    Mostrar mais ({filtered.length - limit})
                  </button>
                </li>
              )}
            </ul>
          )}
        </aside>

        <section className="hist-detail">
          <button type="button" className="icon-ghost-btn hist-close" onClick={onClose} title="Fechar (Esc)">
            <X size={18} />
          </button>
          {comparing && compareIds.length >= 2 ? (
            <RunCompare ids={compareIds} onBack={() => setComparing(false)} onRemove={onToggleCompare} />
          ) : selected ? (
            <RunDetail
              key={selected.id}
              rec={selected}
              live={selected.id === currentRunId}
              onRerun={onRerun}
              onMakeVideo={onMakeVideo}
              onMetaChange={onMetaChange}
              onDeleted={onDeleted}
            />
          ) : (
            <div className="hist-empty hist-empty-detail">
              <History size={34} />
              <p>{selectedId ? 'Carregando run…' : 'Escolha uma run na lista para ver o gráfico, os eventos e o pacote do vídeo.'}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default HistoryPanel;
