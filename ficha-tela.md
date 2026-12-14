# Ficha da Tela — Colônia Zero (Engine de Simulação Populacional e Agentes IA)

1. **Quem usa:** Lucas (criador do canal e operador de experimentos), uso frequente no notebook (1366×768) e em tela dividida (900×1000) ou tela cheia para gravação de vídeos.
2. **As 3 tarefas mais frequentes:**
   - No menu inicial, escolher ou montar um cenário (cooperação, economia, domínio, debate, política/escolha de líder), ajustar grupos, regras e modelos de IA (Codex, Claude, Gemini, Grok) e iniciar; depois acompanhar o palco 3D, o gráfico da métrica do cenário e os eventos (eleição, golpe, domínio, consenso).
   - Ajustar regras ou grupos ao vivo no painel lateral e ver o efeito; rodar lotes Monte Carlo para validar.
   - Rever runs no histórico e transformar uma run em vídeo (16:9 ou Shorts) com o pacote de texto do YouTube.
3. **Objeto principal:** O palco 3D interativo da ilha/terrário com os bichinhos animados e o gráfico de evolução ao vivo.
4. **O que precisa ver ao mesmo tempo:** O palco 3D vivo, os controles de reprodução (play/pause, velocidade, geração) e a distribuição populacional atual; ao editar regras ou prompts de IA, manter o palco 3D visível ao lado.
5. **Tamanho real dos dados:** 2 a 10 grupos simultâneos (até 4 famílias de IA); 20 a 200 bichinhos na arena (40–100 montinhos); histórico de até 2.000 gerações no gráfico; prompts de IA entre 200 e 2.000 caracteres; lote Monte Carlo de 20 a 200 mundos.
6. **Estado:** A simulação pode rodar em tempo real (animada) ou acelerada; edições de regras passam a valer imediatamente na próxima geração (ou ao reiniciar pelo botão único no rodapé do painel lateral).

---

## Crítica visual (prints de antes e depois)

### Rodada 1 (antes — `.checa-tela/antes/`)
- **Tarefa 1 sem rolar?** Sim, o palco ocupa 74,8% em 1366×768 e 68,0% em 900×1000, com Play/Pause e presets visíveis de imediato.
- **Onde o olho cai primeiro?** No palco 3D, porém o `LatheGeometry` do gramado estava com a ordem de perfil invertida (normais para baixo), escondendo o gramado verde e expondo a rocha interna; além disso, a câmera inicial estava próxima demais (cortando as bordas da ilha) e os tufos de grama formavam uma espiral artificial.
- **O que estava duro:** Em 900×1000, os nomes das espécies truncavam (`Bonzinh`, `Olho por`) por falta de quebra de linha nos chips `+1/+5/Editar`; e no modo Close-up, o placar de 10 rodadas centralizado encostava na borda esquerda do gráfico populacional.

### Rodada 2 (depois — `.checa-tela/depois/` e `.checa-tela/provas/`)
- **Ajustes feitos:** Invertida a ordem do perfil do `LatheGeometry` da grama e da base rochosa (normais externas corretas), afastada a câmera para enquadrar toda a ilha flutuante + nuvens, adicionados arbustos estilizados e tufos orgânicos distribuídos por hash determinístico, liberada a quebra de linha nos cartões de espécie em `≤ 1040px`, ancorado o placar Close-up à esquerda abaixo da barra de preset e incluído `favicon.svg` (zero erros no console).
- **Portão `checa_tela.py`:** `passou: true` em **1366×768** (`principal_fracao: 0.748`, `rolagem_horizontal: false`, `falhas: []`) e **900×1000** (`principal_fracao: 0.671`, `rolagem_horizontal: false`, `falhas: []`).
