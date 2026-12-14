/**
 * Roteiro narrado de uma run, escrito por um modelo de IA a partir de um resumo compacto
 * (o "digest") da run. Este módulo é puro e compartilhado: o servidor monta o prompt e lê a
 * resposta; a interface converte o roteiro em texto e em legendas .srt.
 *
 * Não importa nada de runtime do motor: o servidor de desenvolvimento reinicia quando um
 * arquivo importado por ele muda, então o digest é montado em runHistory.ts.
 */
import type { ScenarioId } from './types';

export type NarrationStyle = 'documentario' | 'empolgado' | 'curto';

export const NARRATION_STYLES: Record<NarrationStyle, { label: string; hint: string; minSec: number; maxSec: number }> = {
  documentario: { label: 'Documentário', hint: 'tom calmo e analítico, 3 a 6 min', minSec: 180, maxSec: 360 },
  empolgado: { label: 'Empolgado', hint: 'narração de torcida, 3 a 6 min', minSec: 180, maxSec: 360 },
  curto: { label: 'Curto (Shorts)', hint: '45 a 90 s, direto ao ponto', minSec: 45, maxSec: 90 },
};

export interface NarrationSegment {
  /** Segundo do vídeo em que a fala começa. */
  t: number;
  text: string;
}

export interface NarrationScript {
  title: string;
  hook: string;
  segments: NarrationSegment[];
  description: string;
  tags: string[];
}

/** Resumo compacto de uma run, o que vai para o modelo (nunca a série inteira). */
export interface RunDigest {
  title: string;
  scenario: ScenarioId;
  scenarioLabel: string;
  scenarioSummary: string;
  timeLabel: string;
  groupLabelPlural: string;
  firstGeneration: number;
  lastGeneration: number;
  finished: boolean;
  aiEnabled: boolean;
  aiModels: string[];
  groups: Array<{
    name: string;
    behavior: string;
    model?: string;
    desc?: string;
    stance?: string;
    platform?: string;
    initialCount: number;
    finalCount: number;
    finalValue: number;
  }>;
  rules: string[];
  metric: { label: string; unit: string };
  /** Até 30 pontos da métrica principal, por nome do grupo. */
  series: Array<{ g: number; values: Record<string, number> }>;
  secondary?: { label: string; points: Array<{ g: number; v: number }> };
  milestones: Array<{ g: number; kind: string; text: string }>;
  quotes: Array<{ g: number; group: string; model: string; choice: string; text: string }>;
  final: { alive: number; gini: number; avgConviction?: number; approval?: number; leader?: string; dominant?: string };
  summary: string;
}

export interface NarrationRequest {
  run: RunDigest;
  model?: string;
  style?: NarrationStyle;
  secondsPerGeneration?: number;
  router?: string;
}

export interface NarrationResult {
  ok: boolean;
  model: string;
  ms: number;
  script?: NarrationScript;
  /** Segundos por geração usados no tempo do roteiro (pode diferir do pedido para caber no estilo). */
  secondsPerGeneration?: number;
  error?: string;
}

export function isNarrationStyle(v: unknown): v is NarrationStyle {
  return v === 'documentario' || v === 'empolgado' || v === 'curto';
}

// ---------------------------------------------------------------------------
// Tempo do vídeo
// ---------------------------------------------------------------------------

/**
 * Segundos por geração para o roteiro: o pedido, se a run nesse ritmo cabe no estilo;
 * senão o ritmo que estica ou comprime a run para a faixa do estilo.
 */
export function narrationTiming(digest: RunDigest, style: NarrationStyle, requestedSpg: number): { spg: number; duration: number } {
  const span = Math.max(1, digest.lastGeneration - digest.firstGeneration);
  const { minSec, maxSec } = NARRATION_STYLES[style];
  let spg = Number.isFinite(requestedSpg) && requestedSpg > 0 ? requestedSpg : 1.85;
  if (span * spg < minSec) spg = minSec / span;
  else if (span * spg > maxSec) spg = maxSec / span;
  spg = Math.round(spg * 1000) / 1000;
  return { spg, duration: Math.round(span * spg) };
}

