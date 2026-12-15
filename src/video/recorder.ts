/**
 * Gravador de vídeo do Colônia Zero.
 *
 * Compõe, a cada quadro, a cena 3D (canvas WebGL com preserveDrawingBuffer) num canvas 2D
 * fora da tela, desenha por cima o HUD de vídeo (título, legenda, gráfico, eventos, fala de IA)
 * e grava esse canvas com captureStream + MediaRecorder. O painel DOM nunca entra no vídeo.
 */
import type { VideoOverlayState } from '../engine/appTypes';
import type { WorldEvent, WorldEventKind } from '../engine/types';

export type VideoFormat = 'landscape' | 'shorts'; // 1920x1080 ou 1080x1920

export interface VideoOptions {
  format: VideoFormat;
  fps: 30 | 60;
  bitrateMbps: number;
  overlay: boolean;
  introSeconds: number;
  outroSeconds: number;
  title: string;
  subtitle: string;
  watermark: string;
}

export interface VideoResult {
  blob: Blob;
  mime: string;
  durationMs: number;
}

export const VIDEO_SIZE: Record<VideoFormat, { width: number; height: number }> = {
  landscape: { width: 1920, height: 1080 },
  shorts: { width: 1080, height: 1920 },
};

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const ACCENT = '#0f766e';
const ACCENT_LIGHT = '#2dd4bf';
const BANNER_MS = 3200;
const BANNER_SLIDE_MS = 420;

/** Zonas que a interface do YouTube Shorts cobre (em pixels de um quadro 1080×1920). */
export const SHORTS_SAFE_TOP = 220;
export const SHORTS_SAFE_BOTTOM = 420;

export const EVENT_STYLE: Record<WorldEventKind, { color: string; label: string }> = {
  election: { color: '#2563eb', label: 'ELEIÇÃO' },
  policy: { color: '#2563eb', label: 'POLÍTICA' },
  coup: { color: '#dc2626', label: 'GOLPE' },
  domination: { color: '#d97706', label: 'DOMÍNIO' },
  consensus: { color: '#16a34a', label: 'CONSENSO' },
  contact: { color: '#0d9488', label: 'CONTATO' },
  war: { color: '#dc2626', label: 'GUERRA' },
  peace: { color: '#16a34a', label: 'PAZ' },
  alliance: { color: '#2563eb', label: 'ALIANÇA' },
  revolt: { color: '#e11d48', label: 'REVOLTA' },
  famine: { color: '#78350f', label: 'FOME' },
  crisis: { color: '#a16207', label: 'CRISE' },
};

// -----------------------------------------------------------------------------
// Funções puras (testáveis)
// -----------------------------------------------------------------------------

/** Primeiro formato que o navegador grava: mp4/avc1, depois webm/vp9, depois webm. */
export function pickVideoMime(isSupported?: (type: string) => boolean): string {
  const check =
    isSupported ??
    ((type: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type));
  const candidates = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'];
  return candidates.find((type) => check(type)) ?? '';
}

/** Retângulo de origem para desenhar `sw×sh` cobrindo `dw×dh` (corta o excesso, centralizado). */
export function coverRect(sw: number, sh: number, dw: number, dh: number): { sx: number; sy: number; sw: number; sh: number } {
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return { sx: 0, sy: 0, sw: Math.max(0, sw), sh: Math.max(0, sh) };
  const targetRatio = dw / dh;
  const sourceRatio = sw / sh;
  if (sourceRatio > targetRatio) {
    const cropW = sh * targetRatio;
    return { sx: (sw - cropW) / 2, sy: 0, sw: cropW, sh };
  }
  const cropH = sw / targetRatio;
  return { sx: 0, sy: (sh - cropH) / 2, sw, sh: cropH };
}

/** Quebra o texto em até `maxLines` linhas que cabem em `maxWidth`; a última ganha reticências se sobrar. */
export function wrapText(measure: (s: string) => number, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  let i = 0;
  for (; i < words.length; i += 1) {
    const word = words[i];
    const attempt = current ? `${current} ${word}` : word;
    if (measure(attempt) <= maxWidth || !current) {
      current = attempt;
      continue;
    }
    lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
    current = '';
    i = words.length;
  }
  const overflow = i < words.length;
  if (lines.length > 0) {
    let last = lines[lines.length - 1];
    if (overflow || measure(last) > maxWidth) {
      while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1).trimEnd();
      lines[lines.length - 1] = `${last}…`;
    }
  }
  return lines;
}

export function eventKey(event: WorldEvent): string {
  return `${event.kind}|${event.generation}|${event.text}`;
}

/** "1:05" / "12:30" */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) ** 3;
}

function easeInOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
}

