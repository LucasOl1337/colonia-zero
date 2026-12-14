import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Download,
  FolderDown,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { VideoOverlayState } from '../engine/appTypes';
import { attachVideoToRun } from '../engine/runHistory';
import {
  THUMB_SIZE,
  VideoRecorder,
  VIDEO_SIZE,
  copySceneFrame,
  formatClock,
  pickVideoMime,
  renderThumbnail,
  storyEnded,
  thumbnailAccent,
  thumbnailHook,
  type VideoFormat,
  type VideoOptions,
} from '../video/recorder';
import './video.css';

export interface VideoStudioProps {
  open: boolean;
  onClose: () => void;
  getSceneCanvas: () => HTMLCanvasElement | null;
  getOverlay: () => VideoOverlayState;
  /** the lead's App controls the simulation: */
  isPlaying: boolean;
  onPlay: (playing: boolean) => void;
  onRestart: () => void; // reset the world to generation 0 with the same config
  onCameraMode: (mode: 'overview' | 'closeup' | 'cinema' | 'top') => void;
  onCleanMode: (clean: boolean) => void; // hide app HUD while recording
  defaultTitle: string;
  defaultSubtitle: string;
  /** optional YouTube package text to show/copy next to the finished video */
  youtubeText?: string;
  /** run em andamento: o vídeo salvo fica ligado a ela no histórico */
  runId?: string;
  /** passo atual da simulação (para "Parar no passo N") */
  generation?: number;
  /** chamado quando um vídeo salvo foi ligado à run (ex.: para recarregar o Histórico) */
  onVideoSaved?: (runId: string) => void;
  /** Roteiro de IA ativo como legenda (texto curto do aviso), se houver. */
  narrationNote?: string;
}

/** Como a gravação termina sozinha. */
type EndMode = 'manual' | 'story' | 'step';

const END_MODE_LABEL: Record<EndMode, string> = {
  manual: 'Só no botão Parar',
  story: 'Parar quando a história terminar',
  step: 'Parar no passo N',
};

/** Espera depois da pausa automática (domínio, consenso, extinção) para o banner final aparecer. */
const STORY_END_GRACE_MS = 2500;
/** Pausa sem sinal de fim (Espaço, erro da IA): espera mais, dá tempo de retomar. */
const OTHER_PAUSE_GRACE_MS = 6000;

type Quality = 'media' | 'alta' | 'maxima';

const QUALITY_LABEL: Record<Quality, string> = { media: 'Média', alta: 'Alta', maxima: 'Máxima' };
/** Mbps para 30 fps; 60 fps usa 1,5×. */
const QUALITY_MBPS: Record<Quality, number> = { media: 8, alta: 16, maxima: 28 };

const DURATIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Sem limite' },
  { value: 30, label: '30 s' },
  { value: 60, label: '1 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
];

const DIRECTOR_SEQUENCE: Array<'overview' | 'cinema' | 'closeup'> = ['overview', 'cinema', 'closeup'];
const DIRECTOR_MS = 7000;

interface Result {
  blob: Blob;
  url: string;
  mime: string;
  durationMs: number;
  format: VideoFormat;
  /** run ativa quando a gravação parou */
  runId?: string;
}

interface SaveState {
  status: 'idle' | 'saving' | 'saved' | 'error';
  path?: string;
  mp4Path?: string;
  error?: string;
  /** vídeo registrado no histórico da run */
  linked?: boolean;
}

interface SaveResponse {
  ok?: boolean;
  path?: string;
  mp4Path?: string;
  error?: string;
}

