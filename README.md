# Colônia Zero

**Engine 3D interativa de simulações populacionais, teoria dos jogos e agentes de IA (LLM).**

Canal oficial no YouTube: [youtube.com/@ColoniaZero](https://www.youtube.com/@ColoniaZero)

---

## O que a engine faz

A **Colônia Zero** é um laboratório visual 3D (React + TypeScript + Three.js PBR) para rodar experimentos de evolução, cooperação, economia e comportamento emergente — tanto com estratégias matemáticas clássicas quanto com **agentes controlados por modelos de IA reais** via 9Router.

### Cenários prontos (presets de 1 clique)
1. **Mundo 1 · Invasão Briguenta** — Encontros únicos sem memória (Tragédia dos Comuns).
2. **Mundo 2 · Memória & Olho por Olho** — 10 rodadas seguidas com o mesmo parceiro (*Tit for Tat*, Axelrod).
3. **Mundo 3 · Erro (5%) & Perdão** — Ruído real nas interações + estratégia *Generoso* (Nowak & Sigmund, 1992).
4. **Mundo 4 · 1.000 Gerações (Ciclos)** — Os 4 tipos com erro e mutação mostrando ciclos de paz, ingenuidade e ressurgimento de predadores.
5. **Debate Científico · Pavlov vs. Hawk-Dove** — Adiciona *Pavlov* (*Win-Stay, Lose-Shift*) e *Rancoroso* (*Grim Trigger*), além de alternar entre matriz de Dilema do Prisioneiro e *Hawk-Dove* clássico.
6. **Arena de Agentes IA (9Router)** — Agentes LLM reais com personalidade/prompt customizado decidindo cooperar ou trair, com pensamentos exibidos ao vivo na arena 3D.
7. **Economia dos R$ 100 · Troca de Riqueza** — Todos começam iguais com R$ 100 negociando entre si, com índice de Gini e concentração do Top 10% em tempo real.

### Recursos principais
- **Diorama 3D PBR procedural:** ilha flutuante com grama texturizada (albedo + normal + roughness), borda estratificada de solo/rocha, nuvens volumétricas, pães de queijo dourados, moedas metálicas e criaturinhas com textura de argila matte e acessórios por arquétipo.
- **Agentes de IA reais (sem expor chaves):** proxy local em `/api/ai/*` integrado ao **9Router** (suporte a modelos JSON e SSE, deduplicação por rodada e fallback automático).
- **Laboratório de Lote (Monte Carlo até 200×):** roda dezenas ou centenas de mundos em segundos com grade visual de vencedores e exportação em **JSON** e **CSV**.
- **Modo Gravação para YouTube:** atalho `H` oculta o painel lateral; câmera **Close** foca numa dupla com o placar das rodadas; câmera **Cinema** orbita suavemente a ilha.

---

## Como rodar

```bash
pnpm install
pnpm dev
```

Abra `http://127.0.0.1:5178`.

### Atalhos de teclado
- `Espaço` — Play / Pausar
- `→` — Avançar 1 geração
- `R` — Reiniciar mundo
- `H` — Alternar Modo Gravação limpo

### Testes & Build

```bash
pnpm test
pnpm build
```

---

## Arquitetura

- `src/engine/` — Motor determinístico (`SimulationEngine`), PRNG (`SeededRandom`), presets, Monte Carlo (`runBatchMonteCarlo`) e cliente de IA (`aiClient`).
- `src/scene/` — Texturas procedurais PBR (`textures.ts`), diorama da ilha (`island.ts`), criaturinhas expressivas (`creatureFactory.ts`) e controlador 3D (`worldController.ts`).
- `src/components/` — Gráfico de área empilhada (`PopulationChart`), placar de rodadas (`CloseupBoard`) e abas do laboratório (`SpeciesTab`, `RulesTab`, `BatchLabTab`, `AiTab`).
- `server/aiProxyPlugin.ts` — Proxy Vite para o 9Router (`/api/ai/status` e `/api/ai/decide`).
