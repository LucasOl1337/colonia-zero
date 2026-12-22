# Sistemas econômicos e políticos: pesquisa para o cenário "Sociedades"

Este documento é a base do cenário **Sociedades** do Colônia Zero. Nele, populações com regras econômicas diferentes (capitalismo, planejamento central, anarquismo, social-democracia, feudalismo ou um sistema montado pelo usuário) se desenvolvem isoladas e depois disputam recursos.

> **Aviso de método.** Um sistema econômico real é um emaranhado de instituições, cultura, geografia, guerra e acaso. Aqui cada sistema vira **um punhado de mecanismos com parâmetros**. O resultado de uma simulação mostra o que acontece **dentro dessas premissas**. Ele não prova que um sistema é melhor no mundo real. A literatura citada mostra efeitos de verdade (incentivo, informação, escala, captura por elites, guerra), e o modelo foi feito para que cada um desses efeitos possa ser **ligado, desligado e dosado** por quem usa. Os presets são pontos de partida discutíveis, não veredito.

---

## 1. Os eixos que diferenciam os sistemas

A literatura comparada (Kornai, *The Socialist System*, 1992; Acemoglu, Johnson e Robinson, 2005) converge em poucos eixos institucionais. São eles que o motor modela:

| Eixo | Pergunta | Parâmetro no motor |
| --- | --- | --- |
| Propriedade | De quem é a renda do capital e da terra? | `privateProperty` (0 = tudo coletivo, 1 = tudo privado) |
| Incentivo | Quanto da renda do trabalho depende do que *eu* produzi? | `payForWork` (0 = cada um por necessidade, 1 = por produção) |
| Coordenação | Quem decide o que produzir (preço, plano ou assembleia)? | `allocation`: `market`, `plan` ou `commons` |
| Informação | Com que atraso e ruído quem decide enxerga a economia? | `planLag`, `infoNoise` |
| Estado fiscal | Quanto é recolhido e para onde vai? | `taxRate`, `redistribution`, `welfareFloor`, `publicInvestment`, `research`, `researchYield` |
| Hierarquia | Quem manda, e quanto a elite desvia? | `centralization`, `eliteCapture` |
| Normas | Solidariedade, sanção social, ideologia | `solidarity`, `monitoring` |
| Acumulação | Quanto se poupa e investe? Há crédito alavancado? | `investRate`, `credit` |
| Abertura | Pode emigrar? Faz comércio? | `exitFreedom`, `tradeOpenness` |
| Força | Quanto vai para o exército, e quão agressivo é o comando? | `militarism`, `aggression` |

---

## 2. Capitalismo de mercado

**Mecanismos centrais**
- **Propriedade privada do capital e renda do capital para o dono.** Quem acumula capital recebe a parte do capital no produto (no motor, cerca de 25% do produto vai para o fator capital) e reinveste. Juros compostos sobre patrimônio concentram riqueza (Piketty, *O Capital no Século XXI*, 2013, com a relação r > g). Mesmo sem diferença de talento, trocas aleatórias com apostas proporcionais concentram riqueza: é o modelo "yard-sale" de Chakraborti (2002) e Boghosian, que o Colônia Zero já usa na Economia de trocas.
- **Preços como sistema de informação.** Hayek ("The Use of Knowledge in Society", *AER*, 1945) argumenta que o conhecimento relevante é disperso e local, e que o preço condensa esse conhecimento num sinal que cada produtor consegue usar. No motor: na alocação `market`, a divisão do trabalho entre comida e bens se ajusta todo ano pelo sinal de preço, com erro pequeno.
- **Incentivo forte.** A renda do trabalho segue de perto o que cada um produziu (`payForWork` alto), o que eleva o esforço. Evidência: a reforma agrícola chinesa de 1978–84 (sistema de responsabilidade familiar) respondeu por cerca de **metade do crescimento da produção** agrícola no período, por produtividade e não por mais insumos (Lin, *AER* 82(1), 1992).
- **Concorrência e destruição criativa.** Schumpeter (1942). Lucro esperado move investimento em técnicas novas; firmas velhas morrem. No motor, a chance de inovação cresce com o retorno privado da invenção (`privateProperty × payForWork`).
- **Crédito e ciclos.** Minsky (hipótese da instabilidade financeira, 1986): estabilidade gera alavancagem, que gera fragilidade e crise. Modelos baseados em agentes como o "Schumpeter meeting Keynes" (Dosi, Fagiolo e Roventini, 2010) reproduzem ciclos endógenos a partir de investimento e crédito. No motor, o parâmetro `credit` amplia o investimento na alta, e quando o produto cai vem uma crise que destrói parte do capital.

