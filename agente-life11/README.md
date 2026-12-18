# Agente LIFE11: precificação no CMD

Roda de dois jeitos: **na nuvem** (Claude Code, sem depender de computador ligado; ver
[Rodando na nuvem](#rodando-na-nuvem)) ou **num PC Windows** (Agendador de Tarefas).

Automatiza a rotina **"IMPORTAÇÕES - CMD - Precificação LIFE11 (Administrador)"**,
todo dia útil às 11:30, sem ninguém precisar abrir ou acionar nada:

1. **Outlook**: acha o e-mail mais recente do administrador ("COTA FII LIFE – data") e baixa a planilha anexa.
2. **Planilha de cotas**: lê a aba **Diário** (coluna A = data, coluna B = COTA).
3. **CMD**: entra na página da série, identifica a última data com valor, digita no campo
   **Novo Valor** os preços da planilha para as datas posteriores marcadas como `nd`, clica em
   **Salvar**, confirma o aviso *"Esta operação pode recotizar as carteiras…"*, espera a
   mensagem de sucesso e **reabre a série para conferir** que os valores ficaram gravados.
4. **Planilha de Rotinas** (aba *Rotinas Semanais*, bloco do dia da semana):
   - **✔** + a última data atualizada em *Observações*, quando deu tudo certo;
   - **✖** + o problema em *Observações*, quando algo impediu a conclusão.
5. **Aviso por e-mail** sempre que houver problema (com o log anexo).

## Quando o agente marca ✖ e avisa

| Situação | O que faz |
|---|---|
| Último preço recebido tem mais de **7 dias úteis** (feriados ANBIMA) | Grava o que houver, marca ✖ com "Atraso: último preço recebido dd/mm (N d.u.)" |
| Nenhum e-mail do administrador nos últimos 30 dias | ✖ "Nenhum e-mail de …" |
| Variação diária acima de **5%** entre cotas | **Não grava nada**, ✖ "variação de X% em dd/mm – confirmar preço" |
| Login no CMD falhou, página mudou, Salvar sem confirmação de sucesso, valor não apareceu após salvar | ✖ "Erro do agente: …" + print e HTML da tela em `dados\diagnostico` |
| Valor já gravado no CMD diferente da planilha (últimas 10 datas) | ✔, mas *Observações* e e-mail citam a divergência (o CMD **não** é alterado) |
| Não conseguiu abrir/salvar a planilha de rotinas | E-mail avisando |

Os limites ficam em `config.toml`, seção `[regras]`.

## Rodando na nuvem

Uma tarefa agendada do Claude Code abre, todo dia útil às 11:30, uma sessão na nuvem que roda
`python -m life11` no modo nuvem:

- **E-mail**: lido (e os avisos enviados) pela API Microsoft Graph, com um aplicativo registrado
  no Entra ID da empresa e restrito à caixa que recebe as planilhas.
- **CMD**: o mesmo navegador automatizado, a partir da nuvem.
- **Planilha de rotinas**: a API Graph não permite que um aplicativo edite células do Excel. Por
  isso o agente manda para a própria caixa o e-mail `[Agente LIFE11] MARCAR ROTINA dd/mm/aaaa`, e
  um fluxo do Power Automate (com a sua conta) roda o Office Script
  `scripts/office-script-marcar-rotina.ts`, que marca ✔/✖ e a observação. Como roda dentro do
  Excel Online, funciona mesmo com a planilha aberta por outras pessoas.

### 1. Pedido à TI (registro do aplicativo)

> Precisamos de um aplicativo no Microsoft Entra ID para uma automação que lê e-mails de um
> remetente específico e envia avisos a partir da caixa **&lt;caixa&gt;**:
> - Registro de aplicativo (locatário único) com **segredo do cliente** (validade de 12 a 24 meses).
> - Permissões **de aplicativo** do Microsoft Graph: **Mail.Read** e **Mail.Send**, com consentimento do administrador.
> - Acesso **restrito somente à caixa &lt;caixa&gt;** (RBAC para Aplicativos do Exchange Online ou Application Access Policy).
> - Informar o **ID do diretório (tenant)**, o **ID do aplicativo (client)** e entregar o segredo por canal seguro.

### 2. Configuração do ambiente na nuvem

Nas configurações do ambiente do Claude Code (menu do ambiente > Editar):

| O quê | Onde | Valor |
|---|---|---|
| `LIFE11__GERAL__MODO`, `LIFE11__EMAIL__REMETENTE`, `LIFE11__CMD__URL_SERIE`, `LIFE11__CMD__NAVEGADOR` | variáveis | já configuradas |
| `LIFE11__GRAPH__TENANT_ID`, `LIFE11__GRAPH__CLIENT_ID`, `LIFE11__GRAPH__CAIXA` | variáveis | dados que a TI informar e o e-mail da caixa |
| `LIFE11_CMD_USUARIO`, `LIFE11_CMD_SENHA` | variáveis (você digita) | usuário e senha do CMD |
| segredo do aplicativo | *Network secret* do host `login.microsoftonline.com`, tipo Basic | usuário = client ID, senha = segredo |

Qualquer chave do `config.toml` pode ser trocada por uma variável `LIFE11__SECAO__CHAVE`
(ex.: `LIFE11__REGRAS__LIMITE_DIAS_UTEIS=7`).

### 3. Office Script e fluxo do Power Automate

1. Abra a planilha de rotinas no Excel Online > **Automatizar > Novo script**, cole o conteúdo de
   `scripts/office-script-marcar-rotina.ts` e salve como **Marcar rotina LIFE11**.
2. No Power Automate: **Criar > Fluxo de nuvem automatizado**, gatilho **Quando um novo email
   chegar (V3)** (Office 365 Outlook): Pasta = Caixa de Entrada; **De** = o próprio e-mail da caixa;
   **Filtro de Assunto** = `[Agente LIFE11] MARCAR ROTINA`.
3. Ação **Executar script** (Excel Online (Business)): Local = site do SharePoint da planilha;
   Biblioteca e Arquivo = a planilha de rotinas; Script = *Marcar rotina LIFE11*;
   **mensagem** = *Corpo* (do gatilho).
4. (Opcional) Ação **Excluir email (V2)** com a *Id da Mensagem* do gatilho, para não acumular.
5. Teste: mande para você mesmo um e-mail com assunto `[Agente LIFE11] MARCAR ROTINA teste` e
   corpo `LIFE11|data=AAAA-MM-DD|status=OK|obs=dd/mm/aaaa|fim` (use a data de hoje) e veja a planilha.

### 4. Tarefa agendada

Criada pelo Claude Code: dias úteis às 11:30 (horário de Brasília), no ambiente do agente. Cada
execução roda `python -m life11` e avisa por e-mail quando há problema.

## Requisitos (modo local)

- Windows, com o computador ligado e o usuário logado às 11:30 (tela bloqueada não atrapalha).
  Se o PC estiver desligado no horário, a tarefa roda assim que ele for ligado.
- **Python 3.11 ou mais novo** ([python.org](https://www.python.org/downloads/): marque *Add python.exe to PATH*).
- **Outlook clássico** (o "Novo Outlook" não permite automação) e **Excel** da área de trabalho,
  logados na conta da empresa.
- Microsoft Edge (já vem no Windows).

## Instalação no PC (modo local, uma vez)

No PowerShell, dentro da pasta do projeto:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1
```

O script cria o ambiente Python, instala as dependências, cria o `config.toml` (se não houver)
e pede **usuário e senha do CMD**, que ficam no *Gerenciador de Credenciais do Windows*
(nunca em arquivo). Para trocar a senha depois: `.venv\Scripts\python -m life11 --configurar-credenciais`.

Confira o `config.toml`. O ponto que mais costuma precisar de ajuste é `[rotinas] caminho`:
abra a planilha de rotinas no Excel, vá em **Arquivo > Informações > Copiar caminho** e cole.

## Primeiro teste (recomendado, nessa ordem)

```powershell
.venv\Scripts\python -m life11 --testar-email   # achou o e-mail? leu as cotas?
.venv\Scripts\python -m life11 --inspecionar    # entrou no CMD? leu a tabela e os campos?
.venv\Scripts\python -m life11 --simular        # mostra o que faria, sem gravar nada
.venv\Scripts\python -m life11                  # roda de verdade uma vez, acompanhando
```

Para ver o navegador trabalhando, ponha `headless = false` em `[cmd]` durante os testes.
Se o `--inspecionar` não listar as datas e os campos corretamente, mande o print/HTML gerado
em `dados\diagnostico` para ajustar os seletores.

## Agendar (11:30, segunda a sexta)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\agendar_tarefa.ps1
```

Cria a tarefa **"Agente LIFE11 - Precificação CMD"** no Agendador de Tarefas. Outro horário:
`-Horario 11:45`. Para rodar agora: `Start-ScheduledTask -TaskName "Agente LIFE11 - Precificação CMD"`.
Para pausar: desative a tarefa no Agendador de Tarefas.
Quando a versão na nuvem entrar em operação, **desative esta tarefa**, para a rotina não rodar duas vezes.

## Onde ver o que aconteceu

- `dados\logs\agente_AAAA-MM-DD.log`: passo a passo de cada execução (guardados por 90 dias).
- `dados\anexos\`: as planilhas baixadas do e-mail.
- `dados\diagnostico\`: print e HTML da tela do CMD quando algo dá errado.
- Código de saída (coluna *Resultado da última execução* no Agendador): `0` ok, `1` rotina com ✖, `2` erro técnico.

## Estrutura

```
life11/agente.py           orquestra os passos
life11/plano.py            regras: o que preencher, limite de dias úteis, ✔/✖ e observação
life11/cmd_site.py         navegador (Playwright): login, leitura da tabela, preenchimento, Salvar
life11/outlook.py          modo local: busca do e-mail e avisos pelo Outlook
life11/rotinas.py          modo local: marcação da planilha de rotinas pelo Excel
life11/graph.py            modo nuvem: e-mail pela API Microsoft Graph e pedido de marcação
scripts/office-script-marcar-rotina.ts  modo nuvem: script do Excel que marca a planilha
life11/planilha_precos.py  leitura da aba Diário
life11/dias_uteis.py       calendário (feriados nacionais + Carnaval + Corpus Christi)
tests/                     testes, inclusive com uma réplica local da página do CMD
```

Testes: `python -m pytest tests`.
