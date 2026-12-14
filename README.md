# Colônia Zero

**Engine 3D interativa de simulações populacionais, teoria dos jogos e agentes de IA (LLM).**

Feita em **TypeScript**: React 19 + Three.js (cena 3D) + Vite. O proxy de IA e o gravador de vídeos rodam como plugins do Vite em Node.

Canal no YouTube: [youtube.com/@ColoniaZero](https://www.youtube.com/@ColoniaZero)

---

## Cenários

Ao abrir, o **menu de configuração** (tecla `M` reabre) deixa escolher um cenário pronto ou começar do zero, editar cada grupo da população, as regras e os modelos de IA, e salvar como "meu cenário" (ou exportar/importar JSON).

| Tipo | O que simula | Métrica principal |
| --- | --- | --- |
| **Cooperação** (`food-dilemma`) | Dilema do prisioneiro repetido com comida: bonzinho, briguento, olho por olho, generoso, pavlov, rancoroso, erro e perdão, mutação | população |
| **Economia** (`economy-100`) | Todos começam com $100 e trocam; Gini e concentração do topo | riqueza |
| **Domínio** (`territory`) | Facções disputam pontos do mapa: aliança, saque ou batalha; perdedores morrem ou são assimilados; domínio ao controlar a maior parte do mapa | territórios |
| **Debate** (`debate`) | Bancadas argumentam (dados × ataque); convicção, câmaras de eco, conversões e consenso | adeptos |
| **Política** (`politics`) | Economia + governo: democracia, oligarquia, sorteio, tecnocracia, autocracia (com golpes) ou anarquia; partidos com plataforma (imposto, redistribuição, favoritismo, fiscalização) | riqueza, Gini, aprovação |

**30 cenários prontos**, por categoria:

- **Cooperação:** Mundos 1–4 (invasão briguenta, memória e olho por olho, erro e perdão, 1.000 gerações), Pavlov vs. Hawk-Dove, Tragédia dos Comuns.
- **Economia:** R$ 100 · troca de riqueza, Renda Básica nas Urnas.
- **Domínio:** Impérios e Federações, A Horda Invasora, Guerra Fria, Davi contra Golias.
- **Debate:** Regular a IA?, Câmara Polarizada, Fake News vs. Checagem, Câmara de Eco.
- **Política:** Democracia dos Partidos, O Trono e o Golpe, Revolução sem Fim, Oligarquia dos Ricos, Tecnocracia vs. Populismo, Sorteio de Atenas, Tribos e Impostos.
- **IA ao vivo:** Guerra das IAs, Tribuna das IAs, Eleição das IAs, Arena, Duelo de Modelos, IAs com Personas (celular na escola), IAs no Trono.

Qualquer grupo pode ser **agente de IA**: o modelo recebe a situação escrita pelo motor (com o vocabulário do cenário) e escolhe a jogada, o voto ou a plataforma de governo, com uma fala curta que aparece na arena.

## Modelos de IA

| Família | Rota | Observação |
| --- | --- | --- |
| Codex (GPT) | 9Router Hostinger (`cx/*`) | padrão `cx/gpt-6-luna` |
| Claude | 9Router Hostinger (`cc/*`) | padrão `cc/claude-haiku-5-5` |
| Gemini | ACP do `agy` (`agy/*`), na conta selecionada no agyacc | `gemini/*` do roteador trava; padrão `agy/gemini-4-hydrogen-low` |
| Grok | CLI `grok` em modo headless (`grok/*`) | `xai/*` do roteador não tem credencial; padrão `grok/grok-4.7-build-fast` |

O servidor lê `NINEROUTER_HOSTINGER_BASE_URL` / `NINEROUTER_HOSTINGER_API_KEY` (e, como alternativa, o 9Router Railway por `NINE_ROUTER_BASE_URL` + `NINEROUTER_API_KEY`). As chaves nunca vão para o navegador. Situações iguais são respondidas uma vez só e até 6 situações vão numa chamada; se um modelo falhar, o grupo usa a regra local naquela jogada (a aba IA mostra quantas).

Endpoints: `GET /api/ai/status`, `POST /api/ai/decide`, `POST /api/ai/test`, `POST /api/ai/narrate`. Com IA ao vivo, a próxima geração já é pedida enquanto a atual é animada.

## Histórico de runs e vídeos

- Toda run com 2+ gerações é salva no navegador (IndexedDB) com a semente usada, então **Rodar de novo** repete a mesma história (com IA ao vivo as falas mudam): série completa, eventos (eleições, golpes, domínio, consenso), falas de IA e resumo. No **Histórico** dá para renomear, favoritar, anotar, rodar de novo, exportar JSON/CSV e copiar o **pacote YouTube** (título, descrição, capítulos e tags).
- **Roteiro com IA** (no Histórico): um modelo (padrão Claude) escreve a narração da run a partir dos dados gravados, sem inventar nada, em três estilos (documentário, empolgado, curto/Shorts). Dá para copiar, baixar legendas `.srt` e usar título, descrição e tags no pacote YouTube.
- **Fazer vídeo** a partir de uma run com roteiro liga as legendas da narração no vídeo; o estúdio passa a andar no ritmo do roteiro, então cada frase cai no evento certo (repetindo a run com a mesma semente).
- O **Lote** roda até 200 mundos com as mesmas regras e mostra o resultado do tipo de cenário: % de domínio e quando acontece (território), consenso e conversões (debate), tempo no poder e golpes (política), Gini e topo 10% (economia). Exporta JSON e CSV.
- O **Estúdio de vídeo** grava a cena 3D com overlay próprio (título, contador, legenda, mini gráfico, faixas de eventos e legendas das falas de IA) em 16:9 ou Shorts 9:16, com diretor de câmera automático. O arquivo pode ser baixado ou salvo em `~/Videos/Colonia Zero/` (convertido para MP4 com ffmpeg quando gravado em WebM).

## Como rodar

```bash
pnpm install
pnpm dev        # http://127.0.0.1:5178
```

Atalhos: `Espaço` play/pausa · `→` avança 1 passo · `R` reinicia · `H` modo limpo · `M` menu de configuração.

```bash
pnpm test
pnpm build
```

## Arquitetura

- `src/engine/` — motor determinístico (`simulator.ts`), cenários e vocabulário (`scenarios.ts`), presets (`presets.ts`), métricas por cenário (`metrics.ts`), catálogo de modelos (`aiModels.ts`), cliente de IA (`aiClient.ts`), configurações salvas (`configStore.ts`) e histórico (`runHistory.ts`).
- `src/scene/` — ilha, criaturas, bandeiras de território, púlpitos, coroa do líder e câmeras.
- `src/components/` — menu inicial (`SetupWizard`), abas do laboratório, gráfico, placar, histórico (`HistoryPanel`) e estúdio de vídeo (`VideoStudio`).
- `src/video/` — gravador com composição de overlay (`recorder.ts`) e plugin que salva os vídeos (`videoServer.ts`).
- `server/` — proxy de IA: 9Router (`aiChannels.ts`), cliente ACP para o agy (`acpClient.ts`, `agy-acp-conta.py`) e endpoints (`aiProxyPlugin.ts`).