**Custos típicos**: desigualdade crescente; pobreza sem rede de proteção (fome de quem não tem renda); ciclos de crise.

**Evidência histórica**: Coreia do Sul × Coreia do Norte como "experimento natural" (mesma cultura e geografia, renda parecida em 1945, renda per capita de ~16.100 × ~1.000 dólares em 2000, segundo Acemoglu, Johnson e Robinson, "Institutions as a Fundamental Cause of Long-Run Growth", NBER w10481, 2004). Os próprios autores lembram que é um caso extremo e único.

---

## 3. Socialismo de planejamento central (URSS, China maoísta, Cuba)

**Mecanismos centrais**
- **Propriedade estatal** do capital e da terra: a renda do capital vai para o Estado, que decide o investimento.
- **Plano e cotas.** O centro fixa metas de produção a partir de dados passados. Com o **princípio da catraca** (Weitzman, *Bell Journal of Economics*, 1980), a meta do ano seguinte sobe com o desempenho de hoje, e a empresa ganha incentivo para **esconder capacidade** e entregar só o suficiente.
- **Problema de cálculo e de informação.** Mises (1920) e Hayek (1945): sem preço de mercado para os meios de produção, o planejador não sabe o custo de oportunidade. O caso extremo: na **Grande Fome chinesa (1959–61)** a coleta de grãos foi fixada com antecedência, com base em produção passada e relatórios inflados, e **não respondeu à queda real da colheita**. As regiões mais produtivas sofreram coleta excessiva e mortalidade maior (Meng, Qian e Yared, *Review of Economic Studies* 82(4), 2015). No motor: na alocação `plan`, quem decide usa dados de `planLag` anos atrás com ruído `infoNoise`, que cresce com o tamanho da economia; a cota de coleta não se ajusta à colheita do ano.
- **Restrição orçamentária branda.** Kornai (*Kyklos*, 1986; *Economics of Shortage*, 1980): empresas estatais com prejuízo são socorridas, a fome de investimento é insaciável e a escassez fica crônica. No motor, o investimento planejado sai mesmo quando o consumo aperta (`investRate` coletivo alto), e o capital rende menos por causa da má alocação.
- **Incentivo fraco** quando a renda é dividida por igual dentro do coletivo. As equipes de produção chinesas antes de 1978 não ligavam recompensa ao esforço individual porque monitorar era difícil (Lin, 1992).

**Força real**: **mobilização**. A URSS cresceu de 5 a 6% ao ano entre 1928 e 1970, acima de quase todos os países não-OCDE, porque pôs mão de obra excedente do campo para trabalhar com capital novo. Depois desacelerou para ~2% em 1980–85, quando a mão de obra excedente acabou e o capital passou a render cada vez menos (Allen, *Farm to Factory*, 2003; Weitzman, 1970, estima elasticidade de substituição ~0,4). No motor: investimento alto acelera o crescimento enquanto há trabalho para combinar com capital; com capital abundante e pouca gente, o retorno cai (Cobb-Douglas com retorno decrescente).

**Cuba**: com o fim do subsídio soviético, o produto agrícola caiu ~40% entre 1990 e 1993. As reformas de 1993 (cooperativas UBPC que podiam ficar com o excedente acima da cota, mercados agrícolas livres) recuperaram parte da produção, mas menos da metade das UBPC era viável em 1995 (Riera e Swinnen, *AEPP*, 2016). Isso ilustra dependência externa, cota fixa e incentivo parcial.

---

## 4. Comunidades igualitárias pequenas (kibutz) e o problema da escala

Abramitzky (*The Mystery of the Kibbutz*, Princeton, 2018) mostra quatro problemas previstos pela teoria em comunidades de partilha igual: **corpo mole** (free-riding), **seleção adversa** (entram os menos produtivos), **fuga de cérebros** (saem os mais qualificados) e **pouco investimento em formação**. Todos aconteceram, mas bem menos do que a teoria ingênua prevê, porque os kibutzim:
- eram **pequenos**, com pouca privacidade, de modo que a **sanção social** funcionava;
- usavam a propriedade comum como "fiança" que encarece a saída;
- faziam triagem e período de experiência para quem entrava;
- tinham **ideologia** forte na primeira geração, que se perde nas seguintes.

