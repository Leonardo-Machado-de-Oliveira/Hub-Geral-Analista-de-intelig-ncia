import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// =========================================================================
// HISTÓRICO e-PJ / e-PF (persistente no servidor)
// Arquivo JSONL somente de acréscimo: cada linha é um evento (create/update).
// O estado de cada operação é a junção dos eventos; nada é apagado (trilha de auditoria).
// Caminho: EPJ_EPF_HISTORICO_FILE ou ./data/epj-epf-historico.jsonl
// =========================================================================
const EPJ_EPF_PRODUTOS = ['EPJ', 'EPF'] as const;
const EPJ_EPF_STATUS = ['sucesso', 'falha', 'pendente'] as const;
const EPJ_EPF_CAMPOS_ATUALIZAVEIS = [
  'status',
  'pedidoCompy',
  'notaFiscal',
  'nfArquivo',
  'avisos',
  'mensagemCompy',
  'erro',
  'execucao',
  'verificacoes',
] as const;

type EpjEpfRecord = Record<string, unknown> & {
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  produto: string;
  protocolo: string;
  status: string;
};

export class EpjEpfHistoricoStore {
  private records = new Map<string, EpjEpfRecord>();
  private loaded = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly file: string) {}

  private async load(): Promise<void> {
    if (this.loaded) return;
    await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
    let raw = '';
    try {
      raw = await fs.promises.readFile(this.file, 'utf-8');
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line);
        if (ev?.type === 'create' && ev.record?.id) {
          this.records.set(ev.record.id, ev.record);
        } else if (ev?.type === 'update' && ev.id && this.records.has(ev.id)) {
          this.records.set(ev.id, { ...this.records.get(ev.id)!, ...ev.patch, atualizadoEm: ev.at });
        }
      } catch {
        // linha corrompida (ex.: queda durante a escrita): ignora só ela
      }
    }
    this.loaded = true;
  }

  /** Executa operações em série (evita escritas concorrentes no arquivo). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private append(ev: unknown): Promise<void> {
    return fs.promises.appendFile(this.file, `${JSON.stringify(ev)}\n`, 'utf-8');
  }

  list(): Promise<EpjEpfRecord[]> {
    return this.serial(async () => {
      await this.load();
      return [...this.records.values()].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
    });
  }

  /**
   * Cria um registro. Um registro "pendente" (início de geração) é recusado quando já existe
   * operação confirmada (sucesso) ou sem confirmação (pendente) para o mesmo produto + protocolo.
   */
  create(input: Record<string, unknown>): Promise<{ record?: EpjEpfRecord; conflito?: EpjEpfRecord }> {
    return this.serial(async () => {
      await this.load();
      const produto = String(input.produto ?? '');
      const protocolo = String(input.protocolo ?? '');
      if (input.status === 'pendente') {
        const mesmos = [...this.records.values()].filter(
          (r) => r.produto === produto && r.protocolo === protocolo
        );
        const conflito = mesmos.find((r) => r.status === 'sucesso') ?? mesmos.find((r) => r.status === 'pendente');
        if (conflito) return { conflito };
      }
      const agora = new Date().toISOString();
      const record = { ...input, id: randomUUID(), criadoEm: agora, atualizadoEm: agora } as EpjEpfRecord;
      await this.append({ type: 'create', at: agora, record });
      this.records.set(record.id, record);
      return { record };
    });
  }

  update(id: string, patch: Record<string, unknown>): Promise<EpjEpfRecord | null> {
    return this.serial(async () => {
      await this.load();
      const atual = this.records.get(id);
      if (!atual) return null;
      const agora = new Date().toISOString();
      await this.append({ type: 'update', at: agora, id, patch });
      const record = { ...atual, ...patch, atualizadoEm: agora } as EpjEpfRecord;
      this.records.set(id, record);
      return record;
    });
  }
}

function validarNovoRegistro(body: any): string | null {
  if (!body || typeof body !== 'object') return 'Corpo inválido.';
  if (!EPJ_EPF_PRODUTOS.includes(body.produto)) return 'produto deve ser EPJ ou EPF.';
  if (!EPJ_EPF_STATUS.includes(body.status)) return 'status inválido.';
  if (typeof body.protocolo !== 'string' || !/^[A-Z0-9]{1,30}$/.test(body.protocolo)) return 'protocolo inválido.';
  if (typeof body.identificacao !== 'string' || !body.identificacao) return 'identificacao obrigatória.';
  if (typeof body.usuario !== 'string' || !body.usuario.trim()) return 'usuario obrigatório.';
  return null;
}

