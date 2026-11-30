import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
} from 'lucide-react';
import type { CompyConfig, ToastItem } from '@/src/types/compy';
import {
  ALIQUOTA_IR,
  ETAPAS,
  OBJETIVO_NF_EMPENHO,
  TIPO_FATURAMENTO_EMPENHO,
  VENC_LIMITE_DIAS,
  buscarTitulo,
  calcularStatus,
  consultarPedido,
  distribuirValores,
  escolherVersaoMaisRecente,
  etapaAtual,
  etapasConcluidas,
  executarCorrecao,
  infoComplementarPadrao,
  lerAnexo,
  limiteVencimento,
  registrar,
  salvarAnexo,
  somaValores,
  sugerirVencimentos,
  textoRespostaEmail,
  totalEsperado,
  validarVencimento,
  valorIR,
  vencimentoSolicitado,
  avisoDiaNaoUtil,
  type EmpenhoEditavel,
  type EmpenhoProtocolo,
  type EmpenhoRecord,
} from '@/src/lib/empenhos';
import { buildBulkLogJson, type BulkLogEntry } from '@/src/lib/bulkCorrecao';
import {
  downloadBoletoPdf,
  formatCpfCnpj,
  formatCurrencyBR,
  formatDateBR,
  formatDateYMD,
  openBoletoLink,
  parseValorBR,
  triggerBlobDownload,
  validateCpfCnpj,
} from '@/src/lib/compy';
import { Aviso, CopiarCampo, EmpenhoStatusPill, Secao, cls } from '@/src/components/empenhos/ui';

interface Props {
  registro: EmpenhoRecord;
  todos: EmpenhoRecord[];
  config: CompyConfig;
  operador: string;
  onChange: (r: EmpenhoRecord) => void;
  onVoltar: () => void;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
  onCopy: (text: string, label: string) => void;
}

const fmtValor = (v: number | null | undefined) => (v === null || v === undefined ? '--' : formatCurrencyBR(v));
const fmtData = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR') : '--');
const valorParaInput = (v: number | null) => (v === null ? '' : v.toFixed(2).replace('.', ','));
const docFmt = (d?: string) => (d ? formatCpfCnpj(d) : '--');

