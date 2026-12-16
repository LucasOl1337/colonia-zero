import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, Play, Pause, StepForward, Plus, RefreshCw, X } from 'lucide-react';
import {
  MODELS,
  TRAITS,
  CRITERIA,
  MAX_CALLS,
  MAX_ROUNDS,
  LOCAL_GROK,
  validTable,
  modelInfo,
  restorePrefs,
  preferences,
  label,
  roundLines,
  roundSize,
  finished,
  canContinue,
  nextId,
  type Catalog,
  type Game,
  type Speaker,
  type Trait,
  type Table,
} from '../engine/debate';
import { DEFAULT_DEBATE } from '../engine/scenarios';
import { Score } from './DebateScore';
import { DuelRoom } from './DuelRoom';
import './debate.css';
const colors = ['#0c766a', '#6d41b0', '#b14721', '#245db8', '#934169'];
const tone = (i: number) => ({ '--ink': colors[i] }) as CSSProperties;
const topicKey = 'cz.debate.topic',
  prefsKey = 'cz.debate.options.v2',
  roomKey = 'cz.debate.active.v2';
function read(key: string, store = 'local') {
  try {
    return (store === 'local' ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, text: string, store = 'local') {
  try {
    const s = store === 'local' ? localStorage : sessionStorage;
    if (text) s.setItem(key, text);
    else s.removeItem(key);
    return true;
  } catch {
    return false;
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
function Badge({ model, i }: { model: string; i: number }) {
  return (
    <span className="db-badge" style={tone(i)} aria-hidden="true">
      {modelInfo(model)!.label[0]}
    </span>
  );
}

export function DebateRoom({ initialTopic, onExit }: { initialTopic?: string; onExit: () => void }) {
  const [legacy,setLegacy]=useState(false);
  const [topic, setTopic] = useState(() => initialTopic || read(topicKey) || DEFAULT_DEBATE.topic);
  const [options, setOptions] = useState(() => restorePrefs(read(prefsKey)));
  const { speakers, evolution, traits, observers, wins, inherit, mutation } = options;
  const table: Table = { ...options, topic: topic.trim() };
  const patch = (change: Partial<typeof options>) => setOptions((old) => ({ ...old, ...change }));
  const update = (i: number, change: Partial<Speaker>) =>
    patch({ speakers: speakers.map((s, j) => (j === i ? { ...s, ...change } : s)) });
  const [catalog, setCatalog] = useState<Catalog>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  const [resume, setResume] = useState(() => read(roomKey, 'session'));
  const [room, setRoom] = useState<{ roomId: string; game: Game; restored?: boolean }>();
  const field = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const count = speakers.length,
    available = catalog?.available ?? [];
  const ready =
    validTable(table) && speakers.every((s) => available.includes(s.model)) && (catalog?.remaining ?? 0) >= count * 3;
  function saveTopic() {
    field.current?.blur();
    setTopic(topic.trim());
    setSaved(save(topicKey, topic.trim()));
  }
  async function refresh(action?: 'login' | 'logout', password?: string, signal?: AbortSignal) {
    setBusy(true);
    setError('');
    try {
      if (action) await api(action, { password });
      const data = await api<Catalog>('status', undefined, signal);
      if (signal?.aborted) return;
      setCatalog(data);
      if (!data.locked && !data.available.length) setError('Nenhum modelo disponível. Nenhuma fala será simulada.');
      if (action === 'logout') {
        save(roomKey, '', 'session');
        setResume(null);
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
  async function start(restore = false) {
    if (busy || (!restore && !ready)) return;
    setBusy(true);
    setError('');
    try {
      if (restore && resume) {
        const game = await api<Game>('state', { roomId: resume });
        setRoom({ roomId: resume, game, restored: true });
        return;
      }
      saveTopic();
      const next = await api<{ roomId: string; game: Game }>('start', table);
      if (resume) void api('cancel', { roomId: resume }).catch(() => {});
      save(prefsKey, JSON.stringify(preferences(table)));
      save(roomKey, next.roomId, 'session');
      setResume(next.roomId);
      setRoom(next);
    } catch (e) {
      setError(message(e));
      scroll.current?.scrollTo({ top: 0 });
    } finally {
      setBusy(false);
    }
  }
  if(!legacy)return <DuelRoom api={api} catalog={catalog} onExit={onExit} classic={()=>setLegacy(true)} login={password=>refresh('login',password)} refresh={()=>refresh()} error={error}/>;
  if (room)
    return (
      <Live
        key={room.roomId}
        {...room}
        onReset={() => {
          setRoom(undefined);
          setResume(null);
          save(roomKey, '', 'session');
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
            <h2>Mesa clássica</h2><button onClick={()=>setLegacy(false)}>Duelo 3D</button>
          </div>
        </header>
        <div className="db-scroll" ref={scroll}>
          {resume && catalog && !catalog.locked && (
            <section className="db-resume">
              <button disabled={busy} onClick={() => void start(true)}>
                Retomar partida desta aba
              </button>
              <small>Iniciar outra mesa zera a memória anterior.</small>
            </section>
          )}
          <section className="db-topic">
            <label htmlFor="db-theme">O que vamos debater?</label>
            <textarea
              id="db-theme"
              ref={field}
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
              <button onMouseDown={(e) => e.preventDefault()} onClick={saveTopic}>
                Concluir
              </button>
            </div>
          </section>
          <div className="db-modes">
            <button aria-pressed={!evolution} onClick={() => patch({ evolution: false })}>
              Simples
            </button>
            <button aria-pressed={evolution} onClick={() => patch({ evolution: true })}>
              População evolutiva
            </button>
          </div>
          <small>Uma mesa, sem lados fixos. Abertura independente, réplica e síntese. Até 35 s por fala.</small>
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
            <div className="db-row db-catalog">
              <b>{busy ? 'Conectando…' : 'Modelos da mesa'}</b>
              <button disabled={busy} onClick={() => void refresh()}>
                <RefreshCw size={16} />
                Atualizar
              </button>
            </div>
          )}
          {catalog && !catalog.locked && (
            <small>
              {catalog.remaining} chamadas restantes.{' '}
              {!ready && validTable(table) ? 'Confira a cota e a disponibilidade.' : ''} Sem substituições: a versão é
              conferida em cada resposta.
            </small>
          )}
          <div className="db-speakers">
            {speakers.map(({ model, trait }, i) => {
              const info = modelInfo(model)!;
              const copy = speakers.slice(0, i + 1).filter((s) => s.model === model).length;
              const status = catalog?.locked
                ? 'Acesso restrito'
                : !available.includes(model)
                  ? 'Indisponível'
                  : catalog?.failed?.includes(model)
                    ? 'Última tentativa falhou'
                    : catalog?.verified?.includes(model)
                      ? 'Respondeu nesta sessão do serviço'
                      : 'Não testado nesta sessão';
              return (
                <section key={i} style={tone(i)}>
                  <div className="db-row">
                    <Badge model={model} i={i} />
                    <b>
                      {info.label} #{copy}
                    </b>
                    {count > 2 && (
                      <button
                        aria-label={`Retirar ${i + 1}`}
                        onClick={() => patch({ speakers: speakers.filter((_, j) => j !== i) })}
                      >
                        <X size={18} />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label={`Modelo ${i + 1}`}
                    value={model}
                    onChange={(e) => update(i, { model: e.target.value })}
                  >
                    {MODELS.map((m) => {
                      const off = catalog && !catalog.locked && !available.includes(m.id);
                      return (
                        <option key={m.id} value={m.id} disabled={off}>
                          {m.label}
                          {m.id === LOCAL_GROK ? ' · PC' : ''}
                          {off ? ' · indisponível' : catalog?.failed?.includes(m.id) ? ' · falhou' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <small>
                    {info.provider} · {model === LOCAL_GROK ? 'local' : '9Router'} · {status}
                  </small>
                  {traits && (
                    <label>
                      Persuasão
                      <select
                        aria-label={`Fenótipo ${i + 1}`}
                        value={trait}
                        onChange={(e) => update(i, { trait: e.target.value as Trait })}
                      >
                        {TRAITS.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </section>
              );
            })}
          </div>
          <div className="db-row">
            {count < 4 && (
              <button
                onClick={() => {
                  const model =
                    available.find((m) => !speakers.some((a) => a.model === m) && !catalog?.failed?.includes(m)) ||
                    speakers[0].model;
                  patch({ speakers: [...speakers, { model, trait: 'Neutro' }] });
                }}
              >
                <Plus size={16} /> Participante
              </button>
            )}
            {location.protocol === 'https:' && catalog && !catalog.locked && (
              <button onClick={() => void refresh('logout')}>Bloquear IA</button>
            )}
          </div>
          <section className="db-options">
            {evolution && (
              <>
                <b>Reprodução e apoio</b>
                <div className="db-pair">
                  <label>
                    Vitórias seguidas
                    <select value={wins} onChange={(e) => patch({ wins: +e.target.value })}>
                      {[1, 2, 3].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Observadores
                    <select value={observers} onChange={(e) => patch({ observers: +e.target.value })}>
                      {[1, 2, 3, 4, 5].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <small>
                  Ao atingir a sequência, nasce uma cópia com memória própria e a contagem recomeça. Todos participam.
                  Até 5 indivíduos, {MAX_ROUNDS} debates e {MAX_CALLS} chamadas por partida.
                </small>
                <small>
                  Votos por regras externas, não por IA. Maior nota positiva recebe o voto. Notas iguais no topo:
                  abstenção. Empate em votos zera as sequências. Apoio não é verdade.
                </small>
                <details>
                  <summary>Critérios de votação ({observers})</summary>
                  {CRITERIA.slice(0, observers).map((c, i) => (
                    <small key={c}>
                      {i + 1}. {c}
                    </small>
                  ))}
                </details>
              </>
            )}
            <label className="db-switch">
              <input type="checkbox" checked={traits} onChange={(e) => patch({ traits: e.target.checked })} />
              Fenótipos de persuasão
            </label>
            {traits ? (
              <>
                <small>
                  Escolha acima a abertura de cada modelo a novos argumentos. Isso não determina sua opinião.
                </small>
                {evolution && (
                  <>
                    <label className="db-switch">
                      <input type="checkbox" checked={inherit} onChange={(e) => patch({ inherit: e.target.checked })} />
                      Herdar fenótipo
                    </label>
                    <label>
                      Mutação ao nascer
                      <select value={mutation} onChange={(e) => patch({ mutation: +e.target.value })}>
                        {[0, 10, 25, 50, 100].map((v) => (
                          <option key={v} value={v}>
                            {v}%
                          </option>
                        ))}
                      </select>
                    </label>
                    <small>
                      Sem herança, o descendente começa neutro. A mutação troca o fenótipo por um dos outros dois.
                    </small>
                  </>
                )}
              </>
            ) : (
              <small>Neutro: sem personagem, estilo ou opinião inicial. Herança e mutação desligadas.</small>
            )}
            <small>
              Tema e falas públicas vão aos modelos. Cada um recorda suas últimas seis falas anteriores na partida. Nova
              mesa limpa a memória.
            </small>
          </section>
        </div>
        <footer>
          <small>{topic.trim().length < 5 ? 'Use 5+ caracteres' : `${count} modelos · ${count * 3} falas`}</small>
          <button className="db-primary" disabled={busy || !ready} onClick={() => void start()}>
            <Play size={16} /> Iniciar debate
          </button>
        </footer>
      </div>
    </div>
  );
}

function Live({
  roomId,
  game,
  restored,
  onReset,
}: {
  roomId: string;
  game: Game;
  restored?: boolean;
  onReset: () => void;
}) {
  const [g, setGame] = useState(game),
    [paused, setPaused] = useState(!!restored),
    [waiting, setWaiting] = useState(false),
    [seconds, setSeconds] = useState(0),
    [error, setError] = useState(''),
    [cancelled, setCancelled] = useState(false);
  const [view, setView] = useState<'Mesa' | 'Histórico' | 'População'>(
    finished(game) && game.rules.evolution ? 'População' : 'Mesa',
  );
  const scroll = useRef<HTMLDivElement>(null),
    ctrl = useRef<AbortController | null>(null);
  const lines = roundLines(g),
    count = lines.length,
    total = roundSize(g),
    end = finished(g),
    done = end || cancelled;
  const next = g.people[nextId(g)],
    active = lines.at(-1)?.who ?? next.id;
  const more = canContinue(g) && !cancelled;
  async function advance(another = false) {
    if (ctrl.current || cancelled || (another ? !more : end)) return;
    const request = (ctrl.current = new AbortController());
    setWaiting(true);
    setError('');
    setSeconds(0);
    try {
      const state = await api<Game>(
        another ? 'next' : 'turn',
        { roomId, index: g.history.length, round: g.round },
        request.signal,
      );
      if (request.signal.aborted) return;
      setGame(state);
      if (another) {
        setView('Mesa');
        setPaused(false);
      } else if (finished(state) && state.rules.evolution) setView((v) => (v === 'Mesa' ? 'População' : v));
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
  function cancel(reset = false) {
    ctrl.current?.abort();
    setCancelled(true);
    setWaiting(false);
    setError('');
    save(roomKey, '', 'session');
    void api('cancel', { roomId }).catch(() => {});
    if (reset) onReset();
  }
  useEffect(
    () => () => {
      ctrl.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!waiting) return;
    const start = Date.now(),
      t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [waiting]);
  useEffect(() => {
    if (paused || waiting || done || view !== 'Mesa') return;
    const t = setTimeout(() => void advance(), count ? 5500 : 0);
    return () => clearTimeout(t);
  }, [paused, waiting, done, count, view, g.round]);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [view, g.round, view === 'Mesa' ? count : 0]);
  const shown = view === 'Histórico' ? g.history : lines.slice(-1);
  return (
    <div className="db-screen" role="dialog" aria-modal="true" aria-label="Mesa de debate">
      <div className="db-panel">
        <header>
          <div>
            <small>
              DEBATE {g.round} · {count}/{total} FALAS
            </small>
            <h2>{cancelled ? 'Cancelado' : end ? 'Debate concluído' : paused ? 'Em pausa' : 'Debate ao vivo'}</h2>
          </div>
          <small className="db-counter">
            {g.calls}/{MAX_CALLS} chamadas
          </small>
        </header>
        <nav className="db-modes">
          {(['Mesa', 'Histórico', 'População'] as const).map((v) =>
            v === 'População' && !g.rules.evolution ? null : (
              <button
                key={v}
                aria-pressed={v === view}
                onClick={() => {
                  if (!done && v !== 'Mesa') setPaused(true);
                  setView(v);
                }}
              >
                {v}
              </button>
            ),
          )}
        </nav>
        <div className="db-scroll" ref={scroll}>
          {view === 'População' ? (
            <Score game={g} />
          ) : (
            <>
              <h3>{g.topic}</h3>
              {view === 'Mesa' && (
                <div className="db-table" style={{ gridTemplateColumns: `repeat(${g.order.length},minmax(0,1fr))` }}>
                  {g.order.map((i) => {
                    const a = g.people[i],
                      own = lines.filter((l) => l.who === i);
                    return (
                      <div key={i} className={i === active ? 'db-active' : ''} style={tone(i)}>
                        <Badge model={a.model} i={i} />
                        <b>{label(a)}</b>
                        <small>
                          {own.length}× {own.length ? `· ${own.at(-1)?.confianca}%` : ''}
                        </small>
                      </div>
                    );
                  })}
                </div>
              )}
              {!shown.length && !error && <p>{cancelled ? 'Nenhuma fala recebida.' : 'Aguardando a abertura…'}</p>}
              <div className="db-lines" aria-live="polite">
                {shown.map((l, i) => {
                  const a = g.people[l.who];
                  return (
                    <article key={i} style={tone(l.who)}>
                      <div className="db-who">
                        <Badge model={a.model} i={l.who} />
                        <div>
                          <b>{label(a)}</b>
                          <small>
                            Debate {l.round} · {l.phase}
                            {l.phase !== 'Abertura' && (() => {
                              const order = g.results[l.round - 1]?.order ?? g.order;
                              const delta = l.phase === 'Réplica' ? -1 : 1;
                              const id = order[(order.indexOf(l.who) + delta + order.length) % order.length];
                              return ` → ${label(g.people[id])} · ${l.phase === 'Réplica' ? 'sobre a abertura' : 'sobre a réplica'}`;
                            })()}
                            {g.rules.traits ? ` · ${a.trait}` : ''}
                          </small>
                        </div>
                      </div>
                      <div className="db-balloon">
                        <p>{l.fala}</p>
                        <strong>{l.posicao}</strong>
                        <small>Confiança declarada · {l.confianca}%</small>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
        {error && (
          <p role="alert">
            {!done && label(next) + ': '}
            {error}
          </p>
        )}
        {!done && (
          <div className="db-status" role="status">
            {waiting
              ? `${label(next)} · ${seconds}/35 s${paused ? ' · pausa após esta fala' : ''}`
              : `${paused ? 'Pausa · próxima fala' : 'A seguir'}: ${label(next)}`}
          </div>
        )}
        {end && g.rules.evolution && !more && (
          <small className="db-status">Fim da partida · limite de debates ou chamadas.</small>
        )}
        <footer>
          {done ? (
            <>
              {more && (
                <button disabled={waiting} className="db-primary" onClick={() => void advance(true)}>
                  Próximo debate
                </button>
              )}
              <button onClick={() => cancel(true)}>Nova mesa</button>
            </>
          ) : (
            <>
              {!error && (
                <button
                  className="db-primary"
                  onClick={() => {
                    setView('Mesa');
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
                  setView('Mesa');
                  setPaused(true);
                  void advance();
                }}
              >
                <StepForward size={16} />
                {error ? 'Tentar de novo' : 'Avançar'}
              </button>
              <button onClick={() => cancel(!!error)}>{error ? 'Trocar modelo' : 'Cancelar'}</button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