function validarPatch(body: any): { patch?: Record<string, unknown>; error?: string } {
  if (!body || typeof body !== 'object') return { error: 'Corpo inválido.' };
  const patch: Record<string, unknown> = {};
  for (const k of EPJ_EPF_CAMPOS_ATUALIZAVEIS) {
    if (k in body) patch[k] = body[k];
  }
  if ('status' in patch && !EPJ_EPF_STATUS.includes(patch.status as any)) return { error: 'status inválido.' };
  if (Object.keys(patch).length === 0) return { error: 'Nenhum campo atualizável informado.' };
  return { patch };
}

export interface CreateAppOptions {
  historicoFile?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const historico = new EpjEpfHistoricoStore(
    options.historicoFile ||
      process.env.EPJ_EPF_HISTORICO_FILE ||
      path.resolve(__dirname, 'data', 'epj-epf-historico.jsonl')
  );

  app.get('/api/epj-epf/historico', async (_req: Request, res: Response) => {
    try {
      res.status(200).json({ success: true, records: await historico.list() });
    } catch (err: any) {
      res.status(500).json({ success: false, message: `Falha ao ler o histórico: ${err?.message || err}` });
    }
  });

  app.post('/api/epj-epf/historico', express.json({ limit: '5mb' }), async (req: Request, res: Response) => {
    const erro = validarNovoRegistro(req.body);
    if (erro) {
      res.status(400).json({ success: false, message: erro });
      return;
    }
    try {
      const { record, conflito } = await historico.create(req.body);
      if (conflito) {
        res.status(409).json({
          success: false,
          message:
            conflito.status === 'sucesso'
              ? `Já existe pedido confirmado para ${conflito.produto} · protocolo ${conflito.protocolo}.`
              : `Existe operação sem confirmação para ${conflito.produto} · protocolo ${conflito.protocolo}. Verifique no COMPY antes de tentar de novo.`,
          existente: conflito,
        });
        return;
      }
      res.status(201).json({ success: true, record });
    } catch (err: any) {
      res.status(500).json({ success: false, message: `Falha ao gravar o histórico: ${err?.message || err}` });
    }
  });

  app.patch('/api/epj-epf/historico/:id', express.json({ limit: '5mb' }), async (req: Request, res: Response) => {
    const { patch, error } = validarPatch(req.body);
    if (error || !patch) {
      res.status(400).json({ success: false, message: error });
      return;
    }
    try {
      const record = await historico.update(String(req.params.id), patch);
      if (!record) {
        res.status(404).json({ success: false, message: 'Registro não encontrado.' });
        return;
      }
      res.status(200).json({ success: true, record });
    } catch (err: any) {
      res.status(500).json({ success: false, message: `Falha ao gravar o histórico: ${err?.message || err}` });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).json({
      success: true,
      status: 'online',
      service: 'safetitulo-v2',
      erpTransport: 'navegador-direto (CORS)'
    });
  });

  app.use('/api', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(404).json({
      success: false,
      status: 404,
      route: `${req.method} ${req.originalUrl}`,
      message: 'Rota não encontrada. As chamadas ao ERP Compy são feitas diretamente do navegador via CORS (sem proxy no backend).'
    });
  });

  app.get('/download', (_req: Request, res: Response) => {
    const distHtml = path.resolve(__dirname, 'dist', 'index.html');
    const rootHtml = path.resolve(__dirname, 'index.html');
    const targetFile =
      process.env.NODE_ENV === 'production' && fs.existsSync(distHtml) ? distHtml : rootHtml;

    if (!fs.existsSync(targetFile)) {
      res.status(404).send('Arquivo index.html não encontrado.');
      return;
    }

    const content = fs.readFileSync(targetFile, 'utf-8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gerador-titulos-safetitulo.html"');
    res.send(content);
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`[Server] safetitulo-v2 online em http://0.0.0.0:${port} (transporte ERP: navegador-direto CORS)`);
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Erro fatal ao iniciar servidor:', err);
    process.exit(1);
  });
}
