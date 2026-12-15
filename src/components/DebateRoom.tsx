import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, MessagesSquare, Play, Pause, StepForward, Plus, RefreshCw, X } from 'lucide-react';
import {
  MODELS,
  PHASES,
  STYLES,
  validTable,
  modelInfo,
  phase,
  type Catalog,
  type Speaker,
  type Speech,
} from '../engine/debate';
import { DEFAULT_DEBATE } from '../engine/scenarios';
import './debate.css';

const colors = ['#0c766a', '#6d41b0', '#b14721', '#245db8'];
const names = ['Lia', 'Caio', 'Iara', 'Tom'];
const tone = (i: number) => ({ '--ink': colors[i] }) as CSSProperties;
const topicKey = 'cz.debate.topic';
function storedTopic() {
  try {
    return localStorage.getItem(topicKey) || DEFAULT_DEBATE.topic;
  } catch {
    return DEFAULT_DEBATE.topic;
  }
}
async function api<T>(action: string, body?: object, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(action === 'turn' ? 42000 : 12000);
  const res = await fetch('/api/debate/' + action, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Mesa indisponível.');
  return data;
}
const message = (e: unknown) =>
  e instanceof Error && e.name === 'Error' ? e.message : 'Sem resposta da mesa. Confira a conexão e tente novamente.';

function SpeakerBadge({ speaker, i }: { speaker: Speaker; i: number }) {
  return (
    <span className="db-badge" style={tone(i)} aria-hidden="true">
      {speaker.name.trim()[0] || i + 1}
    </span>
  );
}

export function DebateRoom({ initialTopic, onExit }: { initialTopic?: string; onExit: () => void }) {
  const [topic, setTopic] = useState(initialTopic || storedTopic);
  const [speakers, setSpeakers] = useState<Speaker[]>(() =>
    names.slice(0, 2).map((name, i) => ({ name, model: MODELS[i].id, style: STYLES[i] })),
  );
  const [catalog, setCatalog] = useState<Catalog>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [room, setRoom] = useState<{ id: string; table: typeof table }>();
  const topicField = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const table = { topic: topic.trim(), speakers: speakers.map((a) => ({ ...a, name: a.name.trim() })) };
  const ready =
    validTable(table) && speakers.every((a) => catalog?.available.includes(a.model)) && !!catalog?.remaining;
  const count = speakers.length;
  function saveTopic() {
    topicField.current?.blur();
    setTopic(topic.trim());
    try {
      localStorage.setItem(topicKey, topic.trim());
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }
  async function refresh(action?: 'login' | 'logout', password?: string, signal?: AbortSignal) {
    setBusy(true);
    setError('');
    try {
      if (action) await api(action, { password });
      const data = await api<Catalog>('status', undefined, signal);
      if (signal?.aborted) return;
      setCatalog(data);
      if (!data.locked && !data.available.length) setError('9Router indisponível. Nenhuma fala será simulada.');
      else if (!data.locked && first.current) {
        first.current = false;
        setSpeakers((old) => old.map((a, i) => ({ ...a, model: data.available[i % data.available.length] })));
      }
    } catch (e) {
      if (!signal?.aborted) {
        setError(message(e));
        if (!action) setCatalog(undefined);
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const ctrl = new AbortController();
    void refresh(undefined, undefined, ctrl.signal);
    return () => ctrl.abort();
  }, []);
  const patch = (i: number, change: Partial<Speaker>) =>
    setSpeakers((old) => old.map((s, j) => (i === j ? { ...s, ...change } : s)));
  async function start() {
    if (!ready || busy) return;
    saveTopic();
    setBusy(true);
    setError('');
    try {
      const { roomId } = await api<{ roomId: string }>('start', table);
      setRoom({ id: roomId, table });
    } catch (e) {
      setError(message(e));
      scroll.current?.scrollTo({ top: 0 });
    } finally {
      setBusy(false);
    }
  }
  if (room)
    return (
      <Live
        key={room.id}
        room={room.id}
        {...room.table}
        onReset={() => {
          setRoom(undefined);
          void refresh();
        }}
      />
    );
  return (
    <div className="db-screen" role="dialog" aria-label="Debate e argumentação" aria-modal="true">
      <div className="db-panel">
        <header>
          <button aria-label="Voltar aos cenários" onClick={onExit}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <small>COLÔNIA ZERO</small>
            <h2>Debate e argumentação</h2>
          </div>
        </header>
        <div className="db-scroll" ref={scroll}>
          <section className="db-topic">
            <label htmlFor="db-theme">O que vamos debater?</label>
            <textarea
              id="db-theme"
              ref={topicField}
              rows={3}
              value={topic}
              maxLength={300}
              enterKeyHint="done"
              placeholder="Digite uma pergunta…"
              onChange={(e) => {
                setTopic(e.target.value);
                setSaved(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  saveTopic();
                }
              }}
              onInput={(e) => {
                if (['insertParagraph', 'insertLineBreak'].includes((e.nativeEvent as InputEvent).inputType)) {
                  e.currentTarget.value = topic;
                  saveTopic();
                }
              }}
            />
            <div className="db-row">
              <small>
                {saved ? 'Salvo · ' : ''}
                {topic.length}/300
              </small>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={saveTopic}>
                Concluir
              </button>
            </div>
          </section>
          <p className="db-explain">
            Uma mesa, sem times. Cada IA abre com uma tese, responde a outra e explica sua posição final. São{' '}
            {count * PHASES.length} falas, de até 35 s de espera cada.
          </p>
          {catalog?.locked && (
            <form
              className="db-login"
              onSubmit={(e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem('password') as HTMLInputElement;
                input.blur();
                void refresh('login', input.value);
                input.value = '';
              }}
            >
              <b>IA com acesso restrito</b>
              <small>
                Use a senha do item “Colônia Zero · produção · Debate” do cofre. O restante do jogo é público.
              </small>
              <input
                type="password"
                name="password"
                aria-label="Código da mesa"
                autoComplete="current-password"
                required
                placeholder="Código da mesa"
                enterKeyHint="go"
              />
              <button className="db-primary" disabled={busy}>
                Desbloquear IA
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
          {!catalog?.locked && (
            <div className="db-row">
              <b>{busy ? 'Conectando…' : '9Router · Hostinger'}</b>
              <button disabled={busy} onClick={() => void refresh()}>
                <RefreshCw size={16} />
                Atualizar
              </button>
            </div>
          )}
          {catalog && !catalog.locked && (
            <small>
              {catalog.remaining
                ? `${catalog.remaining} chamadas restantes · a confiança é declarada por cada IA.`
                : 'Cota esgotada. Volte mais tarde.'}{' '}
              Tema e falas são enviados aos modelos.
            </small>
          )}
          <div className="db-speakers">
            {speakers.map((speaker, i) => (
              <section key={i} style={tone(i)}>
                <div className="db-row">
                  <SpeakerBadge speaker={speaker} i={i} />
                  <input
                    aria-label={`Nome ${i + 1}`}
                    maxLength={20}
                    value={speaker.name}
                    onChange={(e) => patch(i, { name: e.target.value })}
                  />
                  {count > 2 && (
                    <button
                      aria-label={'Retirar ' + speaker.name}
                      onClick={() => setSpeakers(speakers.filter((_, j) => j !== i))}
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>
                <label>
                  Modelo · {modelInfo(speaker.model)?.provider}
                  <select
                    aria-label={`Modelo ${i + 1}`}
                    value={speaker.model}
                    onChange={(e) => {
                      first.current = false;
                      patch(i, { model: e.target.value });
                    }}
                  >
                    {MODELS.map((m) => (
                      <option
                        key={m.id}
                        value={m.id}
                        disabled={!!catalog && !catalog.locked && !catalog.available.includes(m.id)}
                      >
                        {m.label} · {m.provider}
                        {catalog && !catalog.locked && !catalog.available.includes(m.id) ? ' (indisponível)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  {catalog?.locked
                    ? 'Acesso restrito'
                    : catalog?.available.includes(speaker.model)
                      ? 'Disponível no catálogo'
                      : 'Indisponível'}{' '}
                  · {speaker.model}
                </small>
                <label className="db-row">
                  Estilo
                  <select
                    aria-label={`Estilo ${i + 1}`}
                    value={speaker.style}
                    onChange={(e) => patch(i, { style: e.target.value })}
                  >
                    {STYLES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </section>
            ))}
          </div>
          <div className="db-row">
            {count < 4 && (
              <button
                onClick={() => {
                  setSpeakers([
                    ...speakers,
                    {
                      name: names.find((n) => !speakers.some((a) => a.name === n))!,
                      model: catalog?.available[count % catalog.available.length] || MODELS[0].id,
                      style: STYLES[count],
                    },
                  ]);
                  requestAnimationFrame(() => scroll.current?.scrollTo({ top: scroll.current.scrollHeight }));
                }}
              >
                <Plus size={18} /> Participante
              </button>
            )}
            {location.protocol === 'https:' && catalog && !catalog.locked && (
              <button onClick={() => void refresh('logout')}>Bloquear IA</button>
            )}
          </div>
        </div>
        <footer>
          {!validTable(table) ? (
            <small>Tema com 5+ caracteres e nomes distintos.</small>
          ) : (
            <small>
              {count} agentes · {count * 3} falas
            </small>
          )}
          <button className="db-primary" disabled={busy || !ready} onClick={start}>
            <Play size={17} /> Iniciar debate
          </button>
        </footer>
      </div>
    </div>
  );
}

function Live({
  room,
  topic,
  speakers,
  onReset,
}: {
  room: string;
  topic: string;
  speakers: Speaker[];
  onReset: () => void;
}) {
  const [history, setHistory] = useState<Speech[]>([]);
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [reading, setReading] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const total = speakers.length * PHASES.length;
  const index = history.length;
  const done = cancelled || index === total;
  const next = index % speakers.length;
  const active = index ? (index - 1) % speakers.length : 0;
  async function advance() {
    if (done || ctrl.current) return;
    const request = (ctrl.current = new AbortController());
    setSeconds(0);
    setWaiting(true);
    setError('');
    try {
      const speech = await api<Speech>('turn', { roomId: room, index }, request.signal);
      if (!request.signal.aborted) setHistory((old) => [...old, speech]);
    } catch (e) {
      if (!request.signal.aborted) {
        setError(message(e));
        setPaused(true);
      }
    } finally {
      if (ctrl.current === request) {
        ctrl.current = null;
        setWaiting(false);
      }
    }
  }
  function cancel() {
    ctrl.current?.abort();
    setCancelled(true);
    setWaiting(false);
    setError('');
    void api('cancel', { roomId: room }).catch(() => {});
  }
  useEffect(
    () => () => {
      ctrl.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!waiting) return;
    const start = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [waiting]);
  useEffect(() => {
    if (paused || waiting || done || reading) return;
    const t = setTimeout(advance, index ? 5500 : 0);
    return () => clearTimeout(t);
  }, [paused, waiting, done, index, reading]);
  useEffect(() => {
    if (!reading) scroll.current?.scrollTo({ top: 0 });
  }, [index, reading]);
  const shown = reading ? history : history.slice(-1);
  return (
    <div className="db-screen" role="dialog" aria-modal="true" aria-label="Mesa de debate">
      <div className="db-panel">
        <header>
          <MessagesSquare size={24} />
          <div>
            <small>
              MESA ÚNICA · {index}/{total} FALAS
            </small>
            <h2>{cancelled ? 'Cancelado' : done ? 'Debate concluído' : paused ? 'Em pausa' : 'Debate ao vivo'}</h2>
          </div>
          <button
            onClick={() => {
              if (!done) setPaused(true);
              setReading(!reading);
            }}
          >
            {reading ? 'Mesa' : 'Histórico'}
          </button>
        </header>
        <div className="db-scroll" ref={scroll}>
          <h3>{topic}</h3>
          {!reading && (
            <div className="db-table" style={{ gridTemplateColumns: `repeat(${speakers.length},minmax(0,1fr))` }}>
              {speakers.map((a, i) => {
                const lines = history.filter((_, j) => j % speakers.length === i);
                return (
                  <div key={i} className={i === active ? 'db-active' : ''} style={tone(i)}>
                    <SpeakerBadge speaker={a} i={i} />
                    <b>{a.name}</b>
                    <small>{modelInfo(a.model)?.label}</small>
                    <small>
                      {lines.length} {lines.length === 1 ? 'fala' : 'falas'}{' '}
                      {lines.length ? `· ${lines.at(-1)?.confianca}%` : ''}
                    </small>
                  </div>
                );
              })}
            </div>
          )}
          {!shown.length && !error && <p>{cancelled ? 'Nenhuma fala recebida.' : 'Aguardando a abertura…'}</p>}
          <div className="db-lines" aria-live="polite">
            {shown.map((line, k) => {
              const j = reading ? k : index - 1;
              const i = j % speakers.length;
              const a = speakers[i];
              return (
                <article key={j} style={tone(i)}>
                  <div className="db-who">
                    <SpeakerBadge speaker={a} i={i} />
                    <div>
                      <b>
                        {a.name} · {phase(j, speakers.length)} {j + 1}/{total}
                      </b>
                      <small>
                        {modelInfo(a.model)?.label} · {a.style}
                      </small>
                    </div>
                  </div>
                  <div className="db-balloon">
                    <p>{line.fala}</p>
                    <strong>{line.posicao}</strong>
                    <small>Confiança declarada · {line.confianca}%</small>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        {error && (
          <p role="alert">
            {speakers[next].name}: {error}
          </p>
        )}
        {!done && (
          <div className="db-status" role="status">
            {waiting
              ? `${speakers[next].name} prepara a ${phase(index, speakers.length).toLowerCase()} · ${seconds}/35 s${paused ? ' · pausa após esta fala' : ''}`
              : paused
                ? `Pausa · próxima fala: ${speakers[next].name}`
                : `A seguir: ${speakers[next].name} · ${phase(index, speakers.length)}`}
          </div>
        )}
        <footer>
          {done ? (
            <button className="db-primary" onClick={onReset}>
              Configurar outra mesa
            </button>
          ) : (
            <>
              {!error && (
                <button
                  className="db-primary"
                  onClick={() => {
                    setReading(false);
                    setPaused(!paused);
                  }}
                >
                  {paused ? <Play size={16} /> : <Pause size={16} />}
                  {paused ? 'Retomar' : 'Pausa'}
                </button>
              )}
              <button
                disabled={waiting}
                onClick={() => {
                  setReading(false);
                  setPaused(true);
                  void advance();
                }}
              >
                <StepForward size={16} />
                {error ? 'Tentar de novo' : 'Avançar'}
              </button>
              <button
                onClick={() => {
                  cancel();
                  if (error) onReset();
                }}
              >
                {error ? 'Trocar modelo' : 'Cancelar'}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
