# Agentonator

Seus **locais**, **eventos**, **compromissos** e **agenda** num só lugar — feito para a tela do iPhone.

O Agentonator é um *web app instalável* (PWA): você abre uma vez no Safari, toca em
**Compartilhar → Adicionar à Tela de Início**, e ele passa a funcionar como um app. Ele abre em tela cheia,
funciona sem internet e guarda tudo no próprio iPhone.

---

## Instalar no iPhone

1. **Publique o app** (uma única vez) — veja [Publicação](#publicação) abaixo. Você vai ter um endereço como
   `https://prodriguesolm-oss.github.io/Claude/`.
2. No iPhone, abra esse endereço **no Safari**.
3. Toque em **Compartilhar** (quadrado com seta para cima) → **Adicionar à Tela de Início** → **Adicionar**.
4. Abra sempre pelo ícone **Agentonator** na Tela de Início.

> ⚠️ **Importante:** no iOS, os dados do app instalado e os do Safari ficam **separados**. Cadastre tudo pelo
> app instalado (ícone), não pela aba do Safari.

## Publicação

O app é só um conjunto de arquivos estáticos (não tem servidor nem banco de dados na nuvem). Qualquer
hospedagem estática com HTTPS serve. A mais simples é o **GitHub Pages**:

1. No GitHub, abra o repositório → **Settings** → **Pages**.
2. Em *Build and deployment → Source*, escolha **Deploy from a branch**.
3. Selecione o branch (ex.: `main`, ou o branch deste trabalho) e a pasta **`/ (root)`** → **Save**.
4. Em 1–2 minutos o endereço aparece no topo da página de Pages.

**Repositório privado:** o GitHub Pages em repositório privado exige plano pago (GitHub Pro/Team). Alternativas
gratuitas: tornar o repositório público (o código não contém dados pessoais — seus dados ficam só no iPhone),
ou arrastar a pasta do projeto para o [Netlify Drop](https://app.netlify.com/drop).

---

## O que o app faz

As abas ficam na barra de baixo (7 desde a versão 25, que cabem inteiras na tela do iPhone). Se um dia não couberem
todas, a barra desliza para os lados (um esmaecido na borda mostra que tem mais).

| Aba | Para quê |
|---|---|
| **Agenda** | A principal. Junta horários avulsos, eventos, visitas a locais e compromissos numa linha do tempo **contínua**: rolando para cima ou para baixo você passa de um dia para o outro. O alternador **Dia \| Afazeres** troca a linha do tempo pela lista de **Afazeres**: tudo o que está na agenda, dia a dia, aberta em **Hoje** (para baixo, o que vem; para cima, o que já passou). Em Afazeres entra tudo — visitas, eventos, compromissos e horários avulsos —, menos o que tiver **Não incluir em Afazeres** ligado no cadastro (ex.: dormir, trabalho). |
| **Explorar** | **Locais** e **Eventos** na mesma aba, com o alternador "Locais 77 · Eventos 12" no topo (abre em Locais). Em cada lado: busca (nome, região, sub-região e observações), vários filtros ao mesmo tempo, ordenação e ★ favorito, 👍 avaliação, ♥ Date e ✓ visitado/feito em coluna à direita de cada linha. Por padrão a lista vem separada em **Não visitados** e **Visitados**. Tocar num local abre a ficha dele (veja [Locais](#locais)). **Favoritos**: a aba própria saiu na versão 25 — use o filtro **Avaliação → ★ Favorito** (ou 👍 Gostei, 👎 Não gostei, ♥ Date), em Locais e em Eventos. Marcar ★ marca 👍 junto; 👎 tira ★ e 👍. O botão 👍 de cada linha cicla: sem avaliação → 👍 → 👎. Na atualização para a versão 22, os favoritos de até então viraram 👍 Gostei. |
| **Compromissos** | Lista da sua rotina, agrupada por frequência: **diário**, **semanal**, **mensal** ou **único**. |
| **Histórico** | Locais visitados e eventos feitos, com a foto do local; o botão **ⓘ** de cada linha mostra quando e como foi marcado (por você, automático ou importado). Um mesmo local aparece uma vez só por dia. Filtros (tipo, ★, ♥, categoria) e ordenação. Compromissos e horários avulsos não entram. |
| **Resumo** | Painel de horas: quanto tempo foi para cada tipo de programa (aventura, cultura, bares e restaurantes, outros) e para os compromissos com **Incluir no resumo** (ex.: trabalho, dormir), nos últimos 7 dias, 30 dias ou num período escolhido — em **total**, **por dia** ou **por dia útil**. Tocar num número abre a lista do que foi contado (com foto e horário) e um gráfico por dia. |
| **To do** | Tarefas em **categorias que você cria** (Livros, Cursos, Filmes…). Cada categoria é uma seção que abre e fecha tocando no nome, com um **+** para adicionar. Tarefa: título, **prazo** (opcional, com aviso de "vence hoje" / "atrasada"), observações (opcional), ★ favorita e ✓ feita. As feitas ficam guardadas em **Feitas** dentro de cada categoria (o histórico). Filtros (pendentes, feitas, favoritas, com prazo, atrasadas), busca e ordem; **⚙** muda a ordem das categorias, renomeia e exclui. **Subtarefas**: cada tarefa pode ter partes menores — **soltas** (padrão, em qualquer ordem) ou **em etapas** (cada uma só pode ser marcada depois da anterior; ↑ ↓ no cadastro mudam a ordem). Feita a última, a tarefa fica feita. |
| **Notas** | **Diário e Notas**: notas em categorias que você cria (Filosofia, Trabalho, Vida pessoal…), com título, texto, **fotos** e **áudios** (gravados na hora pelo microfone: toque para gravar, toque para parar, ouça e **Usar**; até 10 min cada). Cada nota guarda **quando foi criada** e **quando foi editada** pela última vez. Ordem por categoria, **Diário** (mês a mês, pela data de criação), editadas recentemente ou A–Z; filtros por categoria e "com fotos". Fechar a nota deslizando grava o que foi escrito; **Cancelar** pergunta antes de descartar. |

### Agenda
- **Foto do local**: visitas e eventos mostram uma miniatura da foto do local no canto do bloco (quando o local tem
  foto e o bloco não está estreito). Em Afazeres a foto aparece à direita da linha.
- **Cores pela classificação**: Aventura em verde, Cultura em amarelo, Bares e restaurantes em vermelho,
  Outros em ciano, sem classificação em cinza. Compromissos continuam azuis e horários avulsos, roxos.
- **Ir para…** (primeira opção do **+** e do toque num horário vazio): mostra as suas **regiões e sub-regiões**
  (com busca) e a duração do deslocamento (15 min a 1h30; padrão 30 min). Tocar numa delas já cria o horário
  avulso **"Ir para Floresta da Tijuca"** (ou "Ir para Leblon"…) naquele horário, marcado como *Deslocamento* —
  sem digitar nada. Se bater com outro horário, o app pergunta o que fazer, como no resto da agenda.
- **+** adiciona também **Horário avulso** (só título e hora — ex.: "Shopping Leblon, comprar roupa", sem cadastrar
  local nem compromisso), **Evento**, **Local (visita)** ou **Compromisso**. Tocar num horário vazio da linha do
  tempo já abre o menu com aquele horário.
- **Local** e **Evento** abrem uma escolha com **busca e filtros** iguais aos das abas (Aventura, Cultura, Bares,
  ♥ Date, Favoritos, Não visitados…; em eventos, "Sem data" primeiro). Escolhido, o formulário já vem com o horário.
- **Tocar num bloco** abre a ficha: adiar (+15 min, +1 h, +1 dia, +1 semana), antecipar, escolher outro horário,
  marcar como feito / "não aconteceu", cancelar só aquela vez, editar, **Terminei agora**, **Criar um Plano B**.
- **Arrastar direto na agenda** (de 15 em 15 min, sem abrir o item):
  - **segurar a borda de baixo** de um bloco (de 45 min ou mais) e arrastar muda só o **fim** (a duração) —
    ex.: o trabalho de 10–13 passa a terminar 12:00 só naquele dia;
  - **segurar o meio** do bloco seleciona e **move** (início e fim juntos);
  - o bloco selecionado ganha duas **bolinhas** (início e fim) e passa a responder na hora, sem segurar;
    tocar fora tira a seleção;
  - perto do topo ou do rodapé da tela a agenda rola sozinha.
- **↶ Desfazer / ↷ Refazer** ficam no canto esquerdo da agenda e valem para qualquer mudança (arrastar, apagar,
  Plano B, adiantar, editar…). Cada gesto é um passo. Por isso o app não mostra avisos do tipo "salvo / adiado /
  removido" — a mudança aparece na própria agenda e, se não era isso, é só tocar em ↶.
- **Plano B**: **toque 3 vezes** num bloco (ou "Criar um Plano B" na ficha) e escolha outra coisa para o mesmo
  horário — local, evento, compromisso ou horário avulso. As opções ficam **lado a lado** (Opção A, B…) sem
  aviso de sobreposição. **Deslize para a esquerda** a que você não fez: a outra vira o item normal e vai para o
  Histórico. Se o horário passar sem você escolher, as opções ficam tracejadas ("escolha a opção") e nada vai
  para o Histórico até você escolher (na ficha: "Fiz esta opção").
- **Deslizar um bloco para a esquerda** tira da agenda (dá para voltar com ↶). Se era algo **que já tinha acontecido**,
  também sai do Histórico e o app pergunta **o que você fez nesse horário** (horário avulso, local, evento ou
  compromisso) para o Histórico ficar certo. Um local que só estava "visitado" por causa dele volta a não visitado.
- **Rolagem contínua (versão 23)**: subindo além da meia-noite você entra no dia anterior; descendo, no seguinte. Na
  meia-noite, um divisor mostra o dia ("Amanhã · sexta, 25 de dezembro"), e um dia sem nada mostra "livre". A faixa de
  dias de cima e o título acompanham o dia que está passando logo abaixo do cabeçalho. Por trás, só **7 dias** ficam
  montados na tela (o atual, 3 antes e 3 depois); quando você para de rolar perto da ponta, a janela anda junto, sem
  pular. Se chegar na ponta rolando muito rápido, os botões **Dias antes de… / Dias depois de…** carregam mais 3 dias.
  Medido com o processador 4× mais lento: ~30 ms para montar a janela — não pesa.
- **Atravessar a meia-noite**: dá para arrastar um bloco para outro dia direto na linha do tempo (a tela rola
  sozinha perto da borda) — ex.: "Dormir" das 00:00 do dia 28 puxado para começar 23:00 do dia 27, ou um bar das 23:00 às 02:00.
- **Faixa de dias**: desliza para os lados com o dedo (para sempre num dia, 7 por tela; cerca de 4 meses, e anda junto
  quando chega perto da ponta). Deslizar não troca o dia — tocar num dia abre ele. O mês do topo acompanha os dias que
  aparecem; o 1º dia de cada mês tem a letra do dia da semana destacada. **Hoje** volta para hoje.
- **Deslizar para os lados fora dos blocos** (na linha do tempo) vai para o dia anterior / seguinte. Tocar no mês abre o calendário.
- **Editar um compromisso** (na aba Compromissos) só muda as ocorrências que **ainda não começaram**: as que já
  aconteceram — e a de hoje, se estiver em andamento — ficam como estavam. **Excluir** um compromisso que já
  aconteceu tira só as próximas ocorrências; o passado continua na agenda (e em Afazeres).
- **Compromissos recorrentes** (diários, semanais, mensais): alterar uma ocorrência (ex.: adiar a terapia de
  amanhã em 24 h) vale **só para aquela vez**. As outras continuam no horário de sempre, e nenhum compromisso
  duplicado é criado. Dá para "voltar ao horário de sempre" a qualquer momento.
- **Mensais** usam o dia do mês (ex.: dia 5). Dias 29–31 caem no último dia nos meses mais curtos.
- **Quando um horário bate com outro, o app pergunta** (mostrando o resultado de cada escolha):
  - **Adiar tudo o que vem depois** (só naquele dia);
  - **Só atrasar o início do próximo** — ex.: dormiu até 9:30 → a terapia vira 9:30–10:00 e o resto não muda
    (ou, no sentido contrário, "só adiantar o fim" do anterior);
  - **Colocar o novo depois** (no primeiro horário livre);
  - **Manter sobreposto** (listrado, com ⚠);
  - **Cancelar** volta como estava. Em **Ajustes** dá para fixar uma dessas respostas e não ser mais perguntado.
  - Vale também para corrigir o que já passou (ex.: às 11h, puxar o fim de "Dormir" até 9:30 encurta a terapia das 9h,
    mesmo já feita). Só fica de fora o que foi marcado como "não aconteceu".
- **Adiantar (fechar espaço)**: se você encurta algo (o trajeto previsto para 45 min levou 20), aparece no próprio
  espaço livre um botão "**↑ Adiantar** · 25 min livres", com as opções **adiantar só o próximo item** ou
  **adiantar tudo o que vem depois** naquele dia (o × some com ele). Tocar num horário vazio antes de um item
  também oferece adiantá-lo, e **Terminei agora** (na ficha de algo em andamento) encerra o item e mostra o mesmo botão.

### Locais
- **Na lista** do Explorar, cada local que você já foi mostra, sem precisar abrir: **quantas vezes foi**,
  **horas no total** e **quando foi a última** — ex.: "✓ 4 visitas · 12h · última há 2 dias". São os mesmos números
  da aba Visitas da ficha (visitas e eventos feitos no local, mais a marcação "visitado" — que conta 1 hora quando
  não há horário na agenda; aí as horas aparecem com "~", de estimadas). "Última" conta dias do calendário
  (algo de anteontem à noite é "há 2 dias", mesmo de madrugada). Locais só agendados ainda não mostram números.
- **Cadastro**: foto principal e nome no topo; **Onde** (Região e Sub-região); **Observações** (endereço, dicas… —
  entra na busca); **Categoria** em botões coloridos (tocar de novo tira); Favorito e Date. O antigo campo
  "Endereço" virou as Observações de cada local, sem perder nada.
- **Região e Sub-região** são listas com busca que **flutuam sobre o formulário** (não empurram a tela): digitar
  filtra (ex.: "floresta" → *Floresta da Tijuca*), a setinha abre a lista inteira e dá para **cadastrar uma nova**
  ali mesmo ("Cadastrar região “…”"). Sem espaço embaixo (ex.: teclado aberto), a lista abre para cima.
  - Toda sub-região é ligada a **uma ou mais regiões** (escolhidas ao cadastrá-la).
  - Sem região escolhida, a lista de sub-regiões mostra **todas** (com a região de cada uma); escolher uma preenche a
    região sozinha — se ela tiver várias, a primeira em ordem alfabética.
  - Com região escolhida, a lista mostra **só as sub-regiões dela**.
- **Ajustes → Regiões e sub-regiões**: cadastrar, renomear, excluir e mudar as regiões de cada sub-região. Excluir só
  tira a região (ou sub-região) dos locais que a usavam — o resto de cada local não muda.
- **Ficha do local** (tocar num local): no topo, a **foto grande** (deslize para ver as outras; tocar abre em tela
  cheia), com o nome, a região e as marcas por cima; ✕ e ✎ flutuam sobre a foto e, ao rolar, viram uma barra com o
  nome. Logo abaixo: ★ Favorito, ♥ Date, ✓ Já fui, Agendar e **Mapas** (Apple Maps ou Google Maps), o resumo das
  visitas (tocar leva à aba Visitas) e quatro abas que ficam presas no topo ao rolar:
  - **Sobre**: o próximo item na agenda (ou um atalho para agendar), detalhes (região, sub-região, categoria,
    visitado em, adicionado em), observações e os eventos do local;
  - **Visitas**: todas as idas ao local — visitas e eventos da agenda já feitos, mais a marcação "Já fui" —, numa
    linha do tempo separada por ano. No topo: número de visitas, horas no total, média por visita e a mais longa
    (e a primeira e a última). Uma marcação "visitado"
    no mesmo dia de uma visita da agenda não conta duas vezes; sozinha, conta como **1 hora**.
  - **Fotos**: quantas fotos quiser; a **principal** (★) é a usada na Agenda, nas listas, no Histórico e no Resumo.
    Tocar numa foto: ver, deslizar para as outras, **Definir como principal** ou excluir.
  - **Notas**: notas de visita (o que pedir, com quem foi, dicas), cada uma com a data em que foi criada (e editada).
    **Gravar áudio** cria uma nota de áudio (o que estiver escrito vai junto). As *Observações* do cadastro do local
    continuam só texto — para falar, use as Notas de visita. Áudios entram no backup; excluir a nota apaga o áudio.

### Filtros e ordenação (Locais, Eventos, escolha de local, Histórico, Afazeres, To do e Notas)
- Os filtros são **menus**: uma linha com **um botão por tipo** de filtro. Tocar no botão abre a lista daquele tipo
  **por cima** da tela (não empurra nada), onde dá para **marcar vários**; **Pronto** ou tocar fora fecha. O botão mostra
  o que está ligado (ex.: "Cultura", ou "Categoria · 2"); **Limpar** no menu tira só aquele tipo, e **Limpar** no começo
  da linha tira todos. Tipo com uma opção só (ex.: *★ Favoritas* no To do) liga e desliga direto.
  - Locais (e a escolha de local ao agendar) e Eventos: **Status** (não visitados / visitados), **Avaliação**,
    **Categoria**, **Região** e **Sub-região** (em eventos, a região é a do local do evento; "visitado" = feito).
  - Histórico: **Tipo** (locais / eventos), **Avaliação**, **Categoria**, **Região**, **Sub-região**.
  - **Avaliação** (versão 23, um menu só): **★ Favorito**, **👍 Gostei**, **👎 Não gostei** e **♥ Date**. Favorito,
    Gostei e Não gostei valem qualquer um (o favorito conta como gostei); **Date soma** com eles — *Gostei + Date* = os
    que você gostou e são date; *Favorito + Date* = os favoritos que são date; só *Date* = todos os dates.
  - Região e Sub-região só aparecem se houver regiões cadastradas; "Sem região" acha os locais que faltam preencher.
    Escolhida uma região, o menu de sub-regiões mostra só as dela.
  - Como se combinam: tipos diferentes se somam (*Cultura* + *Zona Sul* = cultura na Zona Sul); opções do mesmo tipo
    valem qualquer uma (*Cultura* + *Aventura* = as duas); em **Avaliação**, o ♥ Date soma (veja acima).
  - O número de cada opção já diz quantos sobram se você marcar ela.
- O botão **⇅** no canto de cima ordena a lista. A escolha vale enquanto o app está aberto (trocar de aba mantém);
  ao abrir o app de novo, cada lista volta à ordem padrão:
  - Locais: **padrão = Não visitados, depois Visitados**; ou nome (A–Z), adicionados recentemente / há mais tempo,
    visitados recentemente, **mais visitados** (vezes, depois horas), próximos na agenda, por categoria (escolher uma delas tira a separação);
  - Eventos: **padrão = Não visitados, depois Visitados**; ou por data (próximos, sem data, passados — a separação
    antiga), nome, adicionados recentemente / há mais tempo, feitos recentemente, por categoria;
  - Histórico: mais recentes, mais antigos, nome (A–Z), por categoria;
  - Afazeres: data do mais próximo ao mais distante, ou o contrário;
  - To do: prazo (o mais próximo primeiro), adicionadas recentemente, nome (A–Z);
  - Notas: por categoria, Diário (mês a mês), editadas recentemente, título (A–Z).

### Resumo (painel de horas)
- **Fonte**: a própria agenda. Conta o que aconteceu — visitas, eventos e compromissos feitos (ou em andamento, até
  agora). Ficam de fora: "não aconteceu", o que ainda vai acontecer, Plano B sem escolha e horários avulsos.
  Itens que atravessam a meia-noite contam as horas em cada dia.
- **Períodos**: últimos 7 dias, últimos 30 dias (os dois incluem hoje) ou **Período** (escolha as datas; o fim nunca
  passa de hoje). Os detalhes comparam com o período anterior do mesmo tamanho ("▲ 2h vs 7 dias antes").
- **Total / Por dia / Por dia útil**: por dia = total ÷ dias do período; por dia útil = horas feitas em dias úteis ÷
  número de dias úteis. Dias úteis: segunda a sexta, menos os feriados nacionais e Carnaval (seg e ter), Sexta-feira
  Santa e Corpus Christi.
- **Compromissos**: entram os que têm **Incluir no resumo** ligado no cadastro. Compromissos com o **mesmo nome**
  (sem diferenciar maiúsculas e acentos) contam juntos — ex.: um "Trabalho" semanal e um "Trabalho" único. Ligar ou
  desligar num deles vale para todos com esse nome, e o app avisa quais são antes de salvar.
- **Tela principal**: a barra **Seu tempo** (como as horas do período se dividiram entre programas, os compromissos
  do resumo e o que ficou sem registro) e duas listas — **Programas** (por categoria) e **Compromissos** — com uma
  barra e as horas de cada um. O **ⓘ** no topo explica como tudo é calculado.
- Tocar numa linha abre os detalhes: total, por dia, por dia útil, quantas vezes, a comparação com o período
  anterior, um gráfico por dia e a lista do que foi contado (como no Histórico, com a foto do local e o horário).
  Cada item aparece no dia em que **começou**; o que começou antes do período (ex.: a noite de sono que começou na
  véspera do primeiro dia) aparece no dia dele, marcado, contando só as horas dentro do período.

### Notificações
- Em qualquer item com horário (evento, visita a local, horário avulso, compromisso), toque no **sino**
  na ficha da agenda — ou ligue **Notificar antes** no formulário — e escolha a antecedência:
  na hora, 5/10/15/30 min, 1 h, 2 h, 3 h ou 1 dia. O padrão é **1 hora antes** (muda em Ajustes) e cada item
  pode ter a sua.
- O iPhone mostra o aviso ("Ópera Carmen — Começa em 1 hora — às 19:00 · Teatro Municipal") mesmo com o app fechado.
- Requer configurar uma vez um servidor gratuito na sua conta da Cloudflare: **[passo a passo](server/README.md)**.
  Ele guarda só o título e o horário dos avisos ligados.

### Conclusão automática e histórico
- Marcar um local como **visitado** (✓) — ou um evento como **feito** (✓ na aba Explorar → Eventos) — registra no histórico.
  Desmarcar um evento cuja data já passou o deixa como "não aconteceu".
- Eventos, visitas a locais e horários avulsos cujo horário **passou sem alteração** são marcados como
  **feitos** automaticamente; eventos e visitas vão também para o histórico. O local de um evento/visita
  concluído passa a constar como visitado.
- **Compromissos** (rotina: trabalho, terapia…) e **horários avulsos** aparecem como feitos na agenda, mas
  **não entram no Histórico** — ele guarda só locais e eventos.
- Se algo não aconteceu, toque nele (na agenda ou no histórico) → **Não aconteceu**.

### Aparência: Layout 2 — Prático (opcional, versão 28)
Em **Ajustes → Aparência** dá para trocar entre o **Layout 1 — Clássico** (o de sempre, padrão) e o
**Layout 2 — Prático**. Os dados são os mesmos nos dois; trocar não mexe em nada, e dá para voltar quando quiser.
O Layout 2 mantém **as mesmas 7 abas, na mesma ordem**, e as mesmas telas. Muda o que há dentro delas:
- **Agenda**: "■ Terminei" no próprio bloco que está acontecendo (e "✓ Fiz esta" na opção de Plano B que passou);
  na ficha do bloco, as ações principais no topo (Feito, +15 min, +1 dia, Trocar pelo que fiz…), e ela fecha sozinha
  quando o estado muda; no título do dia, quanto falta para o próximo ("Hoje · Trabalho em 40 min"), com ⚠ que leva
  ao bloco sobreposto; "Adiantar" direto, sem menu; pontinho laranja na faixa de dias que têm sobreposição ou Plano B
  para escolher; em Afazeres, ○ de um toque para marcar feito e "faltam 40 min" / "em 40 min".
- **Atalhos** no menu de adicionar (horário vazio, botão + e "O que você fez nesse horário?"): as regiões do "Ir
  para…", os locais mais visitados e os títulos que você repete — um toque já cria, com a duração de costume.
- **Cabeçalhos mais baixos** (2 linhas) nas listas, com **🔍** e **⚙** sempre no mesmo canto; a ordenação fica no
  começo da linha dos filtros.
- **Filtro de antes**: sem nenhum filtro ligado, o último conjunto usado naquela lista aparece como um botão lilás
  (🕘 "Não visitados · Aventura") e volta com um toque. Fica só neste aparelho, fora do backup.
- **To do**: barra de nova tarefa presa acima do teclado (categoria, título e prazo num toque: Hoje, Amanhã, Sáb,
  Próx. seg, Data…); o prazo de cada tarefa vira um botão; **Para já** (o que vence hoje ou está atrasado) e etiquetas
  "1 atrasada" / "1 vence hoje" nas categorias, mesmo fechadas.
- **Notas**: 🎙 ao lado do + grava uma **nota de voz** em 2 toques; no editor, 📷 e 🎙 ficam no alto.
- **Resumo**: cabeçalho mais baixo ("Total ⇅" alterna Total → Por dia → Por dia útil) e, em cada linha, a comparação
  com o período anterior ("▲ 3h30", "▼ 3h", "= igual").
- **Cores com significado**: roxo = em breve / filtro ligado, vermelho = agora / atrasado, laranja = aviso / vence
  hoje, lilás = "o app lembrou para você".
Se o Layout 2 não conseguir abrir num iPhone, o app volta sozinho para o Layout 1 (com um aviso) — os dados ficam intactos.

## Seus dados

- Ficam **somente no iPhone** (IndexedDB), funcionam offline e não são enviados para nenhum servidor.
- Cada alteração é gravada numa transação atômica *antes* de aparecer na tela — se algo falhar, nada fica
  pela metade e o app avisa.
- Há uma **cópia de segurança local** (sem as fotos) que restaura os dados automaticamente se o banco principal
  for perdido.
- O app pede ao iOS armazenamento **persistente** (não apagar em caso de pouco espaço). Em Ajustes aparece
  "armazenamento protegido ✓" quando o iOS concede. Apps adicionados à Tela de Início não sofrem a limpeza
  automática de 7 dias do Safari.
- Atualizações do app nunca apagam dados: o banco só ganha o que falta (testado da versão 1 para a 2 e da 17 para a 18).
- O backup inclui tudo: locais (com todas as fotos), regiões, agenda, To do e Notas (com as fotos das notas).
- **Importar lista**: Ajustes → **Importar lista** adiciona locais e eventos de um arquivo `.json` (formato
  `kind: "merge"`) sem apagar nada; itens com o mesmo nome dos que você já tem são ignorados. O arquivo também
  pode juntar locais repetidos (`mergePlaces: [{ keep, names }]`), levando eventos, visitas e histórico junto.
- **Backup**: Agenda → ⚙︎ (Ajustes) → **Exportar backup** gera um arquivo `.json` (com fotos) que você salva no
  app Arquivos / iCloud Drive. **Restaurar backup** recupera tudo — útil ao trocar de iPhone. O app lembra de
  fazer backup a cada 2 semanas.

**Limites honestos** (o que pode apagar os dados):
- Perder, trocar ou resetar o iPhone sem ter um backup — os dados não vão para a nuvem.
- Apagar o ícone do app da Tela de Início: a Apple não documenta claramente se os dados vão junto; trate como
  se fossem e exporte um backup antes.
- Usar pelo Safari em vez do ícone (os dados ficam em lugares separados).
- Mudar o endereço do app (renomear o repositório ou desligar o GitHub Pages).

---

## Desenvolvimento

Sem dependências e sem etapa de build: HTML + CSS + JavaScript (módulos ES).

```bash
python3 -m http.server 8765      # servir localmente → http://localhost:8765
npm test                         # testes da lógica da agenda (node:test)
npm run check                    # antes de publicar: importações existem e nenhum nome indefinido (ESLint)
node tests/e2e.cjs               # teste de ponta a ponta num iPhone emulado (requer Playwright)
node tests/agenda-drag.cjs       # arrastar na agenda (gestos de toque simulados)
node tests/agenda-reorg.cjs      # Plano B, deslizar, perguntar ao sobrepor, adiantar, desfazer/refazer
node tests/lists-filters.cjs     # filtros múltiplos e ordenação (Locais, escolha de local, Histórico)
node tests/explore-todos.cjs     # Explorar, Afazeres, Histórico (ⓘ), ✓ em eventos, editar compromisso, meia-noite
node tests/summary.cjs           # Resumo, "Incluir no resumo" com o mesmo nome, fotos, barra de abas
node tests/v18.cjs               # Dia | Afazeres, regiões, ficha do local (visitas, fotos, notas), To do, Notas
node tests/v19.cjs               # ficha do local redesenhada e cadastro (lista de regiões flutuante)
node tests/v20.cjs               # filtros em menus, com região e sub-região
node tests/v21.cjs               # To do: subtarefas soltas e em etapas
node tests/v22.cjs               # 👍 Gostei / 👎 Não gostei; encurtar o vizinho ao corrigir o passado
node tests/v23.cjs               # filtro Avaliação, faixa de dias e rolagem contínua, "Ir para…", áudios
node tests/v24.cjs               # idas ao local na lista (vezes, horas, última) e "Mais visitados"
node tests/v25.cjs               # sem a aba Favoritos: os favoritos pelo filtro Avaliação do Explorar
node tests/v27.cjs               # os Layouts 2 e 3 da 26 saíram: tudo volta ao Layout 1, sem mexer nos dados
node tests/v28.cjs               # Ajustes → Aparência: trocar para o Layout 2 e voltar, sem mexer nos dados
node tests/security.cjs          # segurança: backup adulterado não roda código; nenhuma requisição a outro servidor
node tests/l2-agenda.cjs         # Layout 2 — Prático: Agenda (■ Terminei, ficha, título do dia, atalhos, Adiantar)
node tests/l2-afazeres.cjs       # Layout 2: Afazeres (○ de um toque, toque duplo, busca e filtro que voltam para perto de agora)
node tests/l2-lists.cjs          # Layout 2: cabeçalhos de 2 linhas, 🔍 e ⚙, "filtro de antes"
node tests/l2-tasks-notes.cjs    # Layout 2: To do (barra de nova tarefa, prazos, Para já) e Notas (nota de voz)
node tests/l2-summary.cjs        # Layout 2: Resumo (Total ⇅, comparação com o período anterior)
node tests/sw-update.cjs         # atualização com service worker de verdade (versão nova, interrompida, offline)
```

Estrutura:

```
index.html, manifest.webmanifest, sw.js   PWA (instalação + offline + recebimento de notificações)
css/app.css                               visual estilo iOS (modo escuro)
js/schedule.js                            lógica pura: recorrência, exceções por semana, conflitos, conclusão automática
js/store.js, js/db.js                     estado, ações e persistência (IndexedDB + cópia local)
js/forms.js, js/sheets.js                 formulários, escolhas com filtros e fichas
js/conflicts.js, js/reorg.js              perguntar ao sobrepor; Plano B, tirar da agenda, adiantar, terminar agora
js/views/                                 abas (explore.js = Locais | Eventos; todos.js = Afazeres, dentro da Agenda;
                                          summary.js = Resumo; tasks.js = To do; notes.js = Diário e Notas)
js/places.js, js/placeview.js             locais: regiões, histórico de visitas (lógica) e a ficha do local
js/regions.js, js/cats.js                 campo de região/sub-região e tela Regiões; categorias do To do e das Notas
js/tasks.js                               lógica do To do e das Notas: prazos e ordenação
js/summary.js                             lógica do Resumo: horas por período, médias, dias úteis e feriados
js/push.js                                inscrição e sincronização dos avisos com o servidor
server/                                   servidor de notificações (Cloudflare Worker) — ver server/README.md
tests/                                    testes
```

Ao publicar uma nova versão, altere `VERSION` em `sw.js` **e** `APP_VERSION` em `js/version.js`. O app procura
atualização sempre que volta para a tela e reinicia sozinho quando a versão nova assume (esperando fechar
qualquer janela aberta). Em Ajustes há "Procurar atualização" e o número da versão instalada.