function withAlpha(color: string, alpha: number): string {
  const hex = color.trim();
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return color;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// -----------------------------------------------------------------------------
// Compositor: guarda o estado animado (legenda interpolada, fila de eventos, legenda de IA)
// -----------------------------------------------------------------------------

interface Timeline {
  /** Opacidade do cartão de abertura (0 = cena livre). */
  introAlpha: number;
  /** Progresso 0..1 da abertura (para a animação do texto). */
  introProgress: number;
  /** Opacidade do HUD sobre a cena. */
  overlayAlpha: number;
  /** Cartão final, se estiver no encerramento. */
  outro?: { alpha: number; text: string };
}

interface Banner {
  event: WorldEvent;
  start: number;
}

class Compositor {
  private shown = new Map<string, number>();
  private seen = new Set<string>();
  private seenOrder: string[] = [];
  private queue: Banner[] = [];
  private initialized = false;
  private lastNow = 0;
  private thoughtKey = '';
  private thoughtSince = 0;

  reset(): void {
    this.shown.clear();
    this.seen.clear();
    this.seenOrder = [];
    this.queue = [];
    this.initialized = false;
    this.lastNow = 0;
    this.thoughtKey = '';
    this.thoughtSince = 0;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    opts: VideoOptions,
    overlay: VideoOverlayState | null,
    scene: HTMLCanvasElement | null,
    now: number,
    tl: Timeline,
  ): void {
    const dt = this.lastNow ? Math.min(0.25, (now - this.lastNow) / 1000) : 0;
    this.lastNow = now;
    if (overlay) this.update(overlay, now, dt);

    const shorts = opts.format === 'shorts';
    const s = shorts ? (w / 1080) * 1.22 : h / 1080;

    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, h);
    this.drawScene(ctx, scene, w, h);

    if (overlay && tl.overlayAlpha > 0.001 && opts.overlay) {
      ctx.save();
      ctx.globalAlpha = tl.overlayAlpha;
      this.drawHud(ctx, w, h, s, shorts, opts, overlay, now);
      ctx.restore();
    }
    if (opts.watermark.trim()) this.drawWatermark(ctx, w, h, s, shorts, opts.watermark.trim());
    if (tl.introAlpha > 0.001) this.drawIntro(ctx, w, h, s, opts, tl.introAlpha, tl.introProgress);
    if (tl.outro && tl.outro.alpha > 0.001) this.drawOutro(ctx, w, h, s, opts, tl.outro.alpha, tl.outro.text, overlay);
    ctx.restore();
  }

  // ---- estado ---------------------------------------------------------------

  private update(overlay: VideoOverlayState, now: number, dt: number): void {
    const k = dt > 0 ? 1 - Math.exp(-dt * 5) : 1;
    for (const g of overlay.groups) {
      const target = Number.isFinite(g.value) ? g.value : 0;
      const prev = this.shown.get(g.id);
      this.shown.set(g.id, prev === undefined ? target : prev + (target - prev) * k);
    }

    const recent = overlay.events.slice(-6);
    for (const ev of recent) {
      const key = eventKey(ev);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.seenOrder.push(key);
      if (this.initialized) this.queue.push({ event: ev, start: 0 });
    }
    while (this.seenOrder.length > 200) {
      const old = this.seenOrder.shift();
      if (old) this.seen.delete(old);
    }
    this.initialized = true;
    // Não acumula atraso: mantém o banner ativo e no máximo dois na espera
    if (this.queue.length > 3) this.queue.splice(1, this.queue.length - 3);
    if (this.queue.length > 0 && this.queue[0].start === 0) this.queue[0].start = now;
    while (this.queue.length > 0 && now - this.queue[0].start > BANNER_MS) {
      this.queue.shift();
      if (this.queue.length > 0) this.queue[0].start = now;
    }

    const tKey = overlay.thought ? `${overlay.thought.speaker}|${overlay.thought.text}` : '';
    if (tKey !== this.thoughtKey) {
      this.thoughtKey = tKey;
      this.thoughtSince = now;
    }
  }

  // ---- camadas --------------------------------------------------------------

  private drawScene(ctx: CanvasRenderingContext2D, scene: HTMLCanvasElement | null, w: number, h: number): void {
    if (!scene || scene.width === 0 || scene.height === 0) return;
    const r = coverRect(scene.width, scene.height, w, h);
    try {
      ctx.drawImage(scene, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
    } catch {
      // canvas perdido (contexto WebGL reiniciado): fica o fundo
    }
  }

  private drawHud(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    s: number,
    shorts: boolean,
    opts: VideoOptions,
    overlay: VideoOverlayState,
    now: number,
  ): void {
    const m = (shorts ? 40 : 44) * s;
    const title = opts.title.trim() || overlay.title;
    const subtitle = opts.subtitle.trim() || overlay.subtitle;
    const safeTop = shorts ? SHORTS_SAFE_TOP * (h / 1920) : 0;

    // Faixa superior
    const topH = shorts ? safeTop + 330 * s : 175 * s;
    const grad = ctx.createLinearGradient(0, 0, 0, topH);
    grad.addColorStop(0, 'rgba(2, 6, 23, 0.78)');
    grad.addColorStop(0.65, 'rgba(2, 6, 23, 0.38)');
    grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, topH);

    const genText = `${(overlay.genLabel || 'Geração').toUpperCase()} ${overlay.generation}`;
    ctx.font = `800 ${28 * s}px ${FONT}`;
    const chipPadX = 18 * s;
    const chipH = 50 * s;
    const chipW = ctx.measureText(genText).width + chipPadX * 2;
    let cursorY: number;

    if (!shorts) {
      const chipX = w - m - chipW;
      const chipY = m;
      this.chip(ctx, chipX, chipY, chipW, chipH, ACCENT, genText, 28 * s, '#ffffff');
      ctx.font = `800 ${46 * s}px ${FONT}`;
      const titleLines = wrapText((t) => ctx.measureText(t).width, title, chipX - m - 30 * s, 1);
      this.shadowText(ctx, titleLines[0] ?? '', m, m + 42 * s, '#ffffff', 10 * s);
      if (subtitle) {
        ctx.font = `600 ${25 * s}px ${FONT}`;
        const sub = wrapText((t) => ctx.measureText(t).width, subtitle, chipX - m - 30 * s, 1);
        this.shadowText(ctx, sub[0] ?? '', m, m + 82 * s, 'rgba(226, 232, 240, 0.95)', 8 * s);
      }
      cursorY = m + 110 * s;
    } else {
      // Abaixo da faixa que o YouTube cobre no topo (a marca d'água fica na linha de cima)
      const top = safeTop + 28 * s;
      ctx.font = `800 ${50 * s}px ${FONT}`;
      const titleLines = wrapText((t) => ctx.measureText(t).width, title, w - m * 2, 2);
      let y = top + 50 * s;
      for (const line of titleLines) {
        this.shadowText(ctx, line, m, y, '#ffffff', 12 * s);
        y += 58 * s;
      }
      if (subtitle) {
        ctx.font = `600 ${27 * s}px ${FONT}`;
        const sub = wrapText((t) => ctx.measureText(t).width, subtitle, w - m * 2, 1);
        this.shadowText(ctx, sub[0] ?? '', m, y - 14 * s, 'rgba(226, 232, 240, 0.95)', 8 * s);
        y += 24 * s;
      }
      this.chip(ctx, m, y - 8 * s, chipW, chipH, ACCENT, genText, 28 * s, '#ffffff');
      cursorY = y - 8 * s + chipH + 18 * s;
    }

    // Legenda dos grupos
    const groups = overlay.groups.slice(0, shorts ? 8 : 9);
    let legendBottom = cursorY;
    if (groups.length > 0) {
      // Shorts: uma coluna larga até 4 grupos; com mais, duas colunas que cabem nos 1080 px
      const cols = shorts && groups.length > 4 ? 2 : 1;
      const rows = Math.ceil(groups.length / cols);
      const k = shorts ? 1.12 : 1; // fontes maiores no celular
      const rowH = 52 * s * k;
      const padX = 18 * s;
      const padY = 14 * s;
      const legendW = shorts ? w - m * 2 : 420 * s;
      const legendX = shorts ? m : w - m - legendW;
      const legendY = shorts ? cursorY : m + 66 * s;
      const legendH = rows * rowH + padY * 2;
      this.glass(ctx, legendX, legendY, legendW, legendH, 18 * s);
      let maxShown = 0;
      for (const g of groups) maxShown = Math.max(maxShown, Math.abs(this.shown.get(g.id) ?? g.value));
      const colW = (legendW - padX * 2) / cols;
      groups.forEach((g, i) => {
        const col = cols === 2 ? i % 2 : 0;
        const row = cols === 2 ? Math.floor(i / 2) : i;
        const x = legendX + padX + col * colW;
        const y = legendY + padY + row * rowH;
        const innerW = colW - (cols === 2 ? 16 * s : 0);
        const shown = this.shown.get(g.id) ?? g.value;
        ctx.fillStyle = g.color;
        ctx.beginPath();
        ctx.arc(x + 10 * s * k, y + 20 * s * k, 9 * s * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2 * s;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.stroke();
        ctx.font = `800 ${23 * s * k}px ${FONT}`;
        const valueW = ctx.measureText(g.valueLabel).width;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'right';
        ctx.fillText(g.valueLabel, x + innerW, y + 28 * s * k);
        ctx.textAlign = 'left';
        ctx.font = `700 ${22 * s * k}px ${FONT}`;
        const name = wrapText((t) => ctx.measureText(t).width, g.name, innerW - valueW - 40 * s * k, 1)[0] ?? '';
        ctx.fillStyle = 'rgba(241, 245, 249, 0.96)';
        ctx.fillText(name, x + 28 * s * k, y + 28 * s * k);
        const barY = y + 38 * s * k;
        const barH = 6 * s;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        this.roundRect(ctx, x, barY, innerW, barH, barH / 2);
        ctx.fill();
        const frac = maxShown > 0 ? clamp01(Math.abs(shown) / maxShown) : 0;
        if (frac > 0) {
          ctx.fillStyle = g.color;
          this.roundRect(ctx, x, barY, Math.max(barH, innerW * frac), barH, barH / 2);
          ctx.fill();
        }
      });
      legendBottom = legendY + legendH;
    }

    // Linha de governo, banner de evento, gráfico e fala de IA
    const safeBottom = shorts ? SHORTS_SAFE_BOTTOM * (h / 1920) + 12 * s : m;
    const narrationTop = this.drawNarration(ctx, w, h, s, shorts, m, safeBottom, overlay);
    const thoughtTop =
      this.drawThought(ctx, w, h, s, shorts, m, narrationTop !== null ? h - narrationTop + 14 * s : safeBottom, overlay, now) ??
      narrationTop;

    let chartBottom: number;
    let chartX: number;
    let chartW: number;
    let chartH: number;
    if (shorts) {
      chartW = w - m * 2;
      chartH = 190 * s;
      chartX = m;
      chartBottom = Math.min(thoughtTop ?? h - safeBottom, h - safeBottom) - 18 * s;
    } else {
      chartW = 430 * s;
      chartH = 210 * s;
      chartX = m;
      chartBottom = h - m;
    }
    const chartTop = chartBottom - chartH;
    const drewChart = this.drawChart(ctx, chartX, chartTop, chartW, chartH, s, overlay);

    if (overlay.governmentLine) {
      ctx.font = `700 ${22 * s}px ${FONT}`;
      const maxW = shorts ? w - m * 2 : 620 * s;
      const text = wrapText((t) => ctx.measureText(t).width, overlay.governmentLine, maxW - 60 * s, 1)[0] ?? '';
      const pillW = ctx.measureText(text).width + 60 * s;
      const pillH = 46 * s;
      const pillY = shorts ? legendBottom + 14 * s : (drewChart ? chartTop : chartBottom) - pillH - 12 * s;
      this.glass(ctx, m, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = '#60a5fa';
      ctx.font = `800 ${22 * s}px ${FONT}`;
      ctx.fillText('⚑', m + 18 * s, pillY + 31 * s);
      ctx.font = `700 ${22 * s}px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, m + 44 * s, pillY + 31 * s);
      if (shorts) legendBottom = pillY + pillH;
    }

    this.drawBanner(ctx, w, s, shorts, m, shorts ? legendBottom + 24 * s : m + 120 * s, now, h - safeBottom);
  }

  private drawBanner(
    ctx: CanvasRenderingContext2D,
    w: number,
    s: number,
    shorts: boolean,
    m: number,
    y: number,
    now: number,
    maxBottom: number,
  ): void {
    const banner = this.queue[0];
    if (!banner || banner.start === 0) return;
    const age = now - banner.start;
    const style = EVENT_STYLE[banner.event.kind] ?? EVENT_STYLE.policy;
    const enter = easeOutCubic(age / BANNER_SLIDE_MS);
    const leave = easeInOut((age - (BANNER_MS - BANNER_SLIDE_MS)) / BANNER_SLIDE_MS);
    const slide = enter * (1 - leave);
    if (slide <= 0.001) return;

    const maxW = shorts ? w - m * 2 : Math.min(980 * s, w - 2 * (460 * s + m));
    // Shorts: letra grande, até 3 linhas na largura toda (1080 px menos as margens)
    const fontPx = (shorts ? 37 : 30) * s;
    ctx.font = `800 ${fontPx}px ${FONT}`;
    const labelPx = (shorts ? 23 : 20) * s;
    const labelH = (shorts ? 40 : 34) * s;
    const labelFont = `900 ${labelPx}px ${FONT}`;
    const lines = wrapText((t) => ctx.measureText(t).width, banner.event.text, maxW - 48 * s, shorts ? 3 : 2);
    let textW = 0;
    for (const line of lines) textW = Math.max(textW, ctx.measureText(line).width);
    ctx.font = labelFont;
    const labelW = ctx.measureText(style.label).width + 28 * s;
    const bw = Math.min(maxW, Math.max(textW, labelW) + 48 * s);
    const bh = 24 * s + labelH + lines.length * fontPx * 1.2 + 8 * s;
    const bx = (w - bw) / 2;
    const restY = Math.max(0, Math.min(y, maxBottom - bh));
    const by = restY - (1 - slide) * (bh + 40 * s);

    ctx.save();
    ctx.globalAlpha *= clamp01(slide * 1.3);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 24 * s;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
    this.roundRect(ctx, bx, by, bw, bh, 18 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = style.color;
    this.roundRect(ctx, bx, by, 10 * s, bh, 5 * s);
    ctx.fill();
    ctx.lineWidth = 2 * s;
    ctx.strokeStyle = withAlpha(style.color, 0.9);
    this.roundRect(ctx, bx, by, bw, bh, 18 * s);
    ctx.stroke();
    this.chip(ctx, bx + 24 * s, by + 16 * s, labelW, labelH, style.color, style.label, labelPx, '#ffffff', '900');
    ctx.font = `800 ${fontPx}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    let ty = by + 16 * s + labelH + fontPx * 1.05;
    for (const line of lines) {
      ctx.fillText(line, bx + 24 * s, ty);
      ty += fontPx * 1.2;
    }
    ctx.restore();
  }

  /** Legenda da narração (roteiro de IA): 2 linhas (3 no Shorts), centralizadas; devolve o topo (ou null). */
  private drawNarration(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    s: number,
    shorts: boolean,
    m: number,
    safeBottom: number,
    overlay: VideoOverlayState,
  ): number | null {
    const text = overlay.narration?.trim();
    if (!text) return null;
    const fontPx = (shorts ? 38 : 34) * s;
    const maxW = shorts ? w - m * 2 : Math.min(1180 * s, w - 2 * (m + 450 * s));
    ctx.save();
    ctx.font = `700 ${fontPx}px ${FONT}`;
    const lines = wrapText((t) => ctx.measureText(t).width, text, maxW - 36 * s, shorts ? 3 : 2);
    const lineH = fontPx * 1.25;
    const boxH = lines.length * lineH + 22 * s;
    const boxW = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 44 * s);
    const bx = (w - boxW) / 2;
    const by = h - safeBottom - boxH;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    this.roundRect(ctx, bx, by, boxW, boxH, 14 * s);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    lines.forEach((line, i) => ctx.fillText(line, w / 2, by + 11 * s + fontPx * 0.98 + i * lineH));
    ctx.restore();
    return by;
  }

  /** Desenha a fala de IA como legenda; devolve o topo da caixa (ou null se não houver). */
  private drawThought(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    s: number,
    shorts: boolean,
    m: number,
    safeBottom: number,
    overlay: VideoOverlayState,
    now: number,
  ): number | null {
    const thought = overlay.thought;
    if (!thought || !thought.text.trim()) return null;
    const age = now - this.thoughtSince;
    const alpha = easeOutCubic(age / 350);
    const boxW = shorts ? w - m * 2 : Math.min(960 * s, w - 2 * (m + 470 * s));
    const fontPx = (shorts ? 31 : 29) * s;
    const padX = 26 * s;
    ctx.font = `600 ${fontPx}px ${FONT}`;
    const full = `“${thought.text.trim()}”`;
    const lines = wrapText((t) => ctx.measureText(t).width, full, boxW - padX * 2, 3);
    // Efeito de digitação: revela ~55 caracteres por segundo
    let budget = Math.floor((age / 1000) * 55) + 1;
    const headerH = 40 * s;
    const boxH = 20 * s + headerH + lines.length * fontPx * 1.28 + 14 * s;
    const bx = (w - boxW) / 2;
    const by = h - safeBottom - boxH + (1 - alpha) * 20 * s;

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    this.roundRect(ctx, bx, by, boxW, boxH, 18 * s);
    ctx.fill();
    ctx.fillStyle = thought.color || ACCENT_LIGHT;
    this.roundRect(ctx, bx, by, 8 * s, boxH, 4 * s);
    ctx.fill();

    ctx.font = `800 ${24 * s}px ${FONT}`;
    ctx.fillStyle = thought.color || ACCENT_LIGHT;
    const speaker = wrapText((t) => ctx.measureText(t).width, thought.speaker, boxW * 0.55, 1)[0] ?? '';
    const hy = by + 20 * s + 26 * s;
    ctx.fillText(speaker, bx + padX, hy);
    if (thought.model) {
      const sw = ctx.measureText(speaker).width;
      ctx.font = `700 ${17 * s}px ${FONT}`;
      const model = wrapText((t) => ctx.measureText(t).width, thought.model, boxW - padX * 2 - sw - 60 * s, 1)[0] ?? '';
      const mw = ctx.measureText(model).width + 22 * s;
      const mx = bx + padX + sw + 14 * s;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      this.roundRect(ctx, mx, hy - 23 * s, mw, 30 * s, 15 * s);
      ctx.fill();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.95)';
      ctx.fillText(model, mx + 11 * s, hy - 2 * s);
    }

    ctx.font = `600 ${fontPx}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    let ty = by + 20 * s + headerH + fontPx * 1.05;
    for (const line of lines) {
      if (budget <= 0) break;
      const visible = line.length <= budget ? line : line.slice(0, budget);
      budget -= line.length;
      ctx.fillText(visible, bx + padX, ty);
      ty += fontPx * 1.28;
    }
    ctx.restore();
    return by;
  }

  private drawChart(ctx: CanvasRenderingContext2D, x: number, y: number, cw: number, ch: number, s: number, overlay: VideoOverlayState): boolean {
    const series = overlay.series.slice(-240);
    if (series.length < 2 || overlay.groups.length === 0) return false;
    this.glass(ctx, x, y, cw, ch, 16 * s);
    const pad = 16 * s;
    const px = x + pad;
    const py = y + pad + 6 * s;
    const pw = cw - pad * 2;
    const ph = ch - pad * 2 - 6 * s;
    let max = 0;
    for (const point of series) {
      for (const g of overlay.groups) {
        const v = point.values[g.id];
        if (Number.isFinite(v)) max = Math.max(max, v);
      }
    }
    if (max <= 0) max = 1;
    max *= 1.08;
    // Grade discreta
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1 * s;
    for (let i = 0; i <= 3; i += 1) {
      const gy = py + (ph * i) / 3;
      ctx.beginPath();
      ctx.moveTo(px, gy);
      ctx.lineTo(px + pw, gy);
      ctx.stroke();
    }
    const n = series.length;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const g of overlay.groups) {
      const pts: Array<{ x: number; y: number }> = [];
      series.forEach((point, i) => {
        const v = point.values[g.id];
        if (!Number.isFinite(v)) return;
        pts.push({
          x: px + (pw * i) / (n - 1),
          y: py + ph - (ph * v) / max,
        });
      });
      if (pts.length === 0) continue;
      if (pts.length > 1) {
        const fillGrad = ctx.createLinearGradient(0, py, 0, py + ph);
        fillGrad.addColorStop(0, withAlpha(g.color, 0.24));
        fillGrad.addColorStop(1, withAlpha(g.color, 0.01));
        ctx.fillStyle = fillGrad;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, py + ph);
        for (const p of pts) ctx.lineTo(p.x, p.y);
        ctx.lineTo(pts[pts.length - 1].x, py + ph);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 3.8 * s;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      const last = pts[pts.length - 1];
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(last.x, last.y, 7.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 5.0 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = `700 ${16 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(226,232,240,0.75)';
    ctx.textAlign = 'right';
    ctx.fillText(`${overlay.genLabel || 'Geração'} ${series[n - 1].generation}`, x + cw - pad, y + ch - 10 * s);
    ctx.textAlign = 'left';
    ctx.fillText(`${overlay.genLabel || 'Geração'} ${series[0].generation}`, x + pad, y + ch - 10 * s);
    return true;
  }

  private drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, s: number, shorts: boolean, text: string): void {
    ctx.save();
    ctx.font = `700 ${20 * s}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 6 * s;
    const m = (shorts ? 40 : 44) * s;
    // Nos Shorts o canto inferior fica sob os botões do YouTube: a marca vai para o alto,
    // logo abaixo da faixa que a interface cobre
    const y = shorts ? SHORTS_SAFE_TOP * (h / 1920) + 22 * s : h - m + 4 * s;
    ctx.fillText(text, w - m, y);
    ctx.restore();
  }

  private drawIntro(ctx: CanvasRenderingContext2D, w: number, h: number, s: number, opts: VideoOptions, alpha: number, progress: number): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    this.cardBackground(ctx, w, h);
    const rise = (1 - easeOutCubic(progress * 2.2)) * 30 * s;
    const shorts = opts.format === 'shorts';
    const maxW = w * (shorts ? 0.86 : 0.74);
    ctx.textAlign = 'center';

    const titleFont = (shorts ? 78 : 88) * s;
    ctx.font = `900 ${titleFont}px ${FONT}`;
    const titleLines = wrapText((t) => ctx.measureText(t).width, opts.title || 'Colônia Zero', maxW, 3);
    ctx.font = `600 ${36 * s}px ${FONT}`;
    const subLines = opts.subtitle ? wrapText((t) => ctx.measureText(t).width, opts.subtitle, maxW, 3) : [];
    const blockH = 60 * s + titleLines.length * titleFont * 1.12 + 30 * s + subLines.length * 46 * s;
    let y = h / 2 - blockH / 2 + rise;

    ctx.font = `900 ${30 * s}px ${FONT}`;
    ctx.letterSpacing = `${8 * s}px`;
    ctx.fillStyle = ACCENT_LIGHT;
    ctx.fillText('COLÔNIA ZERO', w / 2, y + 30 * s);
    ctx.letterSpacing = '0px';
    y += 60 * s;

    ctx.font = `900 ${titleFont}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    for (const line of titleLines) {
      y += titleFont;
      ctx.fillText(line, w / 2, y);
      y += titleFont * 0.12;
    }
    y += 26 * s;
    const lineW = Math.min(maxW, 220 * s) * easeOutCubic(progress * 2);
    ctx.fillStyle = ACCENT;
    this.roundRect(ctx, w / 2 - lineW / 2, y, lineW, 6 * s, 3 * s);
    ctx.fill();
    y += 10 * s;
    ctx.font = `600 ${36 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.95)';
    for (const line of subLines) {
      y += 46 * s;
      ctx.fillText(line, w / 2, y);
    }
    ctx.restore();
  }

  private drawOutro(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    s: number,
    opts: VideoOptions,
    alpha: number,
    text: string,
    overlay: VideoOverlayState | null,
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    this.cardBackground(ctx, w, h, 0.9);
    const shorts = opts.format === 'shorts';
    const maxW = w * (shorts ? 0.86 : 0.7);
    ctx.textAlign = 'center';
    let y = h / 2 - (shorts ? 260 : 190) * s;

    ctx.font = `900 ${28 * s}px ${FONT}`;
    ctx.letterSpacing = `${8 * s}px`;
    ctx.fillStyle = ACCENT_LIGHT;
    ctx.fillText('RESULTADO', w / 2, y);
    ctx.letterSpacing = '0px';
    y += 30 * s;

    ctx.font = `800 ${40 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
    const titleLines = wrapText((t) => ctx.measureText(t).width, opts.title || overlay?.title || 'Colônia Zero', maxW, 2);
    for (const line of titleLines) {
      y += 48 * s;
      ctx.fillText(line, w / 2, y);
    }
    y += 34 * s;
    const bodyFont = (shorts ? 58 : 60) * s;
    ctx.font = `900 ${bodyFont}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    const body = text.trim() || (overlay ? `${overlay.genLabel || 'Geração'} ${overlay.generation}` : '');
    for (const line of wrapText((t) => ctx.measureText(t).width, body, maxW, shorts ? 5 : 4)) {
      y += bodyFont * 1.12;
      ctx.fillText(line, w / 2, y);
    }
    if (overlay) {
      const top = [...overlay.groups].sort((a, b) => b.value - a.value).slice(0, 3);
      y += 60 * s;
      ctx.font = `700 ${28 * s}px ${FONT}`;
      for (const g of top) {
        const label = `${g.name} · ${g.valueLabel}`;
        const lw = ctx.measureText(label).width;
        ctx.fillStyle = g.color;
        ctx.beginPath();
        ctx.arc(w / 2 - lw / 2 - 22 * s, y - 10 * s, 10 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(241,245,249,0.95)';
        ctx.fillText(label, w / 2 + 6 * s, y);
        y += 44 * s;
      }
    }
    ctx.font = `900 ${26 * s}px ${FONT}`;
    ctx.letterSpacing = `${6 * s}px`;
    ctx.fillStyle = ACCENT_LIGHT;
    ctx.fillText('COLÔNIA ZERO', w / 2, h - (shorts ? SHORTS_SAFE_BOTTOM * (h / 1920) + 24 * s : 70 * s));
    ctx.letterSpacing = '0px';
    ctx.restore();
  }

  // ---- utilitários de desenho ----------------------------------------------

  private cardBackground(ctx: CanvasRenderingContext2D, w: number, h: number, opacity = 1): void {
    const g = ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, `rgba(17, 66, 74, ${opacity})`);
    g.addColorStop(0.55, `rgba(11, 18, 32, ${opacity})`);
    g.addColorStop(1, `rgba(2, 6, 23, ${opacity})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  private glass(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.42)';
    ctx.shadowBlur = Math.max(8, r * 0.9);
    ctx.shadowOffsetY = Math.max(2, r * 0.2);
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, 'rgba(9, 20, 38, 0.80)');
    bg.addColorStop(1, 'rgba(5, 12, 26, 0.72)');
    ctx.fillStyle = bg;
    this.roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(148, 226, 213, 0.22)';
    ctx.lineWidth = Math.max(1.2, r / 11);
    ctx.stroke();
    ctx.restore();
  }

  private chip(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    bg: string,
    text: string,
    fontPx: number,
    color: string,
    weight = '800',
  ): void {
    ctx.save();
    ctx.fillStyle = bg;
    this.roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.font = `${weight} ${fontPx}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + fontPx * 0.04);
    ctx.restore();
  }

  private shadowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, blur: number): void {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = blur;
    ctx.shadowOffsetY = blur * 0.2;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, rr);
    else ctx.rect(x, y, w, h);
  }
}

// -----------------------------------------------------------------------------
// Gravador
// -----------------------------------------------------------------------------

export class VideoRecorder {
  private readonly comp = new Compositor();
  private readonly previewComp = new Compositor();
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private opts: VideoOptions | null = null;
  private mime = '';
  private startAt = 0;
  private stopAt = 0;
  private outroStart = 0;
  private outroText = '';
  private loopHandle = 0;
  private loopIsTimer = false;
  private stopping: Promise<VideoResult> | null = null;

  constructor(
    private readonly getSceneCanvas: () => HTMLCanvasElement | null,
    private readonly getOverlay: () => VideoOverlayState,
  ) {}

  get recording(): boolean {
    return this.recorder !== null;
  }

  get elapsedMs(): number {
    if (this.recorder) return performance.now() - this.startAt;
    return this.stopAt > this.startAt ? this.stopAt - this.startAt : 0;
  }

  /** Formato que será gravado neste navegador (vazio se não houver MediaRecorder). */
  static supportedMime(): string {
    return pickVideoMime();
  }

  start(opts: VideoOptions): void {
    if (this.recorder) throw new Error('Já existe uma gravação em andamento.');
    if (typeof MediaRecorder === 'undefined') throw new Error('Este navegador não grava vídeo (MediaRecorder ausente).');
    const size = VIDEO_SIZE[opts.format];
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Não foi possível criar o canvas de composição.');
    this.canvas = canvas;
    this.ctx = ctx;
    this.opts = { ...opts };
    this.comp.reset();
    this.chunks = [];
    this.outroStart = 0;
    this.outroText = '';
    this.stopping = null;
    this.startAt = performance.now();
    this.stopAt = 0;
    this.renderFrame();

    const mime = pickVideoMime();
    const stream = canvas.captureStream(opts.fps);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: Math.round(Math.max(1, opts.bitrateMbps) * 1_000_000),
      });
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      throw err;
    }
    this.mime = recorder.mimeType || mime || 'video/webm';
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.stream = stream;
    this.recorder = recorder;
    recorder.start(1000);
    this.scheduleLoop();
  }

  stop(outroText?: string): Promise<VideoResult> {
    if (this.stopping) return this.stopping;
    const recorder = this.recorder;
    if (!recorder || !this.opts) return Promise.reject(new Error('Nenhuma gravação em andamento.'));
    const outroMs = Math.max(0, this.opts.outroSeconds) * 1000;
    this.outroText = outroText ?? '';
    this.outroStart = performance.now();
    this.stopping = new Promise<VideoResult>((resolve, reject) => {
      const finish = () => {
        recorder.onstop = () => {
          const mime = this.mime;
          const durationMs = performance.now() - this.startAt;
          this.stopAt = performance.now();
          this.cleanup();
          const blob = new Blob(this.chunks, { type: mime.split(';')[0] || 'video/webm' });
          this.chunks = [];
          resolve({ blob, mime, durationMs });
        };
        recorder.onerror = () => {
          this.stopAt = performance.now();
          this.cleanup();
          reject(new Error('Falha no MediaRecorder ao encerrar a gravação.'));
        };
        try {
          if (recorder.state !== 'inactive') {
            recorder.requestData();
            recorder.stop();
          } else recorder.onstop?.(new Event('stop'));
        } catch (err) {
          this.cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };
      if (outroMs > 0) window.setTimeout(finish, outroMs + 120);
      else finish();
    });
    return this.stopping;
  }

  previewFrame(target: HTMLCanvasElement, opts: VideoOptions): void {
    const ctx = target.getContext('2d');
    if (!ctx || target.width === 0 || target.height === 0) return;
    let overlay: VideoOverlayState | null = null;
    try {
      overlay = this.getOverlay();
    } catch {
      overlay = null;
    }
    this.previewComp.draw(ctx, target.width, target.height, opts, overlay, this.safeScene(), performance.now(), {
      introAlpha: 0,
      introProgress: 1,
      overlayAlpha: 1,
    });
    if (opts.format === 'shorts') drawShortsSafeGuides(ctx, target.width, target.height);
  }

  // ---- laço de quadros ------------------------------------------------------

  private scheduleLoop(): void {
    if (!this.recorder) return;
    const tick = () => {
      if (!this.recorder) return;
      this.renderFrame();
      this.scheduleLoop();
    };
    // Em aba oculta o requestAnimationFrame para; o timer mantém a gravação viva (mais lento)
    if (typeof document !== 'undefined' && document.hidden) {
      this.loopIsTimer = true;
      this.loopHandle = window.setTimeout(tick, 1000 / (this.opts?.fps ?? 30));
    } else {
      this.loopIsTimer = false;
      this.loopHandle = window.requestAnimationFrame(tick);
    }
  }

  private cancelLoop(): void {
    if (!this.loopHandle) return;
    if (this.loopIsTimer) window.clearTimeout(this.loopHandle);
    else window.cancelAnimationFrame(this.loopHandle);
    this.loopHandle = 0;
  }

  private renderFrame(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    const opts = this.opts;
    if (!ctx || !canvas || !opts) return;
    const now = performance.now();
    const t = (now - this.startAt) / 1000;
    const intro = Math.max(0, opts.introSeconds);
    let introAlpha = 0;
    let introProgress = 1;
    let overlayAlpha = 1;
    if (intro > 0) {
      introProgress = clamp01(t / intro);
      const fadeStart = intro * 0.55;
      introAlpha = t < fadeStart ? 1 : 1 - easeInOut((t - fadeStart) / (intro - fadeStart));
      overlayAlpha = easeInOut((t - intro * 0.75) / 0.8);
    }
    let outro: Timeline['outro'];
    if (this.outroStart) {
      const ot = (now - this.outroStart) / 1000;
      outro = { alpha: easeInOut(ot / 0.6), text: this.outroText };
    }
    let overlay: VideoOverlayState | null = null;
    try {
      overlay = this.getOverlay();
    } catch {
      overlay = null;
    }
    try {
      this.comp.draw(ctx, canvas.width, canvas.height, opts, overlay, this.safeScene(), now, {
        introAlpha,
        introProgress,
        overlayAlpha,
        outro,
      });
    } catch (err) {
      // Um quadro com erro não pode derrubar a gravação
      console.warn('[video] falha ao compor quadro', err);
    }
  }

  private safeScene(): HTMLCanvasElement | null {
    try {
      return this.getSceneCanvas();
    } catch {
      return null;
    }
  }

  private cleanup(): void {
    this.cancelLoop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.canvas = null;
    this.ctx = null;
  }
}

// -----------------------------------------------------------------------------
// Prévia dos Shorts e capa (thumbnail) do YouTube
// -----------------------------------------------------------------------------

/** Faixas que a interface do YouTube cobre nos Shorts, marcadas só na prévia do estúdio. */
function drawShortsSafeGuides(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const top = SHORTS_SAFE_TOP * (h / 1920);
  const bottom = SHORTS_SAFE_BOTTOM * (h / 1920);
  ctx.save();
  ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
  ctx.fillRect(0, 0, w, top);
  ctx.fillRect(0, h - bottom, w, bottom);
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.75)';
  ctx.lineWidth = Math.max(1, w / 540);
  ctx.setLineDash([w / 60, w / 90]);
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.lineTo(w, top);
  ctx.moveTo(0, h - bottom);
  ctx.lineTo(w, h - bottom);
  ctx.stroke();
  ctx.restore();
}

export const THUMB_SIZE = { width: 1280, height: 720 } as const;

export interface ThumbnailInfo {
  /** Gancho de 2–4 palavras, em letras enormes. */
  hook: string;
  /** Título pequeno acima do gancho. */
  title: string;
  /** Bolinhas com as cores dos grupos. */
  groups: Array<{ name: string; color: string }>;
  /** Cor de destaque (barra sob o gancho). */
  accent: string;
}

function shortName(name: string): string {
  const words = name.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  let out = words.slice(0, 2).join(' ');
  if (out.length > 16) out = words[0] ?? '';
  return out.toUpperCase();
}

function lastEventOf(overlay: VideoOverlayState, kind: WorldEventKind): WorldEvent | undefined {
  for (let i = overlay.events.length - 1; i >= 0; i -= 1) if (overlay.events[i].kind === kind) return overlay.events[i];
  return undefined;
}

/** Gancho da capa tirado do estado da run: vencedor, golpe, domínio, consenso... */
export function thumbnailHook(overlay: VideoOverlayState | null): string {
  if (!overlay) return 'QUEM VENCE?';
  const nameOf = (id?: string) => (id ? overlay.groups.find((g) => g.id === id)?.name : undefined);
  const top = [...overlay.groups].sort((a, b) => b.value - a.value || b.count - a.count)[0];
  if (overlay.groups.length === 0) return overlay.generation > 0 ? 'TODOS MORRERAM' : 'QUEM VENCE?';
  const dom = lastEventOf(overlay, 'domination');
  if (dom) {
    const n = nameOf(dom.speciesId) ?? top?.name;
    return n ? `${shortName(n)} DOMINOU TUDO` : 'DOMINOU TUDO';
  }
  const cons = lastEventOf(overlay, 'consensus');
  if (cons) {
    const n = nameOf(cons.speciesId);
    return n ? `${shortName(n)} CONVENCEU TODOS` : 'CONSENSO?';
  }
  if (lastEventOf(overlay, 'coup')) return 'GOLPE!';
  if (overlay.scenario === 'politics') {
    const leader = /no poder:\s*([^·#]+)/.exec(overlay.governmentLine ?? '')?.[1]?.trim();
    return leader ? `${shortName(leader)} NO PODER` : 'QUEM GOVERNA?';
  }
  if (!top) return 'QUEM VENCE?';
  if (overlay.scenario === 'food-dilemma' && overlay.groups.length === 1) return `SÓ ${shortName(top.name)} SOBROU`;
  if (overlay.scenario === 'economy-100') return `${shortName(top.name)} FICOU RICO?`;
  if (overlay.scenario === 'debate') return 'CONSENSO?';
  if (overlay.scenario === 'territory') return `${shortName(top.name)} VAI DOMINAR?`;
  return `${shortName(top.name)} VENCEU?`;
}

/**
 * A pausa veio do fim natural da história? (domínio ou consenso recente, ou ninguém vivo).
 * O App pausa sozinho nesses casos; o estúdio usa isto para encerrar o episódio.
 */
export function storyEnded(overlay: VideoOverlayState | null): boolean {
  if (!overlay) return false;
  if (overlay.groups.length === 0 && overlay.generation > 0) return true;
  return overlay.events.some((e) => (e.kind === 'domination' || e.kind === 'consensus') && e.generation >= overlay.generation - 2);
}

/** Cor de destaque da capa: a do evento mais forte, senão a do grupo líder. */
export function thumbnailAccent(overlay: VideoOverlayState | null): string {
  if (!overlay) return ACCENT_LIGHT;
  for (const kind of ['domination', 'consensus', 'coup'] as const) if (lastEventOf(overlay, kind)) return EVENT_STYLE[kind].color;
  const top = [...overlay.groups].sort((a, b) => b.value - a.value)[0];
  return top?.color ?? ACCENT_LIGHT;
}

/** Copia o quadro atual da cena 3D (para a capa usar o clímax, mesmo depois que a cena mudar). */
export function copySceneFrame(scene: HTMLCanvasElement | null, maxWidth = 1920): HTMLCanvasElement | null {
  if (!scene || scene.width === 0 || scene.height === 0 || typeof document === 'undefined') return null;
  const scale = Math.min(1, maxWidth / scene.width);
  const out = document.createElement('canvas');
  out.width = Math.round(scene.width * scale);
  out.height = Math.round(scene.height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(scene, 0, 0, out.width, out.height);
  } catch {
    return null;
  }
  return out;
}

/** Desenha a capa (pensada para 1280×720) com a cena, degradê escuro, gancho enorme e cores dos grupos. */
export function renderThumbnail(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: HTMLCanvasElement | null,
  info: ThumbnailInfo,
): void {
  const s = h / 720;
  const m = 56 * s;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, w, h);

  if (scene && scene.width > 0 && scene.height > 0) {
    const r = coverRect(scene.width, scene.height, w, h);
    const zoom = 1.1; // aproxima um pouco: capa pede ação, não paisagem
    const sw = r.sw / zoom;
    const sh = r.sh / zoom;
    const sx = r.sx + (r.sw - sw) * 0.62;
    const sy = r.sy + (r.sh - sh) / 2;
    try {
      ctx.filter = 'saturate(1.3) contrast(1.08)';
      ctx.drawImage(scene, sx, sy, sw, sh, 0, 0, w, h);
    } catch {
      // cena indisponível: fica o fundo
    }
    ctx.filter = 'none';
  } else {
    const g = ctx.createRadialGradient(w * 0.7, h * 0.45, 0, w * 0.7, h * 0.45, w * 0.8);
    g.addColorStop(0, '#11424a');
    g.addColorStop(1, '#020617');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  const side = ctx.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(2, 6, 23, 0.94)');
  side.addColorStop(0.42, 'rgba(2, 6, 23, 0.66)');
  side.addColorStop(0.78, 'rgba(2, 6, 23, 0.1)');
  side.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, w, h);
  const bottom = ctx.createLinearGradient(0, h * 0.6, 0, h);
  bottom.addColorStop(0, 'rgba(2, 6, 23, 0)');
  bottom.addColorStop(1, 'rgba(2, 6, 23, 0.85)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, h * 0.6, w, h * 0.4);

  // Selo
  ctx.font = `900 ${22 * s}px ${FONT}`;
  ctx.letterSpacing = `${5 * s}px`;
  ctx.fillStyle = ACCENT_LIGHT;
  ctx.fillText('COLÔNIA ZERO', m, m + 16 * s);
  ctx.letterSpacing = '0px';

  // Gancho: o maior tamanho em que cabe inteiro (até 3 linhas)
  const hook = info.hook.replace(/\s+/g, ' ').trim().toUpperCase() || 'QUEM VENCE?';
  const maxW = w * 0.64;
  const measure = (t: string) => ctx.measureText(t).width;
  let size = 172 * s;
  let lines: string[] = [hook];
  for (; size >= 56 * s; size -= 6 * s) {
    ctx.font = `900 ${size}px ${FONT}`;
    lines = wrapText(measure, hook, maxW, 3);
    const whole = lines.join(' ') === hook && lines.every((l) => measure(l) <= maxW);
    if (whole && lines.length * size * 0.98 <= h * 0.56) break;
  }
  ctx.font = `900 ${size}px ${FONT}`;
  const lineH = size * 0.98;
  const blockH = lines.length * lineH;
  let y = h * 0.53 - blockH / 2 + size * 0.82;

  // Título pequeno acima do gancho
  if (info.title.trim()) {
    ctx.save();
    ctx.font = `800 ${30 * s}px ${FONT}`;
    const t = wrapText((x) => ctx.measureText(x).width, info.title.trim(), maxW, 1)[0] ?? '';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 10 * s;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.95)';
    ctx.fillText(t, m, y - size * 0.82 - 22 * s);
    ctx.restore();
  }

  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  lines.forEach((line, i) => {
    ctx.save();
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 24 * s;
    ctx.shadowOffsetY = 6 * s;
    ctx.lineWidth = Math.max(4 * s, size * 0.13);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.strokeText(line, m, y);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = i === 0 && lines.length > 1 ? '#facc15' : '#ffffff';
    ctx.fillText(line, m, y);
    ctx.restore();
    y += lineH;
  });

  // Barra de destaque sob o gancho
  ctx.fillStyle = info.accent || ACCENT_LIGHT;
  ctx.beginPath();
  const barY = y - lineH + size * 0.22;
  if (typeof ctx.roundRect === 'function') ctx.roundRect(m, barY, 180 * s, 12 * s, 6 * s);
  else ctx.rect(m, barY, 180 * s, 12 * s);
  ctx.fill();

  // Cores dos grupos
  const dots = info.groups.slice(0, 7);
  const r = 24 * s;
  dots.forEach((g, i) => {
    const cx = m + r + i * (r * 2 + 14 * s);
    const cy = h - m - r + 6 * s;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g.color;
    ctx.fill();
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });
  ctx.restore();
}
