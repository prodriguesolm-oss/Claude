"""Orquestra o passo a passo da rotina "IMPORTAÇÕES - CMD - Precificação LIFE11".

1. Outlook: e-mail mais recente do administrador com a planilha de cotas.
2. Planilha: datas (coluna A) e cotas (coluna B) da aba "Diário".
3. CMD: lê a série, preenche as datas "nd" posteriores à última preenchida,
   salva, confirma o aviso e confere se os valores passaram a aparecer.
4. Planilha de rotinas: ✔ + última data atualizada, ou ✖ + o problema.
5. Avisa por e-mail sempre que houver problema.
"""
from __future__ import annotations

import traceback
from dataclasses import dataclass, field
from datetime import date
from typing import Callable

from .config import Config
from .planilha_precos import ler_precos
from .plano import avaliar, conferir_gravacao, montar_plano


class SemEmail(Exception):
    pass


@dataclass
class Resultado:
    hoje: date
    simulacao: bool = False
    ok: bool = False
    observacao: date | str | None = None
    problemas: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)
    detalhes: list[str] = field(default_factory=list)
    gravados: list = field(default_factory=list)
    celula: str | None = None
    erro_tecnico: bool = False

    @property
    def codigo_saida(self) -> int:
        if self.ok and not self.problemas:
            return 0
        return 2 if self.erro_tecnico else 1

    @property
    def texto_observacao(self) -> str:
        if isinstance(self.observacao, date):
            return self.observacao.strftime("%d/%m/%Y")
        return self.observacao or ""

    def relatorio(self) -> str:
        status = "✔ concluída" if self.ok and not self.problemas else "✖ NÃO concluída"
        linhas = [
            f"Rotina: IMPORTAÇÕES - CMD - Precificação LIFE11 (Administrador)",
            f"Data: {self.hoje:%d/%m/%Y}" + ("  [SIMULAÇÃO: nada foi gravado]" if self.simulacao else ""),
            f"Status: {status}",
            f"Observação: {self.texto_observacao}",
        ]
        if self.celula:
            linhas.append(f"Planilha de rotinas: {self.celula}")
        if self.problemas:
            linhas += ["", "PROBLEMAS:"] + [f"- {p}" for p in self.problemas]
        if self.avisos:
            linhas += ["", "Avisos:"] + [f"- {a}" for a in self.avisos]
        if self.detalhes:
            linhas += ["", "Detalhes:"] + [f"  {d}" for d in self.detalhes]
        return "\n".join(linhas)


def _curto(texto: str, limite: int = 180) -> str:
    texto = " ".join(str(texto).split())
    return texto if len(texto) <= limite else texto[: limite - 1] + "…"