Os kibutzim ricos mantinham a igualdade; os pobres, numa crise, perdiam os mais qualificados e abandonavam a partilha igual.

No motor: a solidariedade (`solidarity`) segura o esforço mesmo com `payForWork` baixo, mas **o efeito cai com o tamanho** do grupo (fator ~ 1/(1 + n/150), na escala de Dunbar). Com saída livre (`exitFreedom`) e contato com vizinhos mais ricos, os mais habilidosos emigram primeiro.

---

## 5. Anarquismo: mutualismo, ajuda mútua e comuns

**Ideias**: Proudhon (mutualismo: posse pelo uso, crédito mútuo); Kropotkin (*Ajuda Mútua*, 1902: cooperação como fator de evolução); comunismo libertário (distribuição por necessidade, sem Estado).

**Casos**
- **Espanha 1936–37 (Catalunha e Aragão).** Coletividades agrárias e industriais autogeridas. As estimativas variam muito com a fonte: as coletivizações tomaram talvez um terço da terra arável na zona republicana. Fontes anarquistas (Leval, *Collectives in the Spanish Revolution*, 1975) relatam 275 aldeias e ~141 mil famílias na Federação de Aragão e aumento de produção em vários lugares. Historiadores como Seidman (*European History Quarterly*, 2000) e Casanova (1987) apontam coerção, resistência dos pequenos proprietários e problemas de abastecimento. O experimento foi desmontado pela guerra e pelo governo republicano em 1937, o que impede comparar o desempenho a longo prazo.
- **Zapatistas (Chiapas, desde 1994)** e **Rojava (norte da Síria, desde 2012)**: cooperativas, assembleias comunais, terra comunal cedida por uso a cooperativas por períodos fixos, fundo comum alimentado por uma pequena fatia da renda das cooperativas (5% em Rojava). A documentação é sobretudo qualitativa e militante, com poucos dados de produção comparáveis.
- **Comuns de Ostrom.** *Governing the Commons* (1990): comunidades administram recursos comuns por séculos sem Estado nem privatização quando seguem **8 princípios**: fronteiras claras, regras ajustadas ao local, escolha coletiva, monitoramento, **sanções graduais**, resolução barata de conflitos, direito de se organizar e instituições aninhadas. Uma revisão de 91 estudos (Cox, Arnold e Villamayor-Tomás, *Ecology and Society*, 2010) confirma bem os princípios.
- **Punição altruísta.** Em jogos de bens públicos, sem punição a contribuição despenca para quase zero; com punição entre pares ela se mantém alta (Fehr e Gächter, *AER* 90(4), 2000). Isso dá base empírica ao mecanismo de monitoramento horizontal.

**No motor**: alocação `commons`. A decisão é local, com bom sinal em grupo pequeno e erro crescente com a escala. A distribuição é por necessidade (`payForWork` baixo) e o esforço vem da solidariedade e da sanção entre pares. O recurso comum (o solo das parcelas) **se esgota** se a extração passar da regeneração, mas o monitoramento estilo Ostrom segura a extração. Não há Estado para cobrar imposto nem desvio de elite, e por isso a capacidade de **mobilizar exército** é menor (milícia voluntária).

---

## 6. Economias mistas e social-democracia nórdica

Barth, Moene e Willumsen ("The Scandinavian model — An interpretation", *Journal of Public Economics*, 2014): **compressão salarial** por negociação centralizada aumenta o lucro esperado das técnicas novas, acelera a destruição criativa e eleva a produtividade média. O Estado de bem-estar é sobretudo **provedor de serviços** (saúde, educação, seguro), não só de transferência em dinheiro, e seu apoio político cresce com a renda e a igualdade. No motor: propriedade privada e mercado mantidos, imposto alto com piso de bem-estar (fome baixa), gasto público em educação e infraestrutura (sobe habilidade e produtividade) e `payForWork` um pouco menor que no capitalismo puro.

---

## 7. Extras: feudalismo e mercantilismo

- **Feudalismo**: terra controlada por senhores, servos presos à terra (sem saída), renda extraída como tributo (corveia e parte da colheita), proteção militar em troca. No motor: propriedade privada concentrada numa elite, captura de elite alta, sem saída livre, militarismo alto, quase nenhuma pesquisa.
- **Mercantilismo**: Estado busca saldo comercial e acumula reservas, protege a indústria e usa monopólios. No motor dá para aproximar com mercado, militarismo médio, abertura comercial baixa e investimento público alto (sistema custom).