async function postToVideoFolder(blob: Blob, contentType: string, name: string): Promise<SaveResponse> {
  const resp = await fetch('/api/video/save', {
    method: 'POST',
    headers: { 'content-type': contentType, 'x-filename': encodeURIComponent(name) },
    body: blob,
  });
  const data = (await resp.json().catch(() => ({}))) as SaveResponse;
  if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fileSlug(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'colonia-zero';
}

/** Frase do cartão final: grupo à frente e último acontecimento. */
function buildOutroText(overlay: VideoOverlayState | null): string {
  if (!overlay) return '';
  const leader = [...overlay.groups].sort((a, b) => b.value - a.value)[0];
  const lastEvent = overlay.events[overlay.events.length - 1];
  const parts: string[] = [];
  if (leader) parts.push(`${leader.name} termina à frente com ${leader.valueLabel}`);
  if (lastEvent) parts.push(lastEvent.text);
  if (parts.length === 0) parts.push(`${overlay.genLabel || 'Geração'} ${overlay.generation}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Capa do YouTube (1280×720)
// ---------------------------------------------------------------------------

interface ThumbPanelProps {
  /** Cena a usar: o quadro do clímax guardado ao parar, ou a cena ao vivo. */
  getScene: () => HTMLCanvasElement | null;
  getOverlay: () => VideoOverlayState | null;
  title: string;
  /** Gerar e salvar sozinho (depois de um salvamento automático do vídeo). */
  autoRun?: boolean;
  /** Avisa que o pedido automático foi atendido (para não repetir ao remontar). */
  onAutoRun?: () => void;
}

interface ThumbSave {
  status: 'idle' | 'saving' | 'saved' | 'error';
  path?: string;
  error?: string;
}

function ThumbPanel({ getScene, getOverlay, title, autoRun = false, onAutoRun }: ThumbPanelProps) {
  const [hook, setHook] = useState(() => thumbnailHook(safeCall(getOverlay)));
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [save, setSave] = useState<ThumbSave>({ status: 'idle' });
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ getScene, getOverlay, title, hook });
  live.current = { getScene, getOverlay, title, hook };

  const infoNow = useCallback(() => {
    const { getOverlay: go, title: t, hook: hk } = live.current;
    const overlay = safeCall(go);
    const groups = overlay ? [...overlay.groups].sort((a, b) => b.value - a.value).map((g) => ({ name: g.name, color: g.color })) : [];
    return { hook: hk, title: t, groups, accent: thumbnailAccent(overlay) };
  }, []);

  // Prévia: redesenha ao editar o gancho e a cada meio segundo (a cena ao vivo muda)
  useEffect(() => {
    const draw = () => {
      const canvas = previewRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      renderThumbnail(ctx, canvas.width, canvas.height, safeCall(live.current.getScene), infoNow());
    };
    draw();
    const id = window.setInterval(draw, 500);
    return () => window.clearInterval(id);
  }, [hook, title, infoNow]);

  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const generate = useCallback(async () => {
    setBusy(true);
    setSave({ status: 'saving' });
    try {
      const canvas = document.createElement('canvas');
      canvas.width = THUMB_SIZE.width;
      canvas.height = THUMB_SIZE.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D indisponível.');
      renderThumbnail(ctx, canvas.width, canvas.height, safeCall(live.current.getScene), infoNow());
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Não gerou o PNG.'))), 'image/png'),
      );
      setUrl(URL.createObjectURL(blob));
      const data = await postToVideoFolder(blob, 'image/png', `${live.current.title || 'colonia-zero'} capa`);
      setSave({ status: 'saved', path: data.path });
    } catch (err) {
      setSave({ status: 'error', error: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [infoNow]);

  const generateRef = useRef(generate);
  generateRef.current = generate;
  const onAutoRunRef = useRef(onAutoRun);
  onAutoRunRef.current = onAutoRun;
  useEffect(() => {
    if (!autoRun) return;
    onAutoRunRef.current?.();
    void generateRef.current();
  }, [autoRun]);

  return (
    <div className="vs-thumb">
      <div className="vs-yt-head">
        <span>Capa do YouTube · 1280×720</span>
        <button type="button" className="vs-btn vs-btn-small" onClick={() => setHook(thumbnailHook(safeCall(live.current.getOverlay)))} title="Sugerir de novo a partir da run">
          <Sparkles size={13} /> Sugerir
        </button>
      </div>
      <canvas ref={previewRef} className="vs-thumb-canvas" width={640} height={360} />
      <label className="vs-field">
        <span>Gancho (2–4 palavras)</span>
        <input value={hook} maxLength={48} onChange={(e) => setHook(e.target.value)} placeholder="QUEM VENCE?" />
      </label>
      <div className="vs-row vs-actions">
        <button type="button" className="vs-btn vs-btn-accent" onClick={() => void generate()} disabled={busy}>
          {busy ? <Loader2 size={15} className="vs-spin" /> : <ImageIcon size={15} />} Gerar capa
        </button>
        {url ? (
          <a className="vs-btn" href={url} download={`${fileSlug(title || 'colonia-zero')}-capa.png`}>
            <Download size={15} /> Baixar PNG
          </a>
        ) : null}
      </div>
      {save.status === 'saved' && save.path ? (
        <div className="vs-note vs-note-ok">
          Capa salva em <code>{save.path}</code>
        </div>
      ) : null}
      {save.status === 'error' ? <div className="vs-note vs-note-err">Capa não salvou na pasta: {save.error}</div> : null}
    </div>
  );
}

function safeCall<T>(fn: () => T | null): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

export function VideoStudio(props: VideoStudioProps) {
  const {
    open,
    onClose,
    isPlaying,
    onPlay,
    onRestart,
    onCameraMode,
    onCleanMode,
    defaultTitle,
    defaultSubtitle,
    youtubeText,
    generation,
  } = props;

  // As funções do App podem mudar a cada render: o gravador lê sempre a versão atual
  const propsRef = useRef(props);
  propsRef.current = props;
  const recorderRef = useRef<VideoRecorder | null>(null);
  if (!recorderRef.current) {
    recorderRef.current = new VideoRecorder(
      () => propsRef.current.getSceneCanvas(),
      () => propsRef.current.getOverlay(),
    );
  }
  const recorder = recorderRef.current;

  const [collapsed, setCollapsed] = useState(false);
  const [format, setFormat] = useState<VideoFormat>('landscape');
  const [fps, setFps] = useState<30 | 60>(30);
  const [quality, setQuality] = useState<Quality>('alta');
  const [overlay, setOverlay] = useState(true);
  const [cards, setCards] = useState(true);
  const [title, setTitle] = useState(defaultTitle);
  const [subtitle, setSubtitle] = useState(defaultSubtitle);
  const [watermark, setWatermark] = useState('Colônia Zero');
  const [touched, setTouched] = useState({ title: false, subtitle: false });
  const [restartOnRec, setRestartOnRec] = useState(true);
  const [director, setDirector] = useState(true);
  const [maxSeconds, setMaxSeconds] = useState(0);
  const [endMode, setEndMode] = useState<EndMode>('story');
  const [stepTarget, setStepTarget] = useState(120);
  const [autoSave, setAutoSave] = useState(true);

  const [recording, setRecording] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [pauseLeft, setPauseLeft] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [save, setSave] = useState<SaveState>({ status: 'idle' });
  const [copied, setCopied] = useState(false);
  const [thumbAuto, setThumbAuto] = useState(false);
  const [thumbOpen, setThumbOpen] = useState(false);

  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const directorStep = useRef(0);
  const stoppingRef = useRef(false);
  const recFormatRef = useRef<VideoFormat>('landscape');
  // Episódio: viu a simulação rodando? desde quando está pausada? a pausa foi o fim da história?
  const seenPlayingRef = useRef(false);
  const pausedSinceRef = useRef(0);
  const pauseIsEndRef = useRef(false);
  // Clímax: quadro da cena e estado do HUD no instante em que a gravação parou (para a capa)
  const climaxSceneRef = useRef<HTMLCanvasElement | null>(null);
  const climaxOverlayRef = useRef<VideoOverlayState | null>(null);

  // Títulos acompanham o cenário até o usuário editar
  useEffect(() => {
    if (!touched.title && !recording) setTitle(defaultTitle);
  }, [defaultTitle, touched.title, recording]);
  useEffect(() => {
    if (!touched.subtitle && !recording) setSubtitle(defaultSubtitle);
  }, [defaultSubtitle, touched.subtitle, recording]);

  const options = useMemo<VideoOptions>(
    () => ({
      format,
      fps,
      bitrateMbps: Math.round(QUALITY_MBPS[quality] * (fps === 60 ? 1.5 : 1)),
      overlay,
      introSeconds: cards ? 3 : 0,
      outroSeconds: cards ? 4 : 0,
      title: title.trim(),
      subtitle: subtitle.trim(),
      watermark: watermark.trim(),
    }),
    [format, fps, quality, overlay, cards, title, subtitle, watermark],
  );
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const mimeLabel = useMemo(() => {
    const mime = pickVideoMime();
    if (!mime) return 'sem suporte a gravação';
    return mime.includes('mp4') ? 'MP4 (H.264)' : 'WebM (o servidor converte p/ MP4)';
  }, []);

  // Prévia ao vivo (~4 fps) enquanto não grava
  useEffect(() => {
    if (!open || collapsed || recording || stopping || result) return undefined;
    const draw = () => {
      const canvas = previewRef.current;
      if (canvas) recorder.previewFrame(canvas, optionsRef.current);
    };
    draw();
    const id = window.setInterval(draw, 250);
    return () => window.clearInterval(id);
  }, [open, collapsed, recording, stopping, result, recorder, format]);

  const liveScene = useCallback(() => safeCall(() => propsRef.current.getSceneCanvas()), []);
  const liveOverlay = useCallback(() => safeCall(() => propsRef.current.getOverlay()), []);
  const climaxScene = useCallback(() => climaxSceneRef.current ?? liveScene(), [liveScene]);
  const climaxOverlay = useCallback(() => climaxOverlayRef.current ?? liveOverlay(), [liveOverlay]);

  /** Salva o vídeo na pasta, liga à run e (no automático) dispara a capa. */
  const saveToFolder = async (res: Result, auto: boolean) => {
    setSave({ status: 'saving' });
    try {
      const data = await postToVideoFolder(res.blob, res.mime.split(';')[0] || 'video/webm', title || defaultTitle || 'colonia-zero');
      let linked = false;
      if (res.runId && data.path) {
        try {
          await attachVideoToRun(res.runId, {
            path: data.path,
            ...(data.mp4Path ? { mp4Path: data.mp4Path } : {}),
            format: res.format,
            durationMs: Math.round(res.durationMs),
            createdAt: Date.now(),
          });
          linked = true;
        } catch {
          linked = false; // histórico é conveniência: o vídeo já está salvo
        }
      }
      setSave({ status: 'saved', path: data.path, mp4Path: data.mp4Path, linked });
      if (auto) setThumbAuto(true);
      if (res.runId && linked) propsRef.current.onVideoSaved?.(res.runId);
    } catch (err) {
      setSave({ status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  };

  const stopRecording = async (pauseSim = false) => {
    if (!recorder.recording || stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    setPauseLeft(null);
    const p = propsRef.current;
    const overlayNow = safeCall(() => p.getOverlay());
    climaxOverlayRef.current = overlayNow;
    climaxSceneRef.current = copySceneFrame(safeCall(() => p.getSceneCanvas()));
    const runIdAtStop = p.runId;
    // "Parar no passo N": congela a simulação junto com o vídeo
    if (pauseSim && p.isPlaying) p.onPlay(false);
    let outro = '';
    try {
      outro = buildOutroText(overlayNow);
    } catch {
      outro = '';
    }
    try {
      const res = await recorder.stop(outro);
      const done: Result = { ...res, url: URL.createObjectURL(res.blob), format: recFormatRef.current, runId: runIdAtStop };
      setResult(done);
      setSave({ status: 'idle' });
      setCollapsed(false);
      if (autoSave) void saveToFolder(done, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      stoppingRef.current = false;
      setRecording(false);
      setStopping(false);
      setElapsed(recorder.elapsedMs);
      propsRef.current.onCleanMode(false);
    }
  };

  const stopRef = useRef(stopRecording);
  stopRef.current = stopRecording;

  // Cronômetro, limite de duração e fim automático do episódio
  useEffect(() => {
    if (!recording) return undefined;
    const id = window.setInterval(() => {
      const ms = recorder.elapsedMs;
      setElapsed(ms);
      if (stoppingRef.current) return;
      if (maxSeconds > 0 && ms >= maxSeconds * 1000) {
        void stopRef.current();
        return;
      }
      const p = propsRef.current;
      if (endMode === 'step') {
        const gen = p.generation ?? safeCall(() => p.getOverlay())?.generation ?? 0;
        if (gen >= stepTarget) void stopRef.current(true);
        return;
      }
      if (endMode !== 'story') return;
      if (p.isPlaying) {
        seenPlayingRef.current = true;
        if (pausedSinceRef.current) {
          pausedSinceRef.current = 0;
          setPauseLeft(null);
        }
        return;
      }
      if (!seenPlayingRef.current) return;
      const now = performance.now();
      if (!pausedSinceRef.current) {
        pausedSinceRef.current = now;
        pauseIsEndRef.current = storyEnded(safeCall(() => p.getOverlay()));
      }
      const wait = pauseIsEndRef.current ? STORY_END_GRACE_MS : OTHER_PAUSE_GRACE_MS;
      const left = wait - (now - pausedSinceRef.current);
      if (left <= 0) void stopRef.current();
      else setPauseLeft(Math.ceil(left / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [recording, maxSeconds, recorder, endMode, stepTarget]);

  // Diretor automático: troca de câmera a cada ~7 s durante a gravação
  useEffect(() => {
    if (!recording || stopping || !director) return undefined;
    const id = window.setInterval(() => {
      directorStep.current = (directorStep.current + 1) % DIRECTOR_SEQUENCE.length;
      propsRef.current.onCameraMode(DIRECTOR_SEQUENCE[directorStep.current]);
    }, DIRECTOR_MS);
    return () => window.clearInterval(id);
  }, [recording, stopping, director]);

  // Ao desmontar no meio de uma gravação, encerra e devolve o HUD
  useEffect(
    () => () => {
      const rec = recorderRef.current;
      if (rec?.recording) {
        rec.stop().catch(() => undefined);
        propsRef.current.onCleanMode(false);
      }
    },
    [],
  );

  // Libera o blob anterior
  useEffect(() => {
    const url = result?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [result]);

  const startRecording = () => {
    setError('');
    if (endMode === 'step' && !restartOnRec && (generation ?? 0) >= stepTarget) {
      setError(`O passo ${stepTarget} já passou (agora: ${generation ?? 0}). Ligue "Começar do zero" ou aumente N.`);
      return;
    }
    setResult(null);
    setSave({ status: 'idle' });
    setCopied(false);
    setThumbOpen(false);
    climaxSceneRef.current = null;
    climaxOverlayRef.current = null;
    seenPlayingRef.current = false;
    pausedSinceRef.current = 0;
    pauseIsEndRef.current = false;
    setPauseLeft(null);
    try {
      if (restartOnRec) {
        onRestart();
        onPlay(true);
      } else if (!isPlaying) {
        onPlay(true);
      }
      if (director) {
        directorStep.current = 0;
        onCameraMode(DIRECTOR_SEQUENCE[0]);
      }
      onCleanMode(true);
      recFormatRef.current = options.format;
      recorder.start(options);
      setElapsed(0);
      setRecording(true);
    } catch (err) {
      onCleanMode(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyYoutube = async () => {
    if (!youtubeText) return;
    try {
      await navigator.clipboard.writeText(youtubeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  if (!open && !recording && !stopping) return null;

  // ---- Gravando: só a pílula REC -------------------------------------------
  if (recording || stopping) {
    let modeNote = '';
    if (!stopping && pauseLeft !== null) modeNote = `pausado · encerra em ${pauseLeft} s`;
    else if (!stopping && endMode === 'step') modeNote = `passo ${generation ?? '–'}/${stepTarget}`;
    else if (!stopping && endMode === 'story') modeNote = 'até o fim da história';
    return (
      <div className="vs-rec-pill" role="status">
        <span className={`vs-rec-dot${stopping ? ' is-stopping' : ''}`} />
        <span className="vs-rec-label">{stopping ? 'FINALIZANDO' : 'REC'}</span>
        <span className="vs-rec-time">
          {formatClock(elapsed)}
          {maxSeconds > 0 ? <small> / {formatClock(maxSeconds * 1000)}</small> : null}
        </span>
        {modeNote ? <span className={`vs-rec-mode${pauseLeft !== null ? ' is-pause' : ''}`}>{modeNote}</span> : null}
        <button type="button" className="vs-rec-stop" onClick={() => void stopRecording()} disabled={stopping} title="Parar gravação">
          {stopping ? <Loader2 size={15} className="vs-spin" /> : <Square size={14} fill="currentColor" />}
          <span>{stopping ? 'Encerrando' : 'Parar'}</span>
        </button>
      </div>
    );
  }

  const size = VIDEO_SIZE[format];
  const previewW = format === 'landscape' ? 300 : 135;
  const previewH = Math.round((previewW * size.height) / size.width);

  return (
    <section className={`vs-panel${collapsed ? ' is-collapsed' : ''}`} aria-label="Estúdio de vídeo">
      <header className="vs-head">
        <Clapperboard size={17} />
        <strong>Estúdio de vídeo</strong>
        <span className="vs-head-spacer" />
        <button type="button" className="vs-icon" onClick={() => setCollapsed((c) => !c)} title={collapsed ? 'Expandir' : 'Recolher'}>
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        <button type="button" className="vs-icon" onClick={onClose} title="Fechar estúdio">
          <X size={16} />
        </button>
      </header>

      {collapsed ? null : result ? (
        <div className="vs-body">
          <video className="vs-result-video" src={result.url} controls playsInline />
          <div className="vs-result-meta">
            <span>{formatBytes(result.blob.size)}</span>
            <span>{formatClock(result.durationMs)}</span>
            <span>{result.mime.includes('mp4') ? 'MP4' : 'WebM'}</span>
            <span>{result.format === 'shorts' ? 'Shorts' : '16:9'}</span>
          </div>
          <div className="vs-row vs-actions">
            <a
              className="vs-btn"
              href={result.url}
              download={`${fileSlug(title || defaultTitle)}.${result.mime.includes('mp4') ? 'mp4' : 'webm'}`}
            >
              <Download size={15} /> Baixar
            </a>
            <button
              type="button"
              className="vs-btn vs-btn-accent"
              onClick={() => void saveToFolder(result, false)}
              disabled={save.status === 'saving' || save.status === 'saved'}
            >
              {save.status === 'saving' ? <Loader2 size={15} className="vs-spin" /> : save.status === 'saved' ? <Check size={15} /> : <FolderDown size={15} />}
              {save.status === 'saved' ? 'Salvo na pasta' : 'Salvar na pasta de vídeos'}
            </button>
          </div>
          {save.status === 'saved' ? (
            <div className="vs-note vs-note-ok">
              <div>
                Salvo em <code>{save.path}</code>
              </div>
              {save.mp4Path ? (
                <div>
                  MP4 sendo gerado em <code>{save.mp4Path}</code>
                </div>
              ) : null}
              {save.linked ? (
                <div className="vs-note-link">
                  <Link2 size={12} /> Ligado à run no Histórico
                </div>
              ) : null}
            </div>
          ) : null}
          {save.status === 'error' ? <div className="vs-note vs-note-err">Não salvou: {save.error}</div> : null}
          <ThumbPanel
            key={result.url}
            getScene={climaxScene}
            getOverlay={climaxOverlay}
            title={title || defaultTitle}
            autoRun={thumbAuto}
            onAutoRun={() => setThumbAuto(false)}
          />
          {youtubeText ? (
            <div className="vs-yt">
              <div className="vs-yt-head">
                <span>Pacote para o YouTube</span>
                <button type="button" className="vs-btn vs-btn-small" onClick={() => void copyYoutube()}>
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <textarea readOnly value={youtubeText} rows={6} />
            </div>
          ) : null}
          <button
            type="button"
            className="vs-btn vs-btn-ghost"
            onClick={() => {
              setResult(null);
              setThumbAuto(false);
            }}
          >
            <RotateCcw size={15} /> Nova gravação
          </button>
        </div>
      ) : (
        <div className="vs-body">
          <div className="vs-preview-wrap">
            <canvas ref={previewRef} width={previewW * 2} height={previewH * 2} style={{ width: previewW, height: previewH }} className="vs-preview" />
          </div>
          {format === 'shorts' ? <div className="vs-foot">Faixas vermelhas: área coberta pela interface do YouTube.</div> : null}
          {props.narrationNote ? <div className="vs-narration-note">{props.narrationNote}</div> : null}

          <div className="vs-seg" role="group" aria-label="Formato">
            <button type="button" className={format === 'landscape' ? 'is-on' : ''} onClick={() => setFormat('landscape')}>
              16:9
            </button>
            <button type="button" className={format === 'shorts' ? 'is-on' : ''} onClick={() => setFormat('shorts')}>
              Shorts 9:16
            </button>
          </div>

          <div className="vs-episode">
            <label className="vs-field">
              <span>Episódio completo</span>
              <select value={endMode} onChange={(e) => setEndMode(e.target.value as EndMode)}>
                {(Object.keys(END_MODE_LABEL) as EndMode[]).map((m) => (
                  <option key={m} value={m}>
                    {END_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
            </label>
            {endMode === 'step' ? (
              <label className="vs-inline">
                <span>Parar no passo</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={stepTarget}
                  onChange={(e) => {
                    const v = Math.floor(Number(e.target.value));
                    if (Number.isFinite(v) && v > 0) setStepTarget(v);
                  }}
                />
              </label>
            ) : null}
            {endMode === 'story' ? (
              <p className="vs-hint">Encerra ~2,5 s depois que a simulação pausa sozinha (domínio, consenso ou extinção), com o cartão final.</p>
            ) : null}
            <label className="vs-check-line">
              <input type="checkbox" checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} /> Salvar automaticamente (e gerar a capa)
            </label>
          </div>

          <div className="vs-grid">
            <label>
              <span>FPS</span>
              <select value={fps} onChange={(e) => setFps(Number(e.target.value) === 60 ? 60 : 30)}>
                <option value={30}>30</option>
                <option value={60}>60</option>
              </select>
            </label>
            <label>
              <span>Qualidade</span>
              <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
                {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => (
                  <option key={q} value={q}>
                    {QUALITY_LABEL[q]} · {Math.round(QUALITY_MBPS[q] * (fps === 60 ? 1.5 : 1))} Mbps
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Duração máx.</span>
              <select value={maxSeconds} onChange={(e) => setMaxSeconds(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="vs-field">
            <span>Título</span>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTouched((t) => ({ ...t, title: true }));
              }}
            />
          </label>
          <label className="vs-field">
            <span>Subtítulo</span>
            <input
              value={subtitle}
              onChange={(e) => {
                setSubtitle(e.target.value);
                setTouched((t) => ({ ...t, subtitle: true }));
              }}
            />
          </label>
          <label className="vs-field">
            <span>Marca d'água</span>
            <input value={watermark} onChange={(e) => setWatermark(e.target.value)} />
          </label>

          <div className="vs-checks">
            <label>
              <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} /> HUD no vídeo
            </label>
            <label>
              <input type="checkbox" checked={cards} onChange={(e) => setCards(e.target.checked)} /> Abertura e final
            </label>
            <label>
              <input type="checkbox" checked={restartOnRec} onChange={(e) => setRestartOnRec(e.target.checked)} /> Começar do zero ao gravar
            </label>
            <label>
              <input type="checkbox" checked={director} onChange={(e) => setDirector(e.target.checked)} /> Diretor automático
            </label>
          </div>

          {error ? <div className="vs-note vs-note-err">{error}</div> : null}

          <button type="button" className="vs-rec-btn" onClick={startRecording}>
            <span className="vs-rec-dot" /> REC
          </button>
          <div className="vs-foot">
            {size.width}×{size.height} · {fps} fps · {mimeLabel}
          </div>

          <button type="button" className={`vs-btn vs-btn-ghost${thumbOpen ? ' is-on' : ''}`} onClick={() => setThumbOpen((v) => !v)} aria-expanded={thumbOpen}>
            <ImageIcon size={15} /> {thumbOpen ? 'Fechar capa' : 'Gerar capa da cena atual'}
          </button>
          {thumbOpen ? <ThumbPanel getScene={liveScene} getOverlay={liveOverlay} title={title || defaultTitle} /> : null}
        </div>
      )}
    </section>
  );
}

export default VideoStudio;