class Agente:
    def __init__(
        self,
        cfg: Config,
        log,
        *,
        buscar_email: Callable,
        abrir_cmd: Callable,
        marcar_rotina: Callable,
        notificar: Callable,
        simular: bool = False,
        anexo_manual=None,
        caminho_log=None,
    ):
        self.cfg = cfg
        self.log = log
        self.buscar_email = buscar_email
        self.abrir_cmd = abrir_cmd
        self.marcar_rotina = marcar_rotina
        self.notificar = notificar
        self.simular = simular
        self.anexo_manual = anexo_manual
        self.caminho_log = caminho_log
        self._cmd = None

    # ------------------------------------------------------------------
    def executar(self, hoje: date) -> Resultado:
        res = Resultado(hoje=hoje, simulacao=self.simular)
        self.log.info("==== Início da rotina LIFE11 (%s)%s", hoje, " [simulação]" if self.simular else "")
        try:
            self._executar_passos(hoje, res)
        except SemEmail as e:
            res.ok, res.observacao = False, _curto(str(e))
            res.problemas.append(str(e))
        except Exception as e:  # qualquer falha técnica vira ✖ + aviso
            self.log.error("Falha: %s\n%s", e, traceback.format_exc())
            res.ok, res.erro_tecnico = False, True
            res.observacao = _curto(f"Erro do agente: {e}")
            res.problemas.append(f"Erro técnico ({type(e).__name__}): {e}")

        self._marcar_planilha(hoje, res)
        self._avisar(res)
        self.log.info("Resultado:\n%s", res.relatorio())
        self.log.info("==== Fim da rotina LIFE11 (código %d)", res.codigo_saida)
        return res

    # ------------------------------------------------------------------
    def _executar_passos(self, hoje: date, res: Resultado):
        cfg = self.cfg

        # 1) E-mail
        if self.anexo_manual:
            caminho = self.anexo_manual
            res.detalhes.append(f"Planilha informada manualmente: {caminho}")
        else:
            email = self.buscar_email()
            if email is None:
                raise SemEmail(
                    f"Nenhum e-mail de {cfg.email.remetente} com '{cfg.email.assunto_contem}' no assunto "
                    f"e planilha anexa nos últimos {cfg.email.dias_busca} dias."
                )
            caminho = email.caminho_anexo
            res.detalhes.append(
                f"E-mail: '{email.assunto}' recebido em {email.recebido_em:%d/%m/%Y %H:%M} "
                f"(anexo {email.nome_anexo})"
            )

        # 2) Planilha de preços
        pp = cfg.planilha_precos
        precos = ler_precos(caminho, pp.aba, pp.coluna_data, pp.coluna_cota)
        res.avisos += precos.avisos
        res.detalhes.append(
            f"Planilha: aba '{precos.aba}', {len(precos.valores)} cotas, "
            f"de {min(precos.valores):%d/%m/%Y} a {precos.ultima_data:%d/%m/%Y}"
        )

        # 3) CMD
        self._cmd = self.abrir_cmd()
        with self._cmd as cmd:
            cmd.abrir_serie()
            serie = cmd.ler_serie()
            if not serie:
                raise RuntimeError("Não encontrei a tabela de datas e valores na página da série no CMD.")
            plano = montar_plano(precos.valores, serie, hoje, cfg.regras)
            res.detalhes += plano.descrever()

            if plano.a_preencher and not plano.bloqueado:
                if self.simular:
                    res.detalhes.append("SIMULAÇÃO: os preços acima NÃO foram salvos no CMD.")
                else:
                    self._salvar_e_conferir(cmd, plano.a_preencher, res)

        av = avaliar(plano, cfg.regras)
        res.ok, res.observacao = av.ok, av.observacao
        res.problemas += av.problemas
        res.avisos += av.avisos

    def _salvar_e_conferir(self, cmd, itens, res: Resultado):
        """Salva e confere na própria série quais datas ficaram gravadas."""
        erro_salvar = None
        try:
            cmd.preencher_e_salvar(itens)
        except Exception as e:  # a releitura abaixo diz o que de fato foi gravado
            erro_salvar = e
            self.log.error("Problema ao salvar no CMD: %s", e)
        try:
            serie = cmd.reler_serie()
        except Exception as e:
            if erro_salvar:
                raise erro_salvar
            raise RuntimeError(f"Salvei no CMD, mas não consegui reabrir a série para conferir: {e}") from e
        gravados = [(d, v) for d, v in itens if not conferir_gravacao([(d, v)], serie)]
        faltando = [d for d, _ in itens if (d, dict(itens)[d]) not in gravados]
        res.gravados = gravados
        f = lambda ds: ", ".join(x.strftime("%d/%m") for x in ds)  # noqa: E731
        if faltando:
            motivo = f"{erro_salvar}. " if erro_salvar else ""
            raise RuntimeError(
                f"{motivo}Gravadas no CMD: {f([d for d, _ in gravados]) or 'nenhuma'}; "
                f"NÃO gravadas: {f(faltando)}"
            )
        if erro_salvar:
            res.avisos.append(f"O CMD não confirmou na tela ({erro_salvar}), mas conferi a série e todos os "
                              "valores estão gravados.")
        res.detalhes.append(f"{len(gravados)} preço(s) salvo(s) e conferido(s) no CMD.")

    # ------------------------------------------------------------------
    def _marcar_planilha(self, hoje: date, res: Resultado):
        if self.simular:
            res.detalhes.append(
                f"SIMULAÇÃO: a planilha de rotinas receberia "
                f"{'✔' if res.ok and not res.problemas else '✖'} e '{res.texto_observacao}'."
            )
            return
        if hoje.weekday() > 4:
            res.avisos.append("Fim de semana: a planilha de rotinas não foi marcada.")
            return
        ok = res.ok and not res.problemas
        try:
            res.celula = self.marcar_rotina(hoje, ok, res.observacao if res.observacao is not None else "")
        except Exception as e:
            self.log.error("Falha ao marcar a planilha de rotinas: %s\n%s", e, traceback.format_exc())
            res.erro_tecnico = True
            res.problemas.append(f"Não consegui marcar a planilha de rotinas: {e}")

    def _avisar(self, res: Resultado):
        n = self.cfg.notificacao
        if not (res.problemas or res.avisos or n.enviar_quando_ok):
            return
        if res.problemas:
            titulo = f"✖ Precificação LIFE11 NÃO concluída - {res.hoje:%d/%m/%Y}"
        elif res.avisos:
            titulo = f"⚠ Precificação LIFE11 concluída com avisos - {res.hoje:%d/%m/%Y}"
        else:
            titulo = f"✔ Precificação LIFE11 concluída - {res.hoje:%d/%m/%Y}"
        if self.simular:
            titulo = "[SIMULAÇÃO] " + titulo
            self.log.info("SIMULAÇÃO: e-mail não enviado: %s", titulo)
            return
        anexos = [self.caminho_log] if self.caminho_log else []
        anexos += [a for a in getattr(self._cmd, "arquivos_diagnostico", []) if str(a).endswith(".png")]
        try:
            self.notificar(f"{n.prefixo_assunto} {titulo}", res.relatorio(), anexos)
            self.log.info("Aviso enviado por e-mail: %s", titulo)
        except Exception as e:
            self.log.error("Não consegui enviar o e-mail de aviso: %s", e)