---

## 8. Guerra, conquista e submissão

- **Lei quadrática de Lanchester** (1916): em combate com fogo concentrado, a força efetiva cresce com o **quadrado** do número de combatentes vezes a qualidade. Exércitos grandes vencem por mais do que a diferença numérica sugere.
- **Turchin** (*War and Peace and War*, 2006; Turchin et al., *PNAS*, 2013): guerra seleciona instituições capazes de ação coletiva em grande escala. Impérios crescem nas fronteiras e a coesão (*asabiya*) cai no centro. Gavrilets, Anderson e Turchin (2010) modelam comunidades que pagam **tributo** a quem as domina, se rebelam quando o senhor enfraquece e são anexadas por conquista.
- No motor: o poder militar é dado por soldados² × equipamento × tecnologia (Lanchester). O vencedor toma parcelas de fronteira; quem perde a última parcela é **submetido** e passa a pagar tributo, ou é **anexado**, e sua população passa para o vencedor. O submetido se rebela quando o senhor enfraquece.

---

## 9. Modelos de simulação de referência

| Modelo | O que mostra | O que aproveitamos |
| --- | --- | --- |
| **Sugarscape** (Epstein e Axtell, *Growing Artificial Societies*, 1996) | Desigualdade, migração, comércio e guerra emergem de regras locais; comércio bilateral com preço na média geométrica das taxas marginais de substituição aumenta a capacidade de suporte | Recursos espaciais (comida × material), metabolismo, morte por fome, ganho de comércio entre economias com vantagem comparativa |
| **Axelrod** (*The Evolution of Cooperation*, 1984) | Reciprocidade vence no dilema repetido | Já está no Colônia Zero (cenários de Cooperação) |
| **Ostrom / CPR** | Instituições locais evitam a tragédia dos comuns | Esgotamento e regeneração do solo, monitoramento |
| **Dosi et al. (K+S)** | Ciclos endógenos com inovação e crédito | Crédito alavancado e crises no mercado |
| **Gavrilets e Turchin** | Ascensão e queda de impérios, tributo e secessão | Submissão, tributo, revolta do submetido |
| **Weitzman / Allen** | Crescimento por acumulação com retorno decrescente | Produção Cobb-Douglas com terra, trabalho e capital |

---

## 10. O modelo implementado (resumo técnico)

Cada **ano**:

1. **Demografia**: cada pessoa consome 1 de comida. Abaixo disso passa fome e pode morrer; bem alimentada pode ter filho; morre de velhice.
2. **Alocação do trabalho** entre comida e bens: a fração ideal é a que cobre a comida necessária. O erro depende do mecanismo: `market` tem erro pequeno e ciclo; `plan` usa dados de `planLag` anos atrás com ruído que cresce com o tamanho; `commons` tem erro pequeno em grupo pequeno e grande em grupo grande.
3. **Esforço** = base + incentivo (`payForWork`) + monitoramento + solidariedade × fator de escala − desconto da repressão.
4. **Produção** (Cobb-Douglas): comida = A·(trabalho efetivo)^0,6·(terra fértil)^0,25·(capital)^0,15; bens = A·(trabalho efetivo)^0,6·(material)^0,15·(capital)^0,25. As parcelas de terra se desgastam com o uso e regeneram.
5. **Distribuição**: a parte do capital vai aos donos privados (`privateProperty`) ou ao tesouro comum. A renda do trabalho é parte por produção (`payForWork`) e parte igual para todos. Depois vêm imposto, desvio da elite, piso de bem-estar, transferências, investimento público, pesquisa e exército.
6. **Acumulação e inovação**: poupança privada vira capital privado; o tesouro investe em capital coletivo. A tecnologia sobe com pesquisa e com o retorno privado da invenção, e se difunde pelo comércio.
7. **Estabilidade**: o descontentamento vem de fome, desigualdade e repressão. Acima do limite há revolta, que destrói capital e derruba a elite.
8. **Contato** (a partir do ano de contato): comércio (ganho para os dois lados mais difusão de tecnologia), migração para quem vive melhor (saem primeiro os mais habilidosos), ocupação do vale neutro, guerra (Lanchester), alianças, submissão com tributo, anexação e revolta do submetido.
9. **Liderança por IA** (opcional): a cada mandato o líder de cada sociedade (GPT, Claude, Gemini, Grok...) recebe a situação e escolhe uma política: investir, redistribuir, armar, atacar, propor comércio ou aliança, abrir ou fechar fronteiras, ou manter o rumo. Sem IA, um líder de regras faz o mesmo papel.

