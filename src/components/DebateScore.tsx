import { CRITERIA, MAX_POP, label, type Game, type Result } from '../engine/debate';

export function Score({ game: g }: { game: Game }) {
  const { people, results } = g;
  const name = (id: number) => label(people[id]);
  const latest = results.at(-1);
  const vote = (id: number | null) => (id === null ? 'Abstenção' : name(id));
  function summary(r: Result) {
    return r.winner === null ? 'Empate · sequências zeradas' : `${name(r.winner)} venceu · sequência ${r.run}`;
  }
  return (
    <div className="db-score">
      {latest && (
        <section className="db-winner">
          <small>DEBATE {results.length} · VOTOS POR REGRAS DE TEXTO</small>
          <b>{summary(latest)}</b>
          {latest.birth !== null && (
            <strong>
              Nasceu {name(latest.birth)}
              {g.rules.traits ? ' · ' + people[latest.birth].trait : ''}. Sequência reiniciada.
            </strong>
          )}
          {latest.support.map((v, i) => (
            <div key={i}>
              <div className="db-row">
                <b>{name(i)}</b>
                <span>
                  {v}/{g.rules.observers}
                </span>
              </div>
              <progress max={g.rules.observers} value={v} />
            </div>
          ))}
        </section>
      )}
      <h4>
        População · {people.length}/{MAX_POP}
      </h4>
      {people.length === MAX_POP && <small>Limite atingido. Não haverá novos indivíduos.</small>}
      {people.map((a) => {
        const lines = g.history.filter((h) => h.who === a.id);
        return (
          <section key={a.id}>
            <b>
              {label(a)}
              {g.rules.traits ? ' · ' + a.trait : ''}
            </b>
            <small>
              {a.parent === null ? 'Fundador' : `Descende de ${name(a.parent)}`} · {lines.length} falas · sequência{' '}
              {a.streak}/{g.rules.wins}
            </small>
            <small>
              Apoio por debate:{' '}
              {results
                .map((r) => (r.support[a.id] === undefined ? '—' : `${r.support[a.id]}/${g.rules.observers}`))
                .join(' → ') || 'aguardando'}
            </small>
            {lines.length > 0 && (
              <details>
                <summary>Posições e memória individual</summary>
                {lines.slice(-6).map((l, i) => (
                  <p key={i}>
                    {l.round} · {l.phase}: {l.posicao} ({l.confianca}%)
                  </p>
                ))}
              </details>
            )}
          </section>
        );
      })}
      <h4>Linhagens por modelo</h4>
      {[...new Set(people.map((a) => a.model))].map((model) => {
        const group = people.filter((a) => a.model === model);
        const first = group[0];
        const trend = results.map((r) => group.reduce((n, a) => n + (r.support[a.id] || 0), 0));
        return (
          <section key={model}>
            <b>
              {label(first).split(' #')[0]} · {group.length}/{people.length} cadeiras
            </b>
            <small>
              Votos: {trend.join(' → ') || '—'}
              {(trend.at(-1) ?? 0) > g.rules.observers / 2 ? ' · maioria do apoio' : ''}
            </small>
          </section>
        );
      })}
      <h4>Apuração por debate</h4>
      <p>
        Observadores externos por regras, não IAs. Cada um dá um voto à maior nota positiva. Se houver empate na nota,
        se abstém. Mais votos vence; empate no topo ou só abstenções zera as sequências. Popularidade não comprova a
        tese. Os pontos são contagens de palavras ou expressões, não indicam que o adversário mudou de opinião. Confira a síntese dele na Mesa. Uma cópia é prêmio pela sequência, não um eleitor convencido.
      </p>
      {[...results].reverse().map((r, j) => (
        <section key={j}>
          <b>
            {results.length - j} · {summary(r)}
          </b>
          <small>
            {r.population} indivíduos após a votação {r.birth !== null ? `· nasceu ${name(r.birth)}` : ''}
          </small>
          {r.votes.map((v, i) => (
            <div key={i}>
              <strong>
                {i + 1}. {vote(v)}
              </strong>
              <small>{CRITERIA[i]}</small>
              <small>{r.scores.map((s, k) => `${name(k)}: ${s[i]}`).join(' · ')}</small>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