export function EmpenhoDetalhe({ registro: r, todos, config, operador, onChange, onVoltar, onNotify, onCopy }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Cópia local sempre atualizada (as chamadas ao ERP são sequenciais e salvam a cada passo).
  const atual = useRef(r);
  atual.current = r;

  const salvar = (novo: EmpenhoRecord, acao?: string, detalhe = '') => {
    const rec = acao ? registrar(novo, operador, acao, detalhe) : novo;
    atual.current = rec;
    onChange(rec);
    return rec;
  };

  useEffect(() => {
    if (!r.abertoEm) salvar({ ...r, abertoEm: new Date().toISOString() }, 'Aberto para conferência');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);

  const status = calcularStatus(r);
  const etapas = etapasConcluidas(r);
  const etapa = etapaAtual(r);
  const travado = Boolean(r.canceladoEm || r.concluidoEm);
  const faturado = Boolean(r.faturamento.confirmadoEm);
  const total = totalEsperado(r.editado, r.protocolos.length);
  const soma = somaValores(r.protocolos);
  const somaConfere = total !== null && Math.abs(soma - total) < 0.01;

  // ---------------------------------------------------------------------
  // 2. Conferência
  // ---------------------------------------------------------------------
  const [ed, setEd] = useState<EmpenhoEditavel>(r.editado);
  const [cnpjRaw, setCnpjRaw] = useState(r.editado.cnpj ? formatCpfCnpj(r.editado.cnpj) : r.original.cnpjRaw);
  const [valorRaw, setValorRaw] = useState(valorParaInput(r.editado.valorInformado));
  const [obs, setObs] = useState(r.observacoes);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const docInfo = validateCpfCnpj(cnpjRaw);
  const valorNum = valorRaw.trim() ? parseValorBR(valorRaw) : NaN;
  const erroConf: string[] = [];
  if (!docInfo.valid) erroConf.push('CPF/CNPJ de faturamento inválido.');
  if (!Number.isFinite(valorNum) || valorNum <= 0) erroConf.push('Informe o valor (maior que zero).');
  if (r.protocolos.length === 0) erroConf.push('Nenhum protocolo identificado (adicione abaixo).');

  const salvarConferencia = () => {
    if (erroConf.length > 0) return;
    const novoEd: EmpenhoEditavel = { ...ed, cnpj: docInfo.digits, valorInformado: Number(valorNum.toFixed(2)) };
    const antes = r.editado;
    const mudancas: string[] = [];
    const cmp = (rotulo: string, a: unknown, b: unknown, fmt: (x: never) => string = String) => {
      if (a !== b) mudancas.push(`${rotulo}: ${a === null || a === '' ? '--' : fmt(a as never)} → ${b === null || b === '' ? '--' : fmt(b as never)}`);
    };
    cmp('CNPJ', antes.cnpj, novoEd.cnpj, docFmt);
    cmp('Razão social', antes.razaoSocial, novoEd.razaoSocial);
    cmp('Modelo', antes.modelo, novoEd.modelo);
    cmp('Forma de pagamento', antes.formaPagamento, novoEd.formaPagamento);
    cmp('Tipo de valor', antes.modoValor, novoEd.modoValor);
    cmp('Valor', antes.valorInformado, novoEd.valorInformado, fmtValor);
    cmp('Retenção IR', antes.retencaoIR, novoEd.retencaoIR, (x: boolean) => (x ? 'Sim' : 'Não'));
    if (obs !== r.observacoes) mudancas.push('Observações internas atualizadas');

    let protocolos = r.protocolos;
    const valorMudou = antes.valorInformado !== novoEd.valorInformado || antes.modoValor !== novoEd.modoValor;
    if (valorMudou || protocolos.every((p) => p.valor === null)) {
      const dist = distribuirValores(novoEd.valorInformado, protocolos.length, novoEd.modoValor);
      protocolos = protocolos.map((p, i) => ({ ...p, valor: dist[i] ?? null }));
    }
    if (valorMudou || antes.cnpj !== novoEd.cnpj) {
      // Dados de faturamento mudaram: correções anteriores precisam ser refeitas.
      protocolos = protocolos.map((p) => ({ ...p, correcao: undefined }));
    }
    salvar(
      { ...r, editado: novoEd, observacoes: obs, protocolos, conferidoEm: r.conferidoEm ?? new Date().toISOString() },
      r.conferidoEm ? 'Conferência atualizada' : 'Conferência confirmada',
      mudancas.join(' · ') || 'Dados do e-mail confirmados sem alteração'
    );
    onNotify('Conferência salva.', 'success');
  };

  const verAnexo = async () => {
    try {
      const blob = await lerAnexo(r.id);
      if (!blob) {
        onNotify('Documento não encontrado neste navegador. Anexe novamente.', 'warning');
        return;
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch {
      onNotify('Não foi possível abrir o documento.', 'danger');
    }
  };

  const trocarAnexo = async (file: File | null) => {
    if (!file) return;
    try {
      await salvarAnexo(r.id, file);
      salvar({ ...r, anexo: { nome: file.name, tipo: file.type, tamanho: file.size } }, 'Documento anexado', file.name);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
    } catch {
      onNotify('Não foi possível guardar o documento.', 'danger');
    }
  };

  // ---------------------------------------------------------------------
  // 3. Protocolos (consulta e versão definitiva)
  // ---------------------------------------------------------------------
  const [novaVersao, setNovaVersao] = useState<Record<number, string>>({});
  const [novoProtocolo, setNovoProtocolo] = useState('');

  const setProt = (i: number, patch: Partial<EmpenhoProtocolo>, acao?: string, detalhe = '') => {
    const base = atual.current;
    const protocolos = base.protocolos.map((p, idx) => (idx === i ? { ...p, ...patch } : p));
    return salvar({ ...base, protocolos }, acao, detalhe);
  };

  const definirUtilizado = (i: number, xPed: string) => {
    const x = xPed.trim().toUpperCase();
    const p = atual.current.protocolos[i];
    if (!x || x === p.utilizado) return;
    const base = atual.current;
    const padraoAntigo = infoComplementarPadrao(base.original.oc, base.protocolos.map((q) => q.utilizado));
    const rec = setProt(i, { utilizado: x, consulta: undefined, correcao: undefined, titulo: undefined }, 'Protocolo utilizado alterado', `${p.original}: ${p.utilizado} → ${x}`);
    // Se o texto ainda é o padrão gerado, acompanha o protocolo efetivamente utilizado.
    if (base.infoComplementar === padraoAntigo) {
      salvar({ ...rec, infoComplementar: infoComplementarPadrao(rec.original.oc, rec.protocolos.map((q) => q.utilizado)) });
    }
  };

  const consultar = async (i: number) => {
    const p = atual.current.protocolos[i];
    setBusy(`consulta-${i}`);
    try {
      const c = await consultarPedido(config, p.utilizado);
      setProt(i, { consulta: c }, 'Consulta no ERP (ws.Pedido)', `${p.utilizado}: ${c.ok ? `vTot ${fmtValor(c.vTot)} · doc ${docFmt(c.doc)}` : c.msg}`);
    } finally {
      setBusy(null);
    }
  };

  const consultarTodos = async () => {
    for (let i = 0; i < atual.current.protocolos.length; i++) {
      // eslint-disable-next-line no-await-in-loop
      await consultar(i);
    }
  };

  const consultarVersao = async (i: number, xPedRaw: string) => {
    const xPed = xPedRaw.trim().toUpperCase();
    if (!xPed) return;
    setBusy(`versao-${i}`);
    try {
      const c = await consultarPedido(config, xPed);
      const p = atual.current.protocolos[i];
      const candidatos = [
        ...p.candidatos.filter((x) => x.xPed !== xPed),
        { xPed, dEmi: c.dEmi ?? null, vTot: c.vTot ?? null, ok: c.ok, msg: c.msg },
      ];
      setProt(i, { candidatos }, 'Versão do protocolo consultada', `${xPed}: ${c.ok ? `emissão ${c.dEmi ?? '?'}` : c.msg}`);
      setNovaVersao((m) => ({ ...m, [i]: '' }));
    } finally {
      setBusy(null);
    }
  };

  const alternarRenovacao = async (i: number, ativo: boolean) => {
    setProt(i, { renovacaoCD: ativo }, ativo ? 'Marcado como renovação do CD' : 'Desmarcado renovação do CD', r.protocolos[i].original);
    if (ativo && !atual.current.protocolos[i].candidatos.some((c) => c.xPed === atual.current.protocolos[i].original)) {
      await consultarVersao(i, atual.current.protocolos[i].original);
    }
  };

  const definirValorProtocolo = (i: number, raw: string) => {
    const v = raw.trim() ? parseValorBR(raw) : NaN;
    const p = atual.current.protocolos[i];
    const novo = Number.isFinite(v) && v > 0 ? Number(v.toFixed(2)) : null;
    if (novo === p.valor) return;
    setProt(i, { valor: novo, correcao: undefined }, 'Valor do protocolo alterado', `${p.utilizado}: ${fmtValor(p.valor)} → ${fmtValor(novo)}`);
  };

  const adicionarProtocolo = () => {
    const x = novoProtocolo.trim().toUpperCase();
    if (!x || r.protocolos.some((p) => p.utilizado === x || p.original === x)) return;
    salvar(
      { ...r, protocolos: [...r.protocolos, { original: x, utilizado: x, renovacaoCD: false, candidatos: [], valor: null }] },
      'Protocolo adicionado manualmente',
      x
    );
    setNovoProtocolo('');
  };

  const removerProtocolo = (i: number) => {
    const p = r.protocolos[i];
    if (!window.confirm(`Remover o protocolo ${p.utilizado} deste empenho?`)) return;
    salvar({ ...r, protocolos: r.protocolos.filter((_, idx) => idx !== i) }, 'Protocolo removido', p.utilizado);
  };

  const redistribuir = () => {
    const dist = distribuirValores(r.editado.valorInformado, r.protocolos.length, r.editado.modoValor);
    salvar(
      { ...r, protocolos: r.protocolos.map((p, i) => ({ ...p, valor: dist[i] ?? null, correcao: undefined })) },
      'Valores redistribuídos',
      dist.map((v) => fmtValor(v)).join(' / ')
    );
  };

  // ---------------------------------------------------------------------
  // 4. Correção (reaproveita a Correção de Pedidos em Massa)
  // ---------------------------------------------------------------------
  const [selCorrecao, setSelCorrecao] = useState<Record<string, { valor?: boolean; doc?: boolean }>>({});
  const [confirmaCorrecao, setConfirmaCorrecao] = useState(false);
  const [logCorrecao, setLogCorrecao] = useState<{ batchId: string; entries: BulkLogEntry[] } | null>(null);

  const planos = r.protocolos.map((p) => {
    const vTot = p.consulta?.vTot ?? null;
    const precisaValor = p.valor !== null && (vTot === null || Math.abs(vTot - p.valor) > 0.005);
    const precisaDoc = Boolean(r.editado.cnpj) && p.consulta?.doc !== r.editado.cnpj;
    const sel = selCorrecao[p.utilizado] ?? {};
    return {
      p,
      precisaValor,
      precisaDoc,
      valor: sel.valor ?? precisaValor,
      doc: sel.doc ?? precisaDoc,
      pronto: Boolean(p.consulta?.ok),
    };
  });
  const aExecutar = planos.filter((x) => x.pronto && !(x.p.correcao?.status === 'sucesso') && (x.valor || x.doc));

  const executar = async () => {
    if (!confirmaCorrecao || aExecutar.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy('correcao');
    try {
      const itens = aExecutar.map((x) => ({
        xPed: x.p.utilizado,
        valor: x.valor ? x.p.valor : null,
        doc: x.doc ? atual.current.editado.cnpj : null,
      }));
      const out = await executarCorrecao(config, itens, controller.signal);
      setLogCorrecao({ batchId: out.batchId, entries: out.entries });
      for (const res of out.results) {
        const i = atual.current.protocolos.findIndex((p) => p.utilizado === res.xPed);
        if (i < 0) continue;
        const item = itens.find((it) => it.xPed === res.xPed);
        let st = res.status;
        let msg = res.message;
        let conferido: string | undefined;
        let consulta = atual.current.protocolos[i].consulta;
        if (st === 'sucesso') {
          // Só considera concluído depois de conferir no ERP.
          // eslint-disable-next-line no-await-in-loop
          const c = await consultarPedido(config, res.xPed, controller.signal);
          consulta = c;
          if (!c.ok) {
            st = 'parcial';
            msg += ` · Conferência falhou: ${c.msg}`;
          } else if (item?.valor !== null && item?.valor !== undefined && (c.vTot === null || c.vTot === undefined || Math.abs(c.vTot - item.valor) > 0.005)) {
            st = 'erro';
            msg += ` · ERP retornou vTot ${fmtValor(c.vTot)} (esperado ${fmtValor(item.valor)})`;
          } else if (item?.doc && c.doc && c.doc !== item.doc) {
            st = 'parcial';
            msg += ` · Documento conferido no ERP: ${docFmt(c.doc)}`;
          } else {
            conferido = `vTot ${fmtValor(c.vTot)} · doc ${docFmt(c.doc)}`;
          }
        }
        setProt(i, { consulta, correcao: { em: new Date().toISOString(), status: st, msg, conferido } }, 'Correção do pedido', `${res.xPed}: ${st} · ${msg}`);
      }
      setConfirmaCorrecao(false);
      const ok = out.results.filter((x) => x.status === 'sucesso').length;
      onNotify(`Correção: ${ok} de ${out.results.length} pedido(s) aplicados.${out.interrompido ? ' Interrompido.' : ''}`, ok === out.results.length ? 'success' : 'warning');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Falha na correção.', 'danger');
    } finally {
      setBusy(null);
      abortRef.current = null;
    }
  };

  const dispensar = (i: number) => {
    const p = r.protocolos[i];
    setProt(i, { correcao: { em: new Date().toISOString(), status: 'dispensada', msg: 'Dados do ERP já conferem' } }, 'Correção dispensada', `${p.utilizado}: vTot ${fmtValor(p.consulta?.vTot)} · doc ${docFmt(p.consulta?.doc)}`);
  };

  // ---------------------------------------------------------------------
  // 5. Vencimento
  // ---------------------------------------------------------------------
  const sugestoes = useMemo(() => sugerirVencimentos(), []);
  const solicitado = vencimentoSolicitado(r.original);
  const erroSolicitado = solicitado ? validarVencimento(solicitado) : null;
  const erroVenc = validarVencimento(r.vencimentoYmd);
  const [vencManual, setVencManual] = useState(r.vencimentoYmd ?? '');
  const erroManual = vencManual ? validarVencimento(vencManual) : null;

  const definirVencimento = (ymd: string, origem: string) => {
    if (validarVencimento(ymd) !== null) return;
    setVencManual(ymd);
    salvar({ ...r, vencimentoYmd: ymd }, 'Vencimento definido', `${formatDateBR(ymd)} (${origem})`);
  };

  // ---------------------------------------------------------------------
  // 6. Informações complementares
  // ---------------------------------------------------------------------
  const [info, setInfo] = useState(r.infoComplementar);
  useEffect(() => setInfo(r.infoComplementar), [r.infoComplementar]);
  const salvarInfo = (txt: string) => {
    if (txt === r.infoComplementar) return;
    salvar({ ...r, infoComplementar: txt }, 'Informações complementares alteradas', txt);
  };
  const infoPadrao = infoComplementarPadrao(r.original.oc, r.protocolos.map((p) => p.utilizado));

  // ---------------------------------------------------------------------
  // 7. Faturamento agrupado (executado no ERP pelo operador)
  // ---------------------------------------------------------------------
  const [numeroNF, setNumeroNF] = useState(r.faturamento.numeroNF ?? '');
  const [confirmaFat, setConfirmaFat] = useState(false);
  const [titulosExistentes, setTitulosExistentes] = useState<Record<string, string> | null>(null);

  const bloqueiosFat: string[] = [];
  if (!r.conferidoEm) bloqueiosFat.push('Confirme a conferência (etapa 2).');
  if (!etapas[2]) bloqueiosFat.push('Consulte todos os protocolos no ERP (etapa 3).');
  if (!etapas[3]) bloqueiosFat.push('Corrija ou dispense a correção de todos os pedidos (etapa 4).');
  if (!somaConfere) bloqueiosFat.push(`Soma dos protocolos (${fmtValor(soma)}) diferente do valor do empenho (${fmtValor(total)}).`);
  if (erroVenc) bloqueiosFat.push(`Vencimento: ${erroVenc}`);
  if (!r.infoComplementar.trim()) bloqueiosFat.push('Preencha as informações complementares (etapa 6).');
  const docsDivergentes = r.protocolos.filter((p) => p.consulta?.ok && p.consulta.doc && p.consulta.doc !== r.editado.cnpj);
  if (docsDivergentes.length > 0) {
    bloqueiosFat.push(
      `Dados de faturamento incompatíveis para agrupar: ${docsDivergentes.map((p) => `${p.utilizado} (${docFmt(p.consulta?.doc)})`).join(', ')} ≠ ${docFmt(r.editado.cnpj)}.`
    );
  }
  const duplicadosOC = todos.filter(
    (x) => x.id !== r.id && !x.canceladoEm && x.faturamento.confirmadoEm && x.original.oc && x.original.oc === r.original.oc
  );

  const verificarTitulos = async () => {
    setBusy('verificar');
    const out: Record<string, string> = {};
    try {
      for (const p of atual.current.protocolos) {
        // eslint-disable-next-line no-await-in-loop
        const t = await buscarTitulo(config, p.utilizado, atual.current.editado.cnpj);
        out[p.utilizado] = t.ok ? `Já existe título${t.valor ? ` de ${fmtValor(t.valor)}` : ''}` : t.msg;
      }
      setTitulosExistentes(out);
      salvar(atual.current, 'Verificação de títulos antes do faturamento', Object.entries(out).map(([k, v]) => `${k}: ${v}`).join(' · '));
    } finally {
      setBusy(null);
    }
  };

  const registrarFaturamento = () => {
    if (!confirmaFat || bloqueiosFat.length > 0) return;
    salvar(
      { ...r, faturamento: { confirmadoEm: new Date().toISOString(), numeroNF: numeroNF.trim() || undefined } },
      'Faturamento agrupado registrado',
      `NF ${numeroNF.trim() || 'não informada'} · ${r.protocolos.map((p) => p.utilizado).join(', ')} · ${fmtValor(total)} · venc. ${formatDateBR(r.vencimentoYmd ?? '')}`
    );
    setConfirmaFat(false);
  };

  const desfazerFaturamento = () => {
    if (!window.confirm('Desfazer o registro de faturamento? Use apenas se o faturamento não foi concluído no ERP.')) return;
    salvar({ ...r, faturamento: {} }, 'Registro de faturamento desfeito', r.faturamento.numeroNF ?? '');
  };

  // ---------------------------------------------------------------------
  // 8. Boleto (ws.Titulo, mesma consulta da emissão de títulos)
  // ---------------------------------------------------------------------
  const [obsBoleto, setObsBoleto] = useState('');
  const buscarBoleto = async (i: number) => {
    const p = atual.current.protocolos[i];
    setBusy(`titulo-${i}`);
    try {
      const t = await buscarTitulo(config, p.utilizado, atual.current.editado.cnpj);
      const aviso = t.ok && t.valor !== null && t.valor !== undefined && total !== null && Math.abs(t.valor - total) > 0.01 && Math.abs(t.valor - (p.valor ?? 0)) > 0.01
        ? ` · valor do título ${fmtValor(t.valor)} difere do empenho`
        : '';
      setProt(i, { titulo: { ...t, msg: t.msg + aviso } }, 'Consulta de título (ws.Titulo)', `${p.utilizado}: ${t.msg}${aviso}${t.boletoLink ? ' · link obtido' : ''}`);
    } finally {
      setBusy(null);
    }
  };

  const boletoManual = () => {
    if (!obsBoleto.trim()) return;
    salvar({ ...r, boletoManual: { em: new Date().toISOString(), obs: obsBoleto.trim() } }, 'Boleto registrado manualmente', obsBoleto.trim());
    setObsBoleto('');
  };

  // ---------------------------------------------------------------------
  // 9. Finalização / cancelamento
  // ---------------------------------------------------------------------
  const concluir = () => {
    if (!etapas[6] || !etapas[7]) return;
    salvar({ ...r, concluidoEm: new Date().toISOString() }, 'Empenho concluído');
    onNotify(`Empenho OC ${r.original.oc} concluído.`, 'success');
  };
  const cancelar = () => {
    const motivo = window.prompt('Motivo do cancelamento:');
    if (motivo === null) return;
    salvar({ ...r, canceladoEm: new Date().toISOString() }, 'Empenho cancelado', motivo);
  };
  const reabrir = () => {
    salvar({ ...r, canceladoEm: undefined, concluidoEm: undefined }, 'Empenho reaberto');
  };
  const exportar = () => {
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, `empenho-${r.original.oc || r.id}.json`);
  };

  const disabledErp = Boolean(busy) || travado;

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <section className={cls.card}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onVoltar} className={cls.btnSecondary}>
              <ArrowLeft className="h-3.5 w-3.5" /> Empenhos
            </button>
            <div>
              <h2 className={cls.title}>
                OC {r.original.oc || '--'} · {r.editado.razaoSocial || 'sem razão social'}
              </h2>
              <p className={cls.subtitle}>
                Recebido em {formatDateBR(r.recebidoEm)}
                {r.solicitante ? ` · ${r.solicitante}` : ''} · {r.protocolos.length} protocolo(s) · {fmtValor(total)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <EmpenhoStatusPill status={status} />
            <button type="button" className={cls.btnSecondary} onClick={exportar}>
              <Download className="h-3.5 w-3.5" /> Exportar
            </button>
            {travado ? (
              <button type="button" className={cls.btnSecondary} onClick={reabrir}>
                <RotateCcw className="h-3.5 w-3.5" /> Reabrir
              </button>
            ) : (
              <button type="button" className={cls.btnDanger} onClick={cancelar}>
                <Ban className="h-3.5 w-3.5" /> Cancelar
              </button>
            )}
          </div>
        </div>
        <ol className="flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 px-6 py-3">
          {ETAPAS.map((nome, i) => (
            <li key={nome}>
              <a
                href={`#etapa-${i + 1}`}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  etapas[i]
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : i === etapa && !travado
                      ? 'border-[#0057B8] bg-[#0057B8]/10 text-[#0057B8] dark:border-[#2563EB] dark:text-[#93C5FD]'
                      : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                {i + 1}. {nome}
              </a>
            </li>
          ))}
        </ol>
      </section>

      {/* 1 + 2. Recebimento e conferência */}
      <Secao
        id="etapa-2"
        numero={2}
        titulo="Conferência das informações"
        descricao="Os dados originais do e-mail ficam preservados; edite à direita e confirme."
        concluida={etapas[1]}
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div id="etapa-1" className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Original do e-mail (somente leitura)</div>
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 text-xs">
              {(
                [
                  ['Assunto', r.original.assunto],
                  ['OC / Empenho', r.original.oc],
                  ['Protocolos', r.original.protocolos.join(', ')],
                  ['Modelo', r.original.modelo],
                  ['Forma de pagamento', r.original.formaPagamento],
                  ['Valor', r.original.valorRaw ? `${r.original.valorRaw} (${r.original.modoValor})` : ''],
                  ['Vencimento', r.original.vencimentoRaw],
                  ['CNPJ', r.original.cnpjRaw],
                  ['Razão social', r.original.razaoSocial],
                  ['Retenção IR 4,80%', r.original.retencaoIR === null ? '' : r.original.retencaoIR ? 'Sim' : 'Não'],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-semibold text-slate-500 dark:text-slate-400">{k}</dt>
                  <dd className={v ? 'text-[#1E293B] dark:text-[#F8FAFC] break-words' : 'text-amber-700 dark:text-amber-300'}>
                    {v || 'não encontrado'}
                  </dd>
                </div>
              ))}
            </dl>
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300">Texto completo do e-mail</summary>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-slate-900/60 p-3 font-mono text-[11px]">
                {r.origemTexto}
              </pre>
            </details>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Documento: {r.anexo ? `${r.anexo.nome} (${Math.round(r.anexo.tamanho / 1024)} KB)` : 'não anexado'}
              </span>
              {r.anexo && (
                <button type="button" className={cls.btnSecondary} onClick={verAnexo}>
                  <Eye className="h-3.5 w-3.5" /> Visualizar
                </button>
              )}
              <label className={cls.btnSecondary}>
                {r.anexo ? 'Substituir' : 'Anexar'}
                <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => trocarAnexo(e.target.files?.[0] ?? null)} />
              </label>
              {previewUrl && (
                <a href={previewUrl} target="_blank" rel="noreferrer" className={cls.btnSecondary}>
                  <ExternalLink className="h-3.5 w-3.5" /> Nova aba
                </a>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Dados para o faturamento</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={cls.label}>CNPJ de faturamento</label>
                <input className={cls.input} value={cnpjRaw} disabled={travado || faturado} onChange={(e) => setCnpjRaw(e.target.value)} />
                {!docInfo.valid && cnpjRaw && <p className="mt-1 text-[11px] text-red-600">{docInfo.error ?? 'Documento inválido'}</p>}
              </div>
              <div>
                <label className={cls.label}>Razão social</label>
                <input className={cls.input} value={ed.razaoSocial} disabled={travado || faturado} onChange={(e) => setEd({ ...ed, razaoSocial: e.target.value })} />
              </div>
              <div>
                <label className={cls.label}>Valor</label>
                <input className={cls.input} value={valorRaw} disabled={travado || faturado} onChange={(e) => setValorRaw(e.target.value)} placeholder="420,00" />
              </div>
              <div>
                <label className={cls.label}>O valor do documento é</label>
                <select className={cls.input} value={ed.modoValor} disabled={travado || faturado} onChange={(e) => setEd({ ...ed, modoValor: e.target.value as EmpenhoEditavel['modoValor'] })}>
                  <option value="total">Total da OC (dividir igualmente)</option>
                  <option value="unitario">Valor unitário por protocolo</option>
                </select>
              </div>
              <div>
                <label className={cls.label}>Modelo do certificado</label>
                <input className={cls.input} value={ed.modelo} disabled={travado} onChange={(e) => setEd({ ...ed, modelo: e.target.value })} />
              </div>
              <div>
                <label className={cls.label}>Forma de pagamento</label>
                <input className={cls.input} value={ed.formaPagamento} disabled={travado} onChange={(e) => setEd({ ...ed, formaPagamento: e.target.value })} />
              </div>
              <div>
                <label className={cls.label}>Retenção de IR 4,80%</label>
                <select
                  className={cls.input}
                  disabled={travado || faturado}
                  value={ed.retencaoIR === null ? '' : ed.retencaoIR ? 'sim' : 'nao'}
                  onChange={(e) => setEd({ ...ed, retencaoIR: e.target.value === '' ? null : e.target.value === 'sim' })}
                >
                  <option value="">Não informado</option>
                  <option value="sim">Sim</option>
                  <option value="nao">Não</option>
                </select>
              </div>
              <div>
                <label className={cls.label}>Tipo de faturamento</label>
                <input className={cls.input} value={TIPO_FATURAMENTO_EMPENHO} disabled />
              </div>
              <div className="sm:col-span-2">
                <label className={cls.label}>Observações internas</label>
                <textarea className={cls.input} rows={2} value={obs} disabled={travado} onChange={(e) => setObs(e.target.value)} />
              </div>
            </div>
            {erroConf.length > 0 && <Aviso tipo="erro">{erroConf.join(' ')}</Aviso>}
            {ed.formaPagamento && !/boleto/i.test(ed.formaPagamento) && (
              <Aviso tipo="warn">Forma de pagamento “{ed.formaPagamento}”: este módulo trata emissão por boleto.</Aviso>
            )}
            <button type="button" className={cls.btnPrimary} disabled={travado || erroConf.length > 0} onClick={salvarConferencia}>
              {r.conferidoEm ? 'Salvar alterações' : 'Confirmar conferência'}
            </button>
            {r.conferidoEm && <p className="text-[11px] text-slate-500">Conferido em {fmtData(r.conferidoEm)}</p>}
          </div>
        </div>
        {previewUrl && (
          <iframe title="Documento do empenho" src={previewUrl} className="h-[600px] w-full rounded-xl border border-slate-200 dark:border-slate-800" />
        )}
      </Secao>

      {/* 3. Protocolos */}
      <Secao
        id="etapa-3"
        numero={3}
        titulo="Consulta e seleção dos protocolos definitivos"
        descricao="Consulta cada pedido no ERP (ws.Pedido). Em renovação do período de uso do CD, informe as versões do protocolo e o sistema escolhe a de emissão mais recente."
        concluida={etapas[2]}
        acoes={
          <>
            <button type="button" className={cls.btnSecondary} disabled={disabledErp || faturado} onClick={redistribuir}>
              Redistribuir valores
            </button>
            <button type="button" className={cls.btnSecondary} disabled={disabledErp} onClick={consultarTodos}>
              {busy?.startsWith('consulta') ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              Consultar todos
            </button>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className={cls.th}>Protocolo do e-mail</th>
                <th className={cls.th}>Renovação CD</th>
                <th className={cls.th}>Protocolo utilizado</th>
                <th className={cls.th}>Valor</th>
                <th className={cls.th}>Situação no ERP</th>
                <th className={cls.th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {r.protocolos.map((p, i) => {
                const maisRecente = p.renovacaoCD ? escolherVersaoMaisRecente(p.candidatos) : null;
                return (
                  <tr key={`${p.original}-${i}`}>
                    <td className={`${cls.td} ${cls.mono}`}>{p.original}</td>
                    <td className={cls.td}>
                      <input type="checkbox" checked={p.renovacaoCD} disabled={disabledErp || faturado} onChange={(e) => alternarRenovacao(i, e.target.checked)} />
                    </td>
                    <td className={cls.td}>
                      <input
                        key={p.utilizado}
                        className={`${cls.input} !py-1 font-mono !text-xs !w-56`}
                        defaultValue={p.utilizado}
                        disabled={disabledErp || faturado}
                        onBlur={(e) => definirUtilizado(i, e.target.value)}
                      />
                      {p.renovacaoCD && (
                        <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-[11px]">
                          <div className="text-slate-500">
                            Versões (pesquise o CNPJ no Faturamento agrupado do ERP e informe aqui, ex.: {p.original}_SAFEID993478)
                          </div>
                          {p.candidatos.map((c) => (
                            <label key={c.xPed} className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`versao-${i}`}
                                checked={p.utilizado === c.xPed}
                                disabled={!c.ok || disabledErp || faturado}
                                onChange={() => definirUtilizado(i, c.xPed)}
                              />
                              <span className="font-mono">{c.xPed}</span>
                              <span className="text-slate-500">
                                {c.ok ? `emissão ${c.dEmi ?? '?'} · ${fmtValor(c.vTot)}` : c.msg}
                              </span>
                              {maisRecente === c.xPed && <span className="font-semibold text-emerald-700 dark:text-emerald-300">mais recente</span>}
                            </label>
                          ))}
                          {p.candidatos.filter((c) => c.ok).length > 1 && !maisRecente && (
                            <div className="text-amber-700 dark:text-amber-300">
                              Não foi possível determinar a mais recente pela data de emissão: selecione manualmente.
                            </div>
                          )}
                          {maisRecente && maisRecente !== p.utilizado && (
                            <button type="button" className="font-semibold text-[#0057B8] underline" onClick={() => definirUtilizado(i, maisRecente)}>
                              Usar {maisRecente}
                            </button>
                          )}
                          <div className="flex gap-1.5">
                            <input
                              className={`${cls.input} !py-1 font-mono !text-xs`}
                              placeholder={`${p.original}_...`}
                              value={novaVersao[i] ?? ''}
                              disabled={disabledErp || faturado}
                              onChange={(e) => setNovaVersao((m) => ({ ...m, [i]: e.target.value }))}
                            />
                            <button type="button" className={cls.btnSecondary} disabled={disabledErp || faturado || !(novaVersao[i] ?? '').trim()} onClick={() => consultarVersao(i, novaVersao[i] ?? '')}>
                              {busy === `versao-${i}` ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Consultar'}
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                    <td className={cls.td}>
                      <input
                        key={`v-${p.valor}`}
                        className={`${cls.input} !py-1 font-mono !text-xs !w-28`}
                        defaultValue={valorParaInput(p.valor)}
                        disabled={disabledErp || faturado}
                        onBlur={(e) => definirValorProtocolo(i, e.target.value)}
                      />
                    </td>
                    <td className={`${cls.td} text-xs`}>
                      {!p.consulta ? (
                        <span className="text-slate-400">não consultado</span>
                      ) : p.consulta.ok ? (
                        <div className="space-y-0.5">
                          <div className="text-[#1E293B] dark:text-[#F8FAFC]">{p.consulta.xNome ?? '--'}</div>
                          <div className="font-mono text-slate-500">
                            vTot {fmtValor(p.consulta.vTot)} · doc {docFmt(p.consulta.doc)}
                            {p.consulta.dEmi ? ` · emissão ${p.consulta.dEmi}` : ''}
                          </div>
                          {p.consulta.doc && r.editado.cnpj && p.consulta.doc !== r.editado.cnpj && (
                            <div className="text-amber-700 dark:text-amber-300">CNPJ diferente do empenho (corrigir na etapa 4)</div>
                          )}
                          {p.valor !== null && p.consulta.vTot !== null && p.consulta.vTot !== undefined && Math.abs(p.consulta.vTot - p.valor) > 0.005 && (
                            <div className="text-amber-700 dark:text-amber-300">Valor diferente do empenho (corrigir na etapa 4)</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-red-700 dark:text-red-300">{p.consulta.msg}</span>
                      )}
                    </td>
                    <td className={`${cls.td} whitespace-nowrap`}>
                      <button type="button" className={cls.btnSecondary} disabled={disabledErp} onClick={() => consultar(i)} title="Consultar no ERP">
                        {busy === `consulta-${i}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      </button>{' '}
                      {!faturado && !travado && (
                        <button type="button" className={cls.btnDanger} onClick={() => removerProtocolo(i)} title="Remover">
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!faturado && !travado && (
          <div className="flex gap-2">
            <input className={`${cls.input} !w-64 font-mono`} placeholder="Adicionar protocolo" value={novoProtocolo} onChange={(e) => setNovoProtocolo(e.target.value)} />
            <button type="button" className={cls.btnSecondary} onClick={adicionarProtocolo} disabled={!novoProtocolo.trim()}>
              Adicionar
            </button>
          </div>
        )}
        <Aviso tipo={somaConfere ? 'ok' : 'warn'}>
          Soma dos protocolos: <strong>{fmtValor(soma)}</strong> · valor do empenho: <strong>{fmtValor(total)}</strong>
          {r.editado.modoValor === 'unitario' && r.editado.valorInformado !== null
            ? ` (${fmtValor(r.editado.valorInformado)} × ${r.protocolos.length})`
            : ''}
          {somaConfere ? ' · confere' : ' · não confere'}
        </Aviso>
      </Secao>

      {/* 4. Correção */}
      <Secao
        id="etapa-4"
        numero={4}
        titulo="Correção dos pedidos"
        descricao="Usa a mesma rotina da Correção de Pedidos em Massa (valor: ws.Pedido + ws.SavePedido; CNPJ: ws.SavePedido). Depois de gravar, o pedido é consultado de novo para conferir."
        concluida={etapas[3]}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className={cls.th}>Pedido</th>
                <th className={cls.th}>Valor (ERP → empenho)</th>
                <th className={cls.th}>CNPJ faturamento (ERP → empenho)</th>
                <th className={cls.th}>Resultado</th>
                <th className={cls.th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {planos.map((x, i) => (
                <tr key={`${x.p.utilizado}-${i}`}>
                  <td className={`${cls.td} ${cls.mono}`}>{x.p.utilizado}</td>
                  <td className={`${cls.td} text-xs`}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={x.valor}
                        disabled={!x.pronto || disabledErp || faturado || x.p.valor === null}
                        onChange={(e) => setSelCorrecao((m) => ({ ...m, [x.p.utilizado]: { ...m[x.p.utilizado], valor: e.target.checked } }))}
                      />
                      <span className="font-mono">
                        {fmtValor(x.p.consulta?.vTot)} → {fmtValor(x.p.valor)}
                      </span>
                    </label>
                  </td>
                  <td className={`${cls.td} text-xs`}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={x.doc}
                        disabled={!x.pronto || disabledErp || faturado || !r.editado.cnpj}
                        onChange={(e) => setSelCorrecao((m) => ({ ...m, [x.p.utilizado]: { ...m[x.p.utilizado], doc: e.target.checked } }))}
                      />
                      <span className="font-mono">
                        {docFmt(x.p.consulta?.doc)} → {docFmt(r.editado.cnpj)}
                      </span>
                    </label>
                  </td>
                  <td className={`${cls.td} text-xs`}>
                    {!x.pronto ? (
                      <span className="text-slate-400">consulte na etapa 3</span>
                    ) : x.p.correcao ? (
                      <span
                        className={
                          x.p.correcao.status === 'sucesso' || x.p.correcao.status === 'dispensada'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-red-700 dark:text-red-300'
                        }
                      >
                        {x.p.correcao.status === 'dispensada' ? 'Dispensada' : x.p.correcao.status}: {x.p.correcao.msg}
                        {x.p.correcao.conferido ? ` · conferido: ${x.p.correcao.conferido}` : ''}
                      </span>
                    ) : x.precisaValor || x.precisaDoc ? (
                      <span className="text-amber-700 dark:text-amber-300">Correção necessária</span>
                    ) : (
                      <span className="text-slate-500">Dados já conferem</span>
                    )}
                  </td>
                  <td className={cls.td}>
                    {x.pronto && !x.p.correcao && !faturado && (
                      <button type="button" className={cls.btnSecondary} disabled={disabledErp} onClick={() => dispensar(i)}>
                        Dispensar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {aExecutar.length > 0 && !faturado && (
          <>
            <Aviso tipo="warn">
              <div className="font-semibold mb-1">Prévia das alterações no ERP ({aExecutar.length} pedido(s))</div>
              <ul className="list-disc pl-4 space-y-0.5 font-mono text-[11px]">
                {aExecutar.map((x) => (
                  <li key={x.p.utilizado}>
                    {x.p.utilizado}: {x.valor ? `valor ${fmtValor(x.p.consulta?.vTot)} → ${fmtValor(x.p.valor)}` : ''}
                    {x.valor && x.doc ? ' · ' : ''}
                    {x.doc ? `CNPJ faturamento → ${docFmt(r.editado.cnpj)}` : ''}
                  </li>
                ))}
              </ul>
            </Aviso>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#CBD5E1]">
              <input type="checkbox" checked={confirmaCorrecao} disabled={disabledErp} onChange={(e) => setConfirmaCorrecao(e.target.checked)} />
              Confirmo as alterações acima no Compy.
            </label>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cls.btnPrimary} disabled={!confirmaCorrecao || aExecutar.length === 0 || disabledErp || faturado} onClick={executar}>
            {busy === 'correcao' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Executar correção
          </button>
          {busy === 'correcao' && (
            <button type="button" className={cls.btnDanger} onClick={() => abortRef.current?.abort()}>
              <Square className="h-3.5 w-3.5" /> Parar
            </button>
          )}
          {logCorrecao && logCorrecao.entries.length > 0 && (
            <button
              type="button"
              className={cls.btnSecondary}
              onClick={() =>
                triggerBlobDownload(
                  new Blob([buildBulkLogJson(logCorrecao.entries)], { type: 'application/json;charset=utf-8' }),
                  `disparos-empenho-${r.original.oc}-${logCorrecao.batchId}.json`
                )
              }
            >
              <Download className="h-3.5 w-3.5" /> Log da correção (JSON)
            </button>
          )}
        </div>
      </Secao>

      {/* 5. Vencimento */}
      <Secao
        id="etapa-5"
        numero={5}
        titulo="Definição do vencimento"
        descricao={`Máximo de ${VENC_LIMITE_DIAS} dias a partir de hoje (até ${formatDateBR(formatDateYMD(limiteVencimento()))}). Sugestões nos dias 15, 20 e 25.`}
        concluida={etapas[4]}
      >
        <div className="text-xs text-slate-600 dark:text-[#CBD5E1]">
          Solicitado no e-mail: <strong>{r.original.vencimentoRaw || 'não informado'}</strong>
          {solicitado && ` → ${formatDateBR(solicitado)}`}
          {solicitado && erroSolicitado && <span className="text-red-600"> ({erroSolicitado})</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {solicitado && !erroSolicitado && (
            <button
              type="button"
              disabled={travado || faturado}
              onClick={() => definirVencimento(solicitado, 'solicitado no e-mail')}
              className={`${cls.btnSecondary} ${r.vencimentoYmd === solicitado ? '!border-[#0057B8] !bg-[#0057B8]/10' : ''}`}
            >
              {formatDateBR(solicitado)} · solicitado
              {avisoDiaNaoUtil(solicitado) && <span className="text-amber-600"> ({avisoDiaNaoUtil(solicitado)})</span>}
            </button>
          )}
          {sugestoes.map((s) => (
            <button
              key={s.ymd}
              type="button"
              disabled={travado || faturado}
              onClick={() => definirVencimento(s.ymd, 'sugestão')}
              className={`${cls.btnSecondary} ${r.vencimentoYmd === s.ymd ? '!border-[#0057B8] !bg-[#0057B8]/10' : ''}`}
            >
              {formatDateBR(s.ymd)}
              {s.aviso && <span className="text-amber-600"> ({s.aviso})</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className={cls.label}>Outra data</label>
            <input type="date" className={`${cls.input} !w-48`} value={vencManual} disabled={travado || faturado} onChange={(e) => setVencManual(e.target.value)} />
          </div>
          <button type="button" className={cls.btnSecondary} disabled={!vencManual || Boolean(erroManual) || travado || faturado} onClick={() => definirVencimento(vencManual, 'manual')}>
            Usar esta data
          </button>
        </div>
        {erroManual && <Aviso tipo="erro">{erroManual}</Aviso>}
        <Aviso tipo={erroVenc ? 'warn' : 'ok'}>
          Vencimento selecionado: <strong>{r.vencimentoYmd ? formatDateBR(r.vencimentoYmd) : 'nenhum'}</strong>
          {r.vencimentoYmd && avisoDiaNaoUtil(r.vencimentoYmd) ? ` · cai em ${avisoDiaNaoUtil(r.vencimentoYmd)}` : ''}
          {erroVenc && r.vencimentoYmd && !faturado ? ` · ${erroVenc}` : ''}
        </Aviso>
      </Secao>

      {/* 6. Informações complementares */}
      <Secao
        id="etapa-6"
        numero={6}
        titulo="Informações complementares da nota"
        descricao="Texto do campo Informações Complementares. Modelo da NFS-e: “Pedido <protocolo>; Ordem de compra: <OC>”."
        concluida={etapas[5]}
        acoes={
          <>
            <button type="button" className={cls.btnSecondary} disabled={travado || faturado} onClick={() => { setInfo(infoPadrao); salvarInfo(infoPadrao); }}>
              <RotateCcw className="h-3.5 w-3.5" /> Restaurar padrão
            </button>
          </>
        }
      >
        <textarea
          className={`${cls.input} font-mono`}
          rows={3}
          value={info}
          disabled={travado || faturado}
          onChange={(e) => setInfo(e.target.value)}
          onBlur={() => salvarInfo(info)}
          placeholder="Ordem de compra: 1799; Empenho: ...; Contrato: ..."
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <CopiarCampo rotulo="Tipo de faturamento (fixo)" valor={TIPO_FATURAMENTO_EMPENHO} onCopy={onCopy} mono={false} />
          <CopiarCampo rotulo="Objetivo da nota fiscal (fixo)" valor={OBJETIVO_NF_EMPENHO} onCopy={onCopy} mono={false} />
        </div>
        {r.editado.retencaoIR && total !== null && (
          <Aviso tipo="warn">
            Retenção de IR {String(ALIQUOTA_IR).replace('.', ',')}% solicitada: {fmtValor(valorIR(total))} sobre {fmtValor(total)}. Marque a
            retenção no faturamento do ERP.
          </Aviso>
        )}
      </Secao>

      {/* 7. Faturamento agrupado */}
      <Secao
        id="etapa-7"
        numero={7}
        titulo="Faturamento agrupado (no ERP)"
        descricao="No ERP: Faturamento agrupado → pesquise o CNPJ → selecione os protocolos abaixo → preencha com os dados desta tela → fature. Depois registre aqui."
        concluida={etapas[6]}
        acoes={
          <button type="button" className={cls.btnSecondary} disabled={disabledErp} onClick={verificarTitulos}>
            {busy === 'verificar' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Verificar títulos existentes
          </button>
        }
      >
        {duplicadosOC.length > 0 && (
          <Aviso tipo="erro">
            Já existe faturamento registrado para a OC {r.original.oc} em outro atendimento (
            {duplicadosOC.map((x) => `${formatDateBR(x.recebidoEm)} · NF ${x.faturamento.numeroNF ?? '?'}`).join('; ')}). Confira antes de faturar de novo.
          </Aviso>
        )}
        {titulosExistentes && (
          <Aviso tipo={Object.values(titulosExistentes).some((v) => v.startsWith('Já existe')) ? 'erro' : 'info'}>
            {Object.entries(titulosExistentes).map(([k, v]) => (
              <div key={k} className="font-mono text-[11px]">
                {k}: {v}
              </div>
            ))}
          </Aviso>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <CopiarCampo rotulo="CNPJ para pesquisar" valor={r.editado.cnpj} onCopy={onCopy} />
          <CopiarCampo rotulo="Razão social" valor={r.editado.razaoSocial} onCopy={onCopy} mono={false} />
          <CopiarCampo rotulo="Protocolos a selecionar" valor={r.protocolos.map((p) => p.utilizado).join('\n')} onCopy={onCopy} multilinha />
          <CopiarCampo rotulo="Valor total" valor={total !== null ? formatCurrencyBR(total) : ''} onCopy={onCopy} />
          <CopiarCampo rotulo="Tipo de faturamento" valor={TIPO_FATURAMENTO_EMPENHO} onCopy={onCopy} mono={false} />
          <CopiarCampo rotulo="Objetivo da nota fiscal" valor={OBJETIVO_NF_EMPENHO} onCopy={onCopy} mono={false} />
          <CopiarCampo rotulo="Vencimento" valor={r.vencimentoYmd ? formatDateBR(r.vencimentoYmd) : ''} onCopy={onCopy} />
          <CopiarCampo rotulo="Informações complementares" valor={r.infoComplementar} onCopy={onCopy} multilinha />
          {r.editado.retencaoIR && total !== null && (
            <CopiarCampo rotulo={`Retenção IR ${String(ALIQUOTA_IR).replace('.', ',')}%`} valor={formatCurrencyBR(valorIR(total))} onCopy={onCopy} />
          )}
        </div>
        {!faturado && bloqueiosFat.length > 0 && (
          <Aviso tipo="erro">
            <div className="font-semibold mb-1">Antes de faturar:</div>
            <ul className="list-disc pl-4 space-y-0.5">
              {bloqueiosFat.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Aviso>
        )}
        {faturado ? (
          <Aviso tipo="ok">
            Faturamento registrado em {fmtData(r.faturamento.confirmadoEm)}
            {r.faturamento.numeroNF ? ` · NF ${r.faturamento.numeroNF}` : ''}.{' '}
            {!travado && (
              <button type="button" className="underline font-semibold" onClick={desfazerFaturamento}>
                Desfazer
              </button>
            )}
          </Aviso>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className={cls.label}>Número da NF gerada</label>
              <input className={`${cls.input} !w-48 font-mono`} value={numeroNF} disabled={travado} onChange={(e) => setNumeroNF(e.target.value)} placeholder="202104" />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#CBD5E1] pb-2">
              <input type="checkbox" checked={confirmaFat} disabled={travado || bloqueiosFat.length > 0} onChange={(e) => setConfirmaFat(e.target.checked)} />
              Confirmo que o faturamento foi concluído no ERP.
            </label>
            <button type="button" className={cls.btnPrimary} disabled={!confirmaFat || bloqueiosFat.length > 0 || travado} onClick={registrarFaturamento}>
              Registrar faturamento
            </button>
          </div>
        )}
      </Secao>

      {/* 8. Boleto */}
      <Secao
        id="etapa-8"
        numero={8}
        titulo="Emissão do boleto"
        descricao="Busca o título gerado pelo faturamento (ws.Titulo, a mesma consulta da emissão de títulos) com o CNPJ de faturamento."
        concluida={etapas[7]}
      >
        {!faturado && <Aviso tipo="info">Registre o faturamento (etapa 7) antes de buscar o boleto.</Aviso>}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {r.protocolos.map((p, i) => (
                <tr key={`${p.utilizado}-t-${i}`}>
                  <td className={`${cls.td} ${cls.mono}`}>{p.utilizado}</td>
                  <td className={`${cls.td} text-xs`}>
                    {p.titulo ? (
                      <span className={p.titulo.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}>
                        {p.titulo.msg}
                        {p.titulo.valor ? ` · ${fmtValor(p.titulo.valor)}` : ''} · {fmtData(p.titulo.em)}
                      </span>
                    ) : (
                      <span className="text-slate-400">não consultado</span>
                    )}
                  </td>
                  <td className={`${cls.td} whitespace-nowrap text-right`}>
                    {p.titulo?.boletoLink && (
                      <>
                        <button type="button" className={cls.btnSecondary} onClick={() => openBoletoLink(p.titulo?.boletoLink ?? '', onNotify)}>
                          <ExternalLink className="h-3.5 w-3.5" /> Abrir
                        </button>{' '}
                        <button type="button" className={cls.btnSecondary} onClick={() => downloadBoletoPdf(p.titulo?.boletoLink ?? '', p.utilizado, onNotify)}>
                          <Download className="h-3.5 w-3.5" /> PDF
                        </button>{' '}
                      </>
                    )}
                    <button type="button" className={cls.btnSecondary} disabled={disabledErp || !faturado} onClick={() => buscarBoleto(i)}>
                      {busy === `titulo-${i}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                      Buscar título
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.boletoManual ? (
          <Aviso tipo="ok">
            Boleto registrado manualmente em {fmtData(r.boletoManual.em)}: {r.boletoManual.obs}
          </Aviso>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-64">
              <label className={cls.label}>Boleto obtido por outro meio (ex.: Safe2Pay)</label>
              <input className={cls.input} value={obsBoleto} disabled={travado || !faturado} onChange={(e) => setObsBoleto(e.target.value)} placeholder="invoices.safe2pay.com.br (48).pdf, venc. 15/12" />
            </div>
            <button type="button" className={cls.btnSecondary} disabled={!obsBoleto.trim() || travado || !faturado} onClick={boletoManual}>
              Registrar
            </button>
          </div>
        )}
      </Secao>

      {/* 9. Finalização */}
      <Secao id="etapa-9" numero={9} titulo="Finalização" descricao="Resposta ao solicitante e encerramento do atendimento." concluida={etapas[8]}>
        <CopiarCampo rotulo="Texto de resposta (empenho@)" valor={textoRespostaEmail(r.original.oc)} onCopy={onCopy} mono={false} multilinha />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cls.btnPrimary} disabled={travado || !etapas[6] || !etapas[7]} onClick={concluir}>
            Concluir empenho
          </button>
          {(!etapas[6] || !etapas[7]) && !travado && (
            <span className="self-center text-xs text-slate-500">Requer faturamento registrado e boleto obtido.</span>
          )}
        </div>
      </Secao>

      {/* Histórico */}
      <section className={cls.card}>
        <div className={cls.cardHeader}>
          <div>
            <h3 className={cls.title}>Histórico do atendimento</h3>
            <p className={cls.subtitle}>{r.auditoria.length} registro(s) · criado em {fmtData(r.criadoEm)}</p>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500">
              <tr>
                <th className={cls.th}>Quando</th>
                <th className={cls.th}>Usuário</th>
                <th className={cls.th}>Ação</th>
                <th className={cls.th}>Detalhe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {[...r.auditoria].reverse().map((a, i) => (
                <tr key={`${a.em}-${i}`}>
                  <td className={`${cls.td} whitespace-nowrap font-mono text-slate-500`}>{fmtData(a.em)}</td>
                  <td className={cls.td}>{a.usuario}</td>
                  <td className={`${cls.td} font-semibold text-[#1E293B] dark:text-[#F8FAFC]`}>{a.acao}</td>
                  <td className={`${cls.td} text-slate-600 dark:text-[#CBD5E1] break-words`}>{a.detalhe}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