**Simplificações assumidas** (todas mudáveis por parâmetro ou declaradas):
- Dois bens apenas (comida e bens/material); dinheiro e preços nominais não existem, só o preço relativo implícito.
- Firmas não existem como agentes; o capital privado é usado pelo mercado na média e a renda do capital volta ao dono.
- Cultura, religião, clima e epidemias ficam de fora; a geografia é a ilha (cada sociedade com sua região e um vale central rico).
- Os presets foram calibrados para mostrar os mecanismos descritos na literatura, **não** para reproduzir números históricos. Mudar um parâmetro pode inverter o resultado, e isso é parte do uso: o modelo serve para perguntar "e se...".
- Calibração de ordem de grandeza: em 150 anos a sociedade mais dinâmica multiplica a produção por pessoa por ~15–35× (a Europa Ocidental fez ~15× entre 1820 e 2000, segundo Maddison); a planificada fica em ~10×, parecido com o fator 4 da URSS em 1928–70 seguido de desaceleração (Allen).

## 11. Correções de 22/12/2026

A versão anterior fazia o comunismo ganhar a maioria das guerras por escolhas do motor, não por diferença entre os sistemas. O que mudou:

| Antes | Agora | Base |
| --- | --- | --- |
| Em guerra, sistema mais solidário e com menos propriedade privada convocava mais gente | Convocação extra igual para todos (8% da população); só o exército permanente difere | Não há base para vantagem automática de ideologia. O exército maior em tempo de paz fica: a URSS gastava 15 a 17% do PIB em defesa, os EUA cerca de 6% (OTAN, C-M(88)67, 1989) |
| Equipamento por soldado tinha teto baixo, então riqueza quase não virava força | Sem teto: força = soldados² × tecnologia × (1 + equipamento por soldado) | Lanchester, com qualidade ligada à economia |
| Pesquisa do plano rendia igual à do mercado | `researchYield` 0,5 no plano central | Produtividade soviética fraca depois de 1960 (Easterly e Fischer, 1995). O valor 0,5 é escolha do modelo |
| Emigração quase nula e nenhum regime caía | Emigração quatro vezes maior com fronteira aberta. Quem quer sair e não pode acumula revolta. Revolta com vizinho visivelmente melhor pode derrubar o regime (50%), que adota as regras desse vizinho | Cerca de um quinto da população da Alemanha Oriental saiu até 1961 (Becker, Mergele e Woessmann, 2020) |
| Imposto não custava esforço | Esforço × (1 − imposto × pagamento por produção)^0,25 | Chetty, Guren, Manoli e Weber (2011). A elasticidade usada é uma aproximação |
| Social-democracia com mais que o dobro da pesquisa do capitalismo | 0,9% contra 0,6% do produto | Ajuste do modelo: antes ela terminava 59% mais rica por pessoa |
| Vencia quem tinha mais gente | Placar geral: população, terra, produção por pessoa e bem-estar, 25 pontos cada, proporcionais ao líder. Regime que cai fica com zero | Escolha do modelo |

A queda de regime vale para qualquer sistema e acontece no máximo uma vez por sociedade.

## 12. Resultado de exemplo (semente-base 2026, 50 mundos × 150 anos, presets padrão)

| Cenário | O que apareceu |
|---|---|
| Três sistemas isolados | Capitalismo na frente no placar geral em 50/50. Produção por pessoa: 15,8, contra 4,4 do anarquismo e 3,9 do comunismo. Anarquismo com menor Gini (0,04). Comunismo com 7,4 anos de fome por mundo. |
| Três disputando o vale (contato no ano 40) | Capitalismo vence 48, comunismo 2. O regime comunista cai em 38 de 50. As comunas quase somem do mapa. |
| Quatro sistemas, com social-democracia | Capitalismo vence 35, social-democracia 14, comunismo 1. O regime comunista cai em 34 de 50. |

**Leitura honesta:** os números saem das premissas acima e várias intensidades são escolha do modelo, não medida histórica. Mude os parâmetros e o ranking muda.

---

## Fontes

