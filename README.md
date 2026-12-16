# Colônia Zero

**Engine 3D interativa de simulações populacionais, teoria dos jogos e agentes de IA (LLM).**

Feita em **TypeScript**: React 19 + Three.js (cena 3D) + Vite. O proxy de IA e o gravador de vídeos rodam como plugins do Vite em Node.

Canal no YouTube: [youtube.com/@ColoniaZero](https://www.youtube.com/@ColoniaZero)

---

## Duelo de ideias

Cem moradores simulados. Dois escolhem independentemente com IA; os demais usam experiência e necessidade simuladas, não são jurados. Corpo imutável por família (Claude laranja, GPT branco, Gemini verde, Grok preto), camisa por ideia. As mesmas escolhas iniciais encerram a sessão sem duelo. Com teses opostas, cada um vê os efeitos calculados das duas propostas e o histórico. Só a renúncia explícita com adoção da outra regra e citação literal do argumento anterior encerra com vitória. Seis pares de falas sem conversão: empate, sem distribuição nem bônus. A simulação não prevê morte ou consequências clínicas.

Ao converter, distribuem-se 50 unidades entre os 100 originais (empates de prioridade resolvidos pela semente), depois nascem `Math.round(0.20 * população anterior da família vencedora)` indivíduos, incluindo na base versões da mesma família, arredondando meio para cima. Herdam modelo e tese do vencedor. Herança de memória e comportamento opcional; sem ela começam com memória nova e traço neutro. A mutação sorteada altera somente o traço.

## Cenários

Ao abrir, o **menu de configuração** (tecla `M` reabre) deixa escolher um cenário pronto ou começar do zero, editar cada grupo da população, as regras e os modelos de IA, e salvar como "meu cenário" (ou exportar/importar JSON).

| Tipo | O que simula | Métrica principal |
| --- | --- | --- |
| **Cooperação** (`food-dilemma`) | Dilema do prisioneiro repetido com comida: bonzinho, briguento, olho por olho, generoso, pavlov, rancoroso, erro e perdão, mutação | população |
| **Economia** (`economy-100`) | Todos começam com $100 e trocam; Gini e concentração do topo | riqueza |
| **Domínio** (`territory`) | Facções disputam pontos do mapa: aliança, saque ou batalha; perdedores morrem ou são assimilados; domínio ao controlar a maior parte do mapa | territórios |
| **Debate** (`/debate`) | Duelo 1 × 1 por padrão. As mesas clássicas são opcionais e não participam do duelo. | tese, distribuição e população |
| **Política** (`politics`) | Economia + governo: democracia, oligarquia, sorteio, tecnocracia, autocracia (com golpes) ou anarquia; partidos com plataforma (imposto, redistribuição, favoritismo, fiscalização) | riqueza, Gini, aprovação |
| **Sociedades** (`societies`) | Economia física com sistemas econômicos: cada sociedade tem terra, comida, bens, capital, tecnologia e gente que nasce, come e morre, organizada por um sistema parametrizável (mercado, plano central ou comuna; propriedade, imposto, piso, pesquisa, fiscalização, repressão, exército...). Fase 1 isoladas; fase 2 contato com comércio, migração, guerra, alianças, submissão e tributo. Governo por regras ou por IA | produção por pessoa, Gini, fome, tecnologia, território, poder militar, descontentamento |

**43 cenários prontos**, por categoria (cada um com descrição, duração e semente editáveis):

- **Cooperação:** Mundos 1–4 (invasão briguenta, memória e olho por olho, erro e perdão, 1.000 gerações), Pavlov vs. Hawk-Dove, Torneio do Dilema (7 estratégias, estilo Axelrod), Falcão e Pomba, Epidemia · Confiança na Quarentena, Tragédia dos Comuns.
- **Economia:** R$ 100 · troca de riqueza, Renda Básica nas Urnas, Imposto e Redistribuição, Bens Públicos com Punição.
- **Domínio:** Impérios e Federações, A Horda Invasora, Guerra Fria, Davi contra Golias, Migração · Fronteiras e Acolhida.
- **Debate:** Regular a IA?, Câmara Polarizada, Fake News vs. Checagem, Câmara de Eco.
- **Política:** Democracia dos Partidos, O Trono e o Golpe, Revolução sem Fim, Oligarquia dos Ricos, Tecnocracia vs. Populismo, Sorteio de Atenas, Tribos e Impostos.
- **Sistemas econômicos:** Três Sistemas Isolados, Três Sistemas Disputando um Vale, Quatro Sistemas · com Social-democracia, Contato sem Guerra, O Reino Feudal contra as Comunas, IA Governa cada Sistema. Pesquisa, mecanismos, fontes e simplificações em [`docs/pesquisa-sistemas-economicos.md`](docs/pesquisa-sistemas-economicos.md). Os resultados valem só para as premissas do modelo.
- **IA ao vivo:** Guerra das IAs, Tribuna das IAs, Eleição das IAs, Arena, Duelo de Modelos, IAs com Personas (celular na escola), IAs no Trono, Arena de IA Política (GPT vs Claude vs Gemini).

Qualquer grupo pode ser **agente de IA**: o modelo recebe a situação escrita pelo motor (com o vocabulário do cenário) e escolhe a jogada, o voto ou a plataforma de governo, com uma fala curta que aparece na arena.

## Mesa de debate

O site usa apenas rotas permitidas do 9Router. Desbloqueie a IA com o código do cofre (ver [deploy](deploy/README.md)). O PC também oferece Grok 4.7 Build local, sem ferramentas. Catálogo não garante disponibilidade: cada resposta precisa confirmar o modelo. Nunca se substitui uma fala por outra IA ou por regra local.

A configuração fica no aparelho. Recarregar a mesma aba permite retomar a partida enquanto a sessão e a mesa existirem. Nova mesa limpa a memória; cada indivíduo recebe até seis falas próprias de debates anteriores mais as fases públicas já encerradas da rodada atual. Cópias nascem sem lembranças. Fenótipos opcionais mudam só a abertura à persuasão, não a tese. A mutação sorteia outro fenótipo após herança (ou a partir do neutro).

A réplica tenta convencer diretamente o autor da abertura anterior na ordem circular. A síntese responde à cadeira que rebateu a própria abertura, declarando o que manteve ou reviu. Não se atribui mudança de opinião por semelhança de texto, confiança, vitória ou reprodução.

Na evolução, cada observador é uma regra de texto pública, não uma IA nem um participante. Repetir vocabulário pode pontuar mesmo numa contradição; uma paráfrase pode perder o ponto. A presença de um conectivo não prova que exista uma boa justificativa. Cada critério vota na maior nota positiva única, ou se abstém. Votos medem apoio, não verdade. O mais votado vence; empate zera sequências. Por padrão duas vitórias individuais consecutivas geram uma cópia que fala já na próxima mesa. A ordem gira, todos participam. Limites: cinco indivíduos, cinco debates e 45 chamadas por partida, além das cotas do serviço. Cenários personalizados antigos e lotes conservam o motor de bancadas. As rotas da Arena dos outros modos seguem abaixo.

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

## App de PC (Linux)

```bash
pnpm install
pnpm instalar:pc          # testes + build + instala "Colônia Zero" no menu de apps
desktop/instalar-linux.sh --voltar   # volta para a versão instalada antes
```

Abre numa janela própria (Electron do sistema, `electron43`), sem navegador e sem terminal. O servidor local (build de produção + IA + vídeos) roda dentro do app e fecha junto com a janela, inclusive o `agy`. Fica em `~/.local/share/colonia-zero/app` (versão anterior em `app.anterior`), com atalho em `~/.local/share/applications/colonia-zero.desktop` e log em `~/.local/state/colonia-zero/app.log`. Configurações e histórico ficam em `~/.config/colonia-zero`; prints em `~/Pictures/Colonia Zero`, estados salvos e exportações em `~/Documents/Colonia Zero`.

## Controles

| Tecla | Ação |
| --- | --- |
| `Espaço` | rodar / pausar |
| `→` / `Shift+→` | avançar 1 / avançar N gerações (N nas configurações) |
| `1`…`6`, `+`/`−` | velocidade 0,5× · 1× · 2× · 5× · 20× · Máx |
| `R` | reiniciar (com semente fixa, repete a mesma história) |
| `M` | menu de cenários |
| `C`, `T`, `O`, `I`, `F` | trocar câmera, vista de cima, órbita, ilha (livre), seguir o agente clicado |
| `E`, `B`, `P`, `H` | log de eventos, laboratório, print, modo gravação limpo |
| `F5` / `F9`, `Ctrl+S` / `Ctrl+O` | salvar / carregar estado (rápido ou arquivo) |
| `?` | todos os atalhos |

O botão ⚡ roda em **lote rápido** até a duração do cenário sem desenhar a cena. O estado salvo inclui o gerador aleatório: carregar continua exatamente igual a não ter parado. Configurações (qualidade gráfica, som, velocidade inicial, N, pausa no fim, modo **IA rápida**) ficam salvas. No modo IA rápida todos os grupos de IA usam um modelo rápido (padrão `cx/gpt-6-luna`, com botão de teste); respostas iguais ficam em cache no servidor enquanto o app está aberto.

## Como rodar em desenvolvimento

```bash
pnpm install
pnpm dev        # http://127.0.0.1:5178
```

```bash
pnpm test
pnpm build
```

## Arquitetura

- `src/engine/` — motor determinístico (`simulator.ts`), sociedades e sistemas econômicos (`societies.ts`, relatório de lote em `societyReport.ts`), cenários e vocabulário (`scenarios.ts`), presets (`presets.ts`), métricas por cenário (`metrics.ts`), catálogo de modelos (`aiModels.ts`), cliente de IA (`aiClient.ts`), configurações salvas (`configStore.ts`) e histórico (`runHistory.ts`).
- `src/scene/` — ilha, criaturas, bandeiras de território, púlpitos, coroa do líder e câmeras.
- `src/components/` — menu inicial (`SetupWizard`), abas do laboratório, gráfico, placar, histórico (`HistoryPanel`) e estúdio de vídeo (`VideoStudio`).
- `src/video/` — gravador com composição de overlay (`recorder.ts`) e plugin que salva os vídeos (`videoServer.ts`).
- `server/` — proxy de IA: 9Router (`aiChannels.ts`), cliente ACP para o agy (`acpClient.ts`, `agy-acp-conta.py`) e endpoints (`aiProxyPlugin.ts`).