export function formatMmSs(totalSeconds: number): string {
  const t = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const STYLE_GUIDE: Record<NarrationStyle, string> = {
  documentario:
    'Tom de documentário de divulgação científica: calmo, claro, curioso. Explique o que cada estratégia faz e por que o resultado importa. Frases completas, sem gírias.',
  empolgado:
    'Tom de narrador esportivo empolgado: ritmo rápido, suspense antes das viradas, comemora os momentos decisivos. Pode usar exclamações, mas sem exagerar nos fatos.',
  curto:
    'Formato YouTube Shorts: gancho forte no primeiro segundo, frases curtas, só os 2 ou 3 momentos mais fortes e o resultado. Termine com uma pergunta ao público.',
};

function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function buildNarrationPrompt(
  digest: RunDigest,
  style: NarrationStyle,
  requestedSpg: number,
): { system: string; user: string; spg: number; duration: number } {
  const { spg, duration } = narrationTiming(digest, style, requestedSpg);
  const g0 = digest.firstGeneration;
  const at = (g: number) => Math.max(0, Math.round((g - g0) * spg));
  const tl = digest.timeLabel.toLowerCase();
  const info = NARRATION_STYLES[style];
  const target = style === 'curto' ? `${info.minSec} a ${info.maxSec} segundos` : `${info.minSec / 60} a ${info.maxSec / 60} minutos`;
  const segCount = style === 'curto' ? '6 a 12' : '14 a 30';

  const system = [
    'Você é roteirista e narrador de um canal brasileiro no YouTube que mostra simulações de populações (teoria dos jogos, economia, política, debates, agentes de IA).',
    'Escreva sempre em português do Brasil.',
    'Regra principal: seja fiel aos dados. Use só os fatos, números, nomes e falas que aparecem nos dados da run. Nunca invente eventos, viradas, mortes, números ou falas. Se algo não está nos dados, não afirme.',
    'Você pode interpretar e explicar (por que uma estratégia funcionou), desde que a explicação não contradiga os dados.',
    'Não use ferramentas, não faça perguntas e não escreva nada fora do JSON pedido.',
  ].join('\n');

  const lines: string[] = [];
  lines.push(`# Run: ${digest.title}`);
  lines.push(`Cenário: ${digest.scenarioLabel}. ${digest.scenarioSummary}`);
  lines.push(`Duração da run: ${tl} ${digest.firstGeneration} a ${digest.lastGeneration}${digest.finished ? ' (run terminou)' : ' (run parada antes de terminar)'}.`);
  if (digest.rules.length) lines.push(`Regras: ${digest.rules.join('; ')}.`);
  lines.push(
    digest.aiEnabled && digest.aiModels.length
      ? `Agentes de IA de verdade decidiram nesta run, com os modelos: ${digest.aiModels.join(', ')}.`
      : 'Nesta run as decisões seguiram regras locais (sem modelo de IA chamado).',
  );
  lines.push('');
  lines.push(`## ${digest.groupLabelPlural} (início → fim; ${digest.metric.label} final)`);
  for (const g of digest.groups) {
    const bits = [`${g.name}: ${g.behavior}`];
    if (g.model) bits.push(`modelo ${g.model}`);
    bits.push(`${g.initialCount} → ${g.finalCount} membros`);
    if (digest.metric.unit !== 'membros' && digest.metric.unit !== 'vivos') bits.push(`${digest.metric.label.toLowerCase()} final ${fmtNum(g.finalValue)}`);
    let line = `- ${bits.join(', ')}`;
    if (g.desc) line += `. ${g.desc}`;
    if (g.stance) line += ` Posição: ${g.stance}`;
    if (g.platform) line += ` Plataforma: ${g.platform}`;
    lines.push(line);
  }
  lines.push('');
  lines.push(`## ${digest.metric.label} ao longo do vídeo (amostras; t = segundo do vídeo)`);
  for (const p of digest.series) {
    const vals = Object.entries(p.values)
      .map(([k, v]) => `${k} ${fmtNum(v)}`)
      .join(', ');
    lines.push(`- t=${at(p.g)}s (${tl} ${p.g}): ${vals}`);
  }
  if (digest.secondary && digest.secondary.points.length) {
    lines.push(`${digest.secondary.label}: ${digest.secondary.points.map((p) => `t=${at(p.g)}s ${p.v.toFixed(2)}`).join(', ')}`);
  }
  lines.push('');
  lines.push('## Marcos (os únicos eventos que aconteceram de fato)');
  if (digest.milestones.length === 0) lines.push('- nenhum evento marcante; a história está na evolução dos números.');
  for (const m of digest.milestones) lines.push(`- t=${at(m.g)}s (${tl} ${m.g}) [${m.kind}] ${m.text}`);
  if (digest.quotes.length) {
    lines.push('');
    lines.push('## Falas reais dos agentes de IA (pode citar literalmente, dizendo quem falou)');
    for (const q of digest.quotes) lines.push(`- t=${at(q.g)}s ${q.group} (${q.model}, ${q.choice}): "${q.text}"`);
  }
  lines.push('');
  lines.push('## Resultado final');
  lines.push(digest.summary);
  const fin = digest.final;
  const finBits = [`vivos ${fin.alive}`, `Gini ${fin.gini.toFixed(2)}`];
  if (fin.avgConviction !== undefined) finBits.push(`convicção média ${fin.avgConviction.toFixed(2)}`);
  if (fin.approval !== undefined) finBits.push(`aprovação do governo ${Math.round(fin.approval * 100)}%`);
  if (fin.leader) finBits.push(`líder: ${fin.leader}`);
  if (fin.dominant) finBits.push(`dominante: ${fin.dominant}`);
  lines.push(finBits.join('; ') + '.');
  lines.push('');
  lines.push('# Tarefa');
  lines.push(`Escreva o roteiro de narração (voz em off) do vídeo desta run. Estilo: ${info.label}. ${STYLE_GUIDE[style]}`);
  lines.push(
    `O vídeo mostra a run do começo ao fim: cada ${tl} dura ${spg} s, então o vídeo tem cerca de ${duration} s. A narração deve durar ${target} no total.`,
  );
  lines.push(
    `Divida em ${segCount} segmentos. "t" é o segundo do vídeo em que o segmento começa: comece em 0 com o gancho, siga em ordem crescente e, quando falar de um marco, use um t próximo do t dele (pode antecipar 1 a 3 s). O último segmento fala do resultado, perto do fim do vídeo.`,
  );
  lines.push('Ritmo de fala: cerca de 2,5 palavras por segundo. O texto de cada segmento precisa caber no intervalo até o próximo t.');
  lines.push('Use os nomes dos grupos como estão. Números citados devem bater com os dados.');
  lines.push(
    'Campos: "title" = título do vídeo para o YouTube (até 90 caracteres, sem clickbait mentiroso); "hook" = a frase de abertura; "segments" = a narração; "description" = descrição para o YouTube em 2 a 4 parágrafos curtos, sem capítulos; "tags" = 8 a 15 tags em português.',
  );
  lines.push('Responda APENAS com um objeto JSON neste formato:');
  lines.push('{"title":"...","hook":"...","segments":[{"t":0,"text":"..."},{"t":7,"text":"..."}],"description":"...","tags":["...","..."]}');

  return { system, user: lines.join('\n'), spg, duration };
}

// ---------------------------------------------------------------------------
// Leitura da resposta
// ---------------------------------------------------------------------------

function toSeconds(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, v);
  if (typeof v === 'string') {
    const s = v.trim().replace(/s$/i, '');
    const mmss = /^(\d+):(\d{1,2})(?:[.,](\d+))?$/.exec(s);
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
    const n = Number(s.replace(',', '.'));
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return null;
}

function cleanText(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeScript(obj: Record<string, unknown>): NarrationScript {
  const rawSegs = Array.isArray(obj.segments) ? obj.segments : Array.isArray(obj.roteiro) ? obj.roteiro : [];
  const segments: NarrationSegment[] = [];
  for (const s of rawSegs) {
    if (!s || typeof s !== 'object') continue;
    const r = s as Record<string, unknown>;
    const t = toSeconds(r.t ?? r.time ?? r.start);
    const text = cleanText(r.text ?? r.texto ?? r.fala, 1200);
    if (t === null || !text) continue;
    segments.push({ t: Math.round(t * 10) / 10, text });
  }
  segments.sort((a, b) => a.t - b.t);
  const tagsRaw = obj.tags;
  const tags = (Array.isArray(tagsRaw) ? tagsRaw.map((t) => String(t)) : typeof tagsRaw === 'string' ? tagsRaw.split(',') : [])
    .map((t) => t.replace(/^#/, '').trim())
    .filter((t, i, arr) => t && arr.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
    .slice(0, 20);
  const hook = cleanText(obj.hook, 400) || segments[0]?.text || '';
  return {
    title: cleanText(obj.title, 100),
    hook,
    segments,
    description: String(obj.description ?? '').trim().slice(0, 4800),
    tags,
  };
}

/** Recupera o que der de uma resposta cortada (limite de tokens) ou com JSON quebrado. */
function salvage(text: string): Record<string, unknown> {
  const str = (key: string) => {
    const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(text);
    if (!m) return undefined;
    try {
      return JSON.parse(`"${m[1]}"`) as string;
    } catch {
      return m[1];
    }
  };
  const segments: Array<Record<string, unknown>> = [];
  for (const m of text.matchAll(/\{\s*"t"\s*:\s*("?[\d.:]+"?)\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)) {
    try {
      segments.push({ t: JSON.parse(m[1]) as unknown, text: JSON.parse(`"${m[2]}"`) as string });
    } catch {
      // segmento malformado: ignora
    }
  }
  const tagsMatch = /"tags"\s*:\s*\[([^\]]*)\]/.exec(text);
  const tags = tagsMatch ? [...tagsMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]) : [];
  return { title: str('title'), hook: str('hook'), description: str('description'), segments, tags };
}

/**
 * Lê o roteiro da resposta do modelo: tira cercas de código, acha o objeto JSON e, se ele vier
 * cortado, recupera os segmentos completos. Lança erro se não houver roteiro aproveitável.
 */
export function parseNarrationScript(raw: string): NarrationScript {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  let obj: Record<string, unknown> | null = null;
  if (start >= 0 && end > start) {
    const body = cleaned.slice(start, end + 1);
    for (const candidate of [body, body.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const parsed = JSON.parse(candidate) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          obj = parsed as Record<string, unknown>;
          break;
        }
      } catch {
        // tenta a próxima forma
      }
    }
  }
  let script = obj ? normalizeScript(obj) : null;
  if (!script || script.segments.length === 0) {
    const rescued = normalizeScript(salvage(start >= 0 ? cleaned.slice(start) : cleaned));
    if (rescued.segments.length >= 2) script = rescued;
  }
  if (!script || script.segments.length === 0) {
    const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error(`o modelo não devolveu um roteiro em JSON legível${snippet ? ` (início da resposta: "${snippet}")` : ' (resposta vazia)'}`);
  }
  if (!script.title) script.title = script.hook.slice(0, 90);
  return script;
}

// ---------------------------------------------------------------------------
// Texto e legendas
// ---------------------------------------------------------------------------

export function scriptToText(script: NarrationScript): string {
  const parts = [
    `TÍTULO\n${script.title}`,
    `GANCHO\n${script.hook}`,
    `ROTEIRO\n${script.segments.map((s) => `[${formatMmSs(s.t)}] ${s.text}`).join('\n')}`,
    `DESCRIÇÃO\n${script.description}`,
    `TAGS\n${script.tags.join(', ')}`,
  ];
  return parts.join('\n\n') + '\n';
}

/** Duração estimada da fala (2,5 palavras por segundo, mínimo 1,5 s). */
function speechSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, words / 2.5 + 0.4);
}

function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

/** Quebra um texto em pedaços de até `max` caracteres, preferindo o fim de frases. */
function chunkText(text: string, max: number): string[] {
  const out: string[] = [];
  const sentences = text.match(/[^.!?…]+[.!?…]+["”»)]*\s*|[^.!?…]+$/g) ?? [text];
  let cur = '';
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (const sentence of sentences.map((s) => s.trim()).filter(Boolean)) {
    if ((cur ? `${cur} ${sentence}` : sentence).length <= max) {
      cur = cur ? `${cur} ${sentence}` : sentence;
      continue;
    }
    flush();
    if (sentence.length <= max) {
      cur = sentence;
      continue;
    }
    for (const word of sentence.split(/\s+/)) {
      if ((cur ? `${cur} ${word}` : word).length > max) flush();
      cur = cur ? `${cur} ${word}` : word;
    }
  }
  flush();
  return out;
}

/** Até duas linhas de ~42 caracteres por legenda. */
function wrapCue(text: string, width = 42): string {
  if (text.length <= width) return text;
  const words = text.split(' ');
  let best = text;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = `${a}\n${b}`;
    }
  }
  return best;
}

/**
 * Legendas .srt a partir dos segmentos: cada segmento ocupa do seu t até o próximo (ou o tempo
 * estimado da fala, o que vier antes) e é dividido em legendas de até duas linhas.
 */
export function scriptToSrt(script: Pick<NarrationScript, 'segments'>): string {
  const segs = script.segments.filter((s) => s.text.trim()).slice().sort((a, b) => a.t - b.t);
  const cues: Array<{ a: number; b: number; text: string }> = [];
  segs.forEach((seg, i) => {
    const next = segs[i + 1]?.t;
    const est = speechSeconds(seg.text);
    const end = next !== undefined && next > seg.t ? Math.min(next - 0.05, seg.t + est) : seg.t + est;
    const pieces = chunkText(seg.text, 84);
    const total = pieces.reduce((acc, p) => acc + p.length, 0) || 1;
    let cursor = seg.t;
    for (const piece of pieces) {
      const len = ((end - seg.t) * piece.length) / total;
      cues.push({ a: cursor, b: cursor + Math.max(0.5, len), text: wrapCue(piece) });
      cursor += len;
    }
  });
  return (
    cues
      .map((c, i) => {
        const end = Math.max(c.a + 0.3, Math.min(c.b, cues[i + 1]?.a ?? c.b));
        return `${i + 1}\n${srtTime(c.a)} --> ${srtTime(end)}\n${c.text}\n`;
      })
      .join('\n')
  );
}

/** Divide o texto de um segmento em legendas de até ~maxChars, quebrando em frases (ou vírgulas). */
export function splitCaptions(text: string, maxChars = 90): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      out.push(sentence);
      continue;
    }
    let cur = '';
    for (const word of sentence.split(' ')) {
      if (cur && (cur + ' ' + word).length > maxChars) {
        out.push(cur);
        cur = word;
      } else cur = cur ? `${cur} ${word}` : word;
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** Legenda da narração no instante `t` (segundos do vídeo): o trecho do segmento proporcional ao tempo dele. */
export function narrationAt(segments: Array<{ t: number; text: string }>, t: number): string | undefined {
  if (segments.length === 0 || t < segments[0].t) return undefined;
  let k = 0;
  while (k + 1 < segments.length && segments[k + 1].t <= t) k++;
  const seg = segments[k];
  const words = seg.text.split(/\s+/).length;
  const end = k + 1 < segments.length ? segments[k + 1].t : seg.t + Math.max(3, words / 2.5);
  if (t > end + 2) return undefined; // depois do último segmento a legenda some
  const parts = splitCaptions(seg.text);
  if (parts.length === 0) return undefined;
  const frac = Math.min(0.999, Math.max(0, (t - seg.t) / Math.max(0.5, end - seg.t)));
  // Peso por tamanho: trechos longos ficam mais tempo na tela
  const total = parts.reduce((a, p) => a + p.length, 0);
  let acc = 0;
  for (const p of parts) {
    acc += p.length / total;
    if (frac < acc) return p;
  }
  return parts[parts.length - 1];
}