- Abramitzky, R. (2018). *The Mystery of the Kibbutz: Egalitarian Principles in a Capitalist World*. Princeton University Press.
- Acemoglu, D., Johnson, S., Robinson, J. (2005). "Institutions as a Fundamental Cause of Long-Run Growth". *Handbook of Economic Growth* (NBER w10481, 2004).
- Allen, R. C. (2003). *Farm to Factory: A Reinterpretation of the Soviet Industrial Revolution*. Princeton University Press.
- Axelrod, R. (1984). *The Evolution of Cooperation*. Basic Books.
- Barth, E., Moene, K. O., Willumsen, F. (2014). "The Scandinavian model — An interpretation". *Journal of Public Economics* 117, 60–72.
- Casanova, J. (1987). "Anarchism and Revolution in the Spanish Civil War: The Case of Aragon". *European History Quarterly* 17(4).
- Becker, S. O., Mergele, L., Woessmann, L. (2020). "The Separation and Reunification of Germany: Rethinking a Natural Experiment Interpretation of the Enduring Effects of Communism". *Journal of Economic Perspectives* 34(2).
- Chetty, R., Guren, A., Manoli, D., Weber, A. (2011). "Are Micro and Macro Labor Supply Elasticities Consistent?". *AER* 101(3), 471–475.
- Easterly, W., Fischer, S. (1995). "The Soviet Economic Decline". *World Bank Economic Review* 9(3), 341–371.
- Cox, M., Arnold, G., Villamayor-Tomás, S. (2010). "A Review of Design Principles for Community-based Natural Resource Management". *Ecology and Society* 15(4): 38.
- Dosi, G., Fagiolo, G., Roventini, A. (2010). "Schumpeter meeting Keynes: A policy-friendly model of endogenous growth and business cycles". *Journal of Economic Dynamics and Control* 34(9).
- Epstein, J. M., Axtell, R. (1996). *Growing Artificial Societies: Social Science from the Bottom Up*. Brookings / MIT Press.
- Fehr, E., Gächter, S. (2000). "Cooperation and Punishment in Public Goods Experiments". *American Economic Review* 90(4), 980–994.
- Gavrilets, S., Anderson, D., Turchin, P. (2010). "Cycling in the complexity of early societies". *Cliodynamics* 1(1).
- Hayek, F. A. (1945). "The Use of Knowledge in Society". *American Economic Review* 35(4), 519–530.
- Kornai, J. (1980). *Economics of Shortage*; (1986) "The Soft Budget Constraint". *Kyklos* 39(1); (1992) *The Socialist System*.
- Kropotkin, P. (1902). *Mutual Aid: A Factor of Evolution*.
- Lanchester, F. W. (1916). *Aircraft in Warfare: The Dawn of the Fourth Arm*.
- Leval, G. (1975). *Collectives in the Spanish Revolution*. Freedom Press.
- Lin, J. Y. (1992). "Rural Reforms and Agricultural Growth in China". *American Economic Review* 82(1), 34–51.
- Meng, X., Qian, N., Yared, P. (2015). "The Institutional Causes of China's Great Famine, 1959–1961". *Review of Economic Studies* 82(4), 1568–1611.
- Minsky, H. (1986). *Stabilizing an Unstable Economy*. Yale University Press.
- Mises, L. (1920). "Die Wirtschaftsrechnung im sozialistischen Gemeinwesen" (O cálculo econômico na comunidade socialista).
- Ostrom, E. (1990). *Governing the Commons*. Cambridge University Press; (2008) "Design Principles of Robust Property Rights Institutions", Lincoln Institute.
- Piketty, T. (2013). *Le Capital au XXIe siècle*.
- Riera, O., Swinnen, J. (2016). "Cuba's Agricultural Transition and Food Security in a Global Perspective". *Applied Economic Perspectives and Policy* 38(3).
- Schumpeter, J. (1942). *Capitalism, Socialism and Democracy*.
- Seidman, M. (2000). "Agrarian Collectives during the Spanish Revolution and Civil War". *European History Quarterly* 30(2).
- Turchin, P. (2006). *War and Peace and War*; Turchin, P. et al. (2013). "War, space, and the evolution of Old World complex societies". *PNAS* 110(41).
- Weitzman, M. (1970). "Soviet Postwar Economic Growth and Capital-Labor Substitution". *AER* 60(4); (1980) "The 'Ratchet Principle' and Performance Incentives". *Bell Journal of Economics* 11(1).
