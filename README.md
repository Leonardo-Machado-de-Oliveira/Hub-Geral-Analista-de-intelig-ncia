# Gerador de Títulos SafeTitulo v2 (Compy direto via CORS)

Aplicação web autossuficiente (HTML + Bootstrap 5 + Font Awesome + JavaScript puro) para criação de pedidos e consulta de títulos/boletos diretamente contra o ERP Safeweb (Compy) a partir do navegador via CORS.

## Arquitetura de Transporte

- **Chamadas diretas do navegador:** Todas as requisições (`ws.Pedido`, `ws.SavePedido`, `ws.Titulo`) são enviadas diretamente pelo navegador com `fetch` para `{endpoint}?domain={domain}&license={license}&neuron={neuron}&user={user}`.
- **Requisitos de rede:** O usuário deve estar na rede corporativa com acesso ao Compy (`erp.safeweb.com.br`) e com uma extensão de CORS habilitada no navegador.
- **Sem proxy / sem simulação:** O servidor Node/Express apenas serve a página, o endpoint `/api/health` e o download do HTML standalone (`/download`). Nenhum dado ou boleto é simulado ou fabricado.
- **Configuração local:** Os parâmetros (`endpoint`, `domain`, `license`, `user`, `timeoutSec`, `confTentativas`, `titTentativas`, `intervaloSec`) ficam salvos no `localStorage` do navegador (`safetitulo_compy_config_v1`).

## Fluxo das 4 Chamadas (`Criar pedido no Compy e buscar título`)

1. **Validação local:** Verifica CPF/CNPJ (dígitos verificadores), valor (> 0, aceitando formato BR `1.234,56`), vencimento entre hoje e +10 dias, `xPed` válido (`[A-Za-z0-9_\-.+]`), `cProd` inteiro > 0, `qCom` > 0, `codigoObjetivo` e `codigoCobranca`.
2. **Pré-checagem (`ws.Pedido`):** Envia `{"xPed":"PED-..."}`.
   - Se o Compy retornar HTTP 400 `"Nenhum pedido encontrado"`, o `xPed` está livre e o fluxo avança.
   - Se o pedido já existir, o fluxo interrompe antes de chamar `ws.SavePedido` para evitar duplicidade.
   - Se houver falha de rede/CORS, HTML inesperado ou erro HTTP, o fluxo interrompe imediatamente.
3. **Criação do pedido (`ws.SavePedido`):** Envia o payload exato para criação síncrona do pedido. Nunca reenvia `ws.SavePedido` automaticamente em retry.
4. **Conferência (`ws.Pedido` com retry):** Consulta o `xPed` até `confTentativas` vezes (intervalo de 2s) para confirmar a gravação real no Compy e comparar `vTot` com o valor enviado.
5. **Consulta do título/boleto (`ws.Titulo` com retry):** Envia `{"numero":"PED-...","cpf":"..."}` (ou `"cnpj"`) até `titTentativas` vezes com intervalo `intervaloSec` enquanto retornar `"Nenhum título encontrado"`. Exibe todos os campos retornados e o link/PDF real do boleto quando disponível.

## Contrato dos Payloads

### `ws.SavePedido`
```json
{
  "pedidoList": [
    {
      "cpf": "86933914020",
      "cpfFaturamento": "86933914020",
      "xPed": "PED-20261113-1234",
      "codigoObjetivo": "C15",
      "faturar": false,
      "prodList": [
        { "cProd": 5010124, "qCom": 1, "vProd": 150 }
      ],
      "dupList": [
        { "dVenc": "16/11/2026", "codigoCobranca": "1", "podeEnviarImediatamente": true }
      ]
    }
  ],
  "sincrono": true
}
```
- Para CNPJ (14 dígitos), usa `"cnpj"` e `"cnpjFaturamento"`.
- `"codigoClassificacao"` é incluído somente quando preenchido.
- `cProd`, `qCom` e `vProd` são números (`Number(valor.toFixed(2))`).
- `dVenc` usa `DD/MM/AAAA` e `codigoCobranca` é string.
- `sincrono` fica sempre na raiz como `true`.

### `ws.Pedido`
```json
{"xPed":"PED-20261113-1234"}
```

### `ws.Titulo`
```json
{"numero":"PED-20261113-1234","cpf":"86933914020"}
```

## Scripts

```bash
npm install
npm run dev
```

---

## Hub de Soluções via API

O hub centraliza operações administrativas integradas ao Compy. Menu principal:

| Seção | Tipo | Descrição |
| --- | --- | --- |
| Gerar boleto / Consultar título / Histórico / Diagnósticos | Monitoramento | Emissão de títulos já existente |
| Correção de pedidos em massa (`bulk_correcao`) | Solução via API | Altera valor e/ou CPF/CNPJ de faturamento de vários pedidos |

### Arquivos novos e alterados

- **Novo** `src/lib/bulkCorrecao.ts`: parser da lista, builders de payload, runner sequencial em lote e geração do log JSON.
- **Novo** `src/components/BulkCorrectionPage.tsx`: tela das duas soluções (mesmo layout das demais telas).
- **Alterados:** `src/types/compy.ts` (`NavSection` com `bulk_correcao`), `src/components/Sidebar.tsx` (grupo "Soluções via API" e subtítulo do hub), `src/components/TopBar.tsx` (títulos), `src/App.tsx` (renderização da nova página).

### Rotas e endpoints

- **Nenhuma rota nova no servidor Express.** As chamadas seguem o padrão do projeto: o navegador chama o Compy diretamente via `callCompy`, usando `buildCompyUrl(config, neuron)`.
- **Neurons utilizados:**
  - `ws.Pedido` — consulta do pedido (somente quando a linha altera valor).
  - `ws.SavePedido` — retificação de valor e troca do CPF/CNPJ de faturamento.
- **Dependências:** nenhuma nova (usa as já existentes em `package.json`).

### Formato de entrada

Formato unificado, uma linha por pedido: `pedido;valor;CPF/CNPJ`. Separadores aceitos: `;`, `:` ou tabulação. Valor e documento são opcionais, mas cada linha precisa ter pelo menos um. Limite de 500 linhas por lote.

| Linha | Efeito |
| --- | --- |
| `1000:70;86933914020` | valor 70,00 e CPF de faturamento |
| `1000;70` | só valor |
| `1000;;05054960000158` | só CNPJ de faturamento |
| `1000;05054960000158` | só CNPJ (11 ou 14 dígitos sem vírgula são tratados como documento) |

Por pedido, primeiro o valor e depois o documento. Se o valor falhar, o documento não é alterado. Situação: **sucesso** (tudo aplicado), **parcial** (valor aplicado, documento falhou) ou **erro**. CPF usa `cpfFaturamento`; CNPJ usa `cnpjFaturamento`.

### Lógica por operação (conforme logs de referência `disparos-correcao_valor` e `disparos-correcao_cliente`)

1. **Alteração de valor (`correcao:valor`)**, por pedido:
   - `ws.Pedido {xPed}` (consulta). Se falhar, o pedido não é alterado.
   - Monta o `pedidoList[0]` a partir do pedido consultado, com `vTot` = novo valor total, `faturar: false` e `codigoObjetivo: "02"`.
   - Com mais de um item, o total é dividido igualmente entre os itens (`dividirValorEmPartes`), em centavos. O resto vai para os últimos itens. Exemplo: 67,00 em 3 itens → 22,33 / 22,33 / 22,34. Em cada item, `vUnCom` = `vProd` = parcela.
   - `ws.SavePedido {pedidoList:[...], sincrono:true}` (etapa "retificação").
   - Restrição: cada item do pedido deve ter `qCom = 1`. Caso contrário, o pedido é recusado sem envio.
2. **Alteração de CNPJ de faturamento (`correcao:cliente`)**, por pedido:
   - `ws.SavePedido {pedidoList:[{xPed, cnpjFaturamento}], sincrono:true}`, sem consulta prévia (conforme o log de referência).

Execução sequencial, uma chamada por vez. Botão **Parar** interrompe o lote entre itens.

### Log do lote

Ao final, é possível baixar `disparos-<fluxo>-<batchId>.json`, com um registro por chamada no mesmo formato dos arquivos de referência (`flowId`, `batchId`, `itemIndex` (base 0), `itemKey`, `step`, `requestBody`, `responseBody`, `httpStatus`, `durationMs`, `transport`, etc.). O campo `id` é `null`, pois o hub não recebe o id de log do servidor.

### Validação e segurança

- xPed com `[A-Za-z0-9_\-.+]`, sem repetição na lista.
- Valores > 0 (aceita formato BR `1.234,56`).
- CNPJ com 14 dígitos e dígito verificador válido.
- A execução só habilita após a confirmação explícita do checkbox.

---

## Venda avulsa de mídias (`midia_avulsa`)

Tela no grupo **Soluções via API** que gera pedido MIDIAAVULSA e boleto para TOKEN, CARTÃO ou LEITORA.

### Arquivos

- **Novo** `src/lib/midiaAvulsa.ts`: catálogo de produtos, numeração MIDIAAVULSA, preços e parâmetros opcionais, payload e validação.
- **Novo** `src/components/MidiaAvulsaPage.tsx`: tela do módulo.
- **Alterados:** `src/App.tsx` (o fluxo de criação virou `runCreateFlowCore(override?)`; sem argumento, a emissão de títulos funciona como antes), `src/types/compy.ts` (`NavSection`/`OperationMode` com `midia_avulsa`, campo `produto` na execução e no histórico), `Sidebar.tsx`, `TopBar.tsx`, `HistoryPage.tsx`, `OverviewPage.tsx` (rótulos e filtro).
- Sem rota nova no Express e sem dependência nova.

### Vários produtos no mesmo boleto

Na tela, marque um ou mais produtos (TOKEN, CARTÃO, LEITORA) e ajuste a quantidade de cada um (1 a 20). Todos vão no mesmo pedido MIDIAAVULSA e no mesmo boleto. Os componentes de cada produto são multiplicados pela quantidade, e o mesmo código aparece uma vez só, com a quantidade somada (`qCom`). Ex.: 2× TOKEN + CARTÃO + LEITORA → Token 2, Middleware Token 2, Cartão 1, Middleware Cartão 1, Leitora 1. O histórico mostra a seleção (ex.: "Mídia avulsa · 2× TOKEN + CARTÃO + LEITORA").

### Composição de cada produto (regra de negócio, 1 UN por unidade vendida)

| Produto | Itens (cProd) |
| --- | --- |
| TOKEN | Token (5010231) + Middleware Token (5010302) |
| CARTÃO | Cartão (3689) + Middleware Cartão (5010301) |
| LEITORA | Leitora (5010221) |

### Fluxo (reaproveita a emissão de títulos)

1. **Número:** ao abrir a tela, `ws.Pedido` sonda `MIDIAAVULSA<n>` a partir do último número conhecido + 1 (inicial: 35408) e pula os que já existem no Compy. O último número usado fica no `localStorage` (`safetitulo_midia_ultimo_v1`).
2. **Validação local:** número gerado, CPF/CNPJ válido, produto e composição, vencimento entre hoje e +10 dias (mesma regra da emissão de títulos).
3. **Pré-checagem `ws.Pedido`:** se o número tiver sido usado por outra pessoa nesse meio-tempo, o `ws.SavePedido` não é enviado.
4. **`ws.SavePedido`:** cliente (`cnpj`/`cnpjFaturamento` ou `cpf`/`cpfFaturamento`), `xPed`, `prodList` e `dupList` com `dVenc` (dd/mm/aaaa).
5. **Conferência `ws.Pedido`:** lê o `vTot` gravado.
6. **`ws.Titulo`:** busca o boleto.

O resultado vai para o histórico com o modo "Mídia avulsa · PRODUTO".

### Preço, objetivo e cobrança

- **Padrão:** o pedido vai só com `cProd` e `qCom`, e o Compy aplica a própria tabela de preços (como na tela manual). O valor aparece na conferência.
- **Objetivo e cobrança:** via API o Compy não aplica objetivo sozinho (erro "O objetivo para serviço não foi encontrado"). Padrões no código: `codigoObjetivo` = `02` e `codigoCobranca` = `1` (boleto Safe2Pay).
- **Configurações** (na própria tela, salvas no navegador): preço unitário por item e troca de `codigoObjetivo`/`codigoCobranca`. Use apenas se a API não preencher sozinha. Os preços só são enviados quando todos os itens do produto estão preenchidos. Nesse caso, o total aparece antes do envio e é comparado com o `vTot` e com o valor do título.

### Limitações conhecidas

- A numeração não tem contador central: dois usuários gerando ao mesmo tempo podem receber o mesmo número. A pré-checagem imediatamente antes do `ws.SavePedido` reduz a janela, mas não a elimina.
- Não há neuron de busca de cliente; o cliente é identificado pelo CPF/CNPJ.

---

## Numeração sequencial (`src/lib/sequencia.ts`)

Módulo comum que busca o próximo número livre de uma sequência consultando o Compy (`ws.Pedido`): começa no último número usado neste navegador + 1 e pula os que já existem. A pré-checagem antes do `ws.SavePedido` continua protegendo contra uso simultâneo.

| Sequência | Formato | Onde |
| --- | --- | --- |
| `SEQ_BOLETO_EXTERNA` | `BoletoExterna01`, `02`, ... `99`, `100` | Gerar boleto (emissão externa) |
| `SEQ_MIDIA` | `MIDIAAVULSA35409`, ... | Venda avulsa de mídias |

Na emissão externa, o número é buscado ao abrir "Gerar boleto", pelo botão "Gerar outro", e automaticamente depois de cada pedido gravado ou quando a pré-checagem encontra o número já usado. O campo continua editável: um xPed digitado à mão é aceito e não altera a sequência.

---

## Gestão de Empenhos (`empenhos`)

Tela no grupo **Soluções em Massa** que centraliza o atendimento dos pedidos de NF + boleto enviados para `empenho@safeweb.com.br`.

### Arquivos

- **Novo** `src/lib/empenhos.ts`: parser do e-mail, regras de valor e vencimento, status, armazenamento e chamadas ao ERP.
- **Novos** `src/components/empenhos/EmpenhosPage.tsx` (painel, indicadores e importação), `EmpenhoDetalhe.tsx` (9 etapas e histórico), `ui.tsx`.
- **Alterados:** `src/types/compy.ts` (`NavSection` com `empenhos`), `Sidebar.tsx`, `TopBar.tsx`, `App.tsx`. Nenhuma função existente foi modificada; sem rota nova no Express e sem dependência nova.

### Fluxo

1. **Recebimento:** cole o assunto e o corpo do e-mail (copiado do Outlook) e anexe o PDF da OC. O parser reconhece as variações reais: `Modelo`/`Produto`, `CNPJ para faturamento`/`CPF/CNPJ para faturar a Nota Fiscal`, protocolos separados por `/`, `,` ou espaço, `Vencimento: 17/12/2026`, `20/11` ou `30 dias após a emissão`, `Deverá ser Retido IR de 4,80%? Sim/Não`. Campos não encontrados ficam destacados. Duplicidade (mesmo texto ou mesma OC + CNPJ) bloqueia o registro até confirmação.
2. **Conferência:** dados originais preservados (somente leitura) ao lado dos dados editáveis (CNPJ, razão social, valor total ou unitário, IR, observações). Visualização do PDF.
3. **Protocolos:** `ws.Pedido` em cada protocolo. Renovação do CD: informe as versões (ex.: `1006500959_SAFEID993478`); o sistema sugere a de **data de emissão (`dEmi`) mais recente** e pede seleção manual quando não há data ou há empate. Soma dos valores × valor do empenho.
4. **Correção:** prévia e confirmação; executa `runBulkCorrecao` (a mesma rotina da Correção de Pedidos em Massa) e, em seguida, consulta o pedido de novo para conferir o resultado.
5. **Vencimento:** limite de 45 dias; sugestões nos dias 15, 20 e 25 (com virada de mês/ano), aviso de fim de semana e feriado nacional fixo; data solicitada no e-mail pré-selecionada se válida.
6. **Informações complementares:** padrão `Pedido <protocolos>; Ordem de compra: <OC>` (editável). Tipo de faturamento **Empenho** e objetivo **Prestação de Serviço e-commerce** fixos.
7. **Faturamento agrupado:** feito no ERP (pesquisa por CNPJ e seleção dos protocolos). A tela traz todos os dados com botão de copiar, bloqueia com dados incompatíveis, verifica títulos já existentes (`ws.Titulo`) e registra o nº da NF após confirmação.
8. **Boleto:** `ws.Titulo` por protocolo (link/PDF) ou registro manual.
9. **Finalização:** texto de resposta e conclusão. Todo passo fica no histórico do atendimento (usuário, data/hora, antes → depois).

### Armazenamento

Registros no `localStorage` (`safetitulo_empenhos_v1`) e documentos no IndexedDB (`safetitulo_empenhos`) do navegador — uso por um único operador. Use "Exportar" para salvar o JSON de um atendimento.

### Pendências conhecidas

- Os campos de tipo de faturamento, objetivo, informações complementares e retenção de IR ainda não são enviados por API (nomes dos campos não confirmados no `ws.SavePedido`); são copiados para a tela de faturamento agrupado do ERP.
- `ws.Pedido` só busca o xPed exato: as versões de renovação precisam ser informadas pelo operador.

---

## Pedidos e-PJ / e-PF (`epj_epf`) e histórico (`epj_epf_historico`)

Gera pedidos de venda e-commerce de certificados e-PJ e e-PF no Compy. Acesso: **Hub de Emissões → Pedidos e-PJ / e-PF**. O histórico fica em **Histórico e-PJ / e-PF**, no menu principal.

### Arquivos

- **Novos:** `src/lib/epjEpf.ts` (regras, payload, classificação de status, filtros e cliente HTTP do histórico), `src/components/EpjEpfPage.tsx` (geração), `src/components/EpjEpfHistoryPage.tsx` (histórico), `tests/epjEpf.test.ts`, `tests/historicoServer.test.ts`.
- **Alterados (só acréscimos):** `server.ts` (rotas do histórico), `src/App.tsx` (gancho opcional `onFinalize` no `CreateFlowOverride` e renderização das telas), `src/types/compy.ts`, `Sidebar.tsx`, `TopBar.tsx`, `EmissionsHubPage.tsx`, `HistoryPage.tsx`, `OverviewPage.tsx` (rótulos), `package.json` (script `test`), `.gitignore` (`data/`).

### Regras de negócio

| Item | Regra |
| --- | --- |
| Produto e-PJ | `cProd` **2173** |
| Produto e-PF | código **pendente de definição**: a geração fica bloqueada. Para liberar, preencha `cProd` de `EPF` em `EPJ_EPF_PRODUTOS` (`src/lib/epjEpf.ts`). |
| Identificação | `E_PJ_[protocolo]` (e-PJ) e `E_PF_[protocolo]` (e-PF), gerada automaticamente. Protocolo: letras e números, até 30 caracteres, em maiúsculas. |
| Unidade | `qCom` = 1 (automático) |
| Objetivo | `codigoObjetivo` = `01` (Venda e-commerce) |
| Faturamento | `faturar` = `true`: o pedido é faturado e o Compy emite a NF. O número da NF é registrado no histórico quando vem no retorno; se não vier, a operação recebe o aviso "conferir NF no COMPY". |
| Preço | não enviado: o Compy aplica a própria tabela (como na mídia avulsa); o valor é conferido no `vTot` |
| Desconto | vazio ou zero = sem desconto. Valores > 0 são validados, mas a geração fica **bloqueada** até confirmar o nome do campo no `ws.SavePedido` (`EPJ_EPF_CAMPO_DESCONTO`). |
| Cliente | CPF/CNPJ com dígito verificador (`cpf`/`cpfFaturamento` ou `cnpj`/`cnpjFaturamento`) |
| Pagamento | `dupList` com `codigoCobranca` (padrão `1`), igual aos demais módulos |
| Vencimento | de hoje até **+5 dias** |
| Usuário | campo "Usuário responsável" (o mesmo operador da Gestão de Empenhos), obrigatório e gravado em cada operação |

### Nota fiscal (faturamento e download)

- O pedido vai com `faturar: true`, e o Compy emite a NF.
- **Download:** a NF é procurada nas respostas OK do `ws.Titulo` e do `ws.Pedido`, em campos cujo nome indique NF (contém `danfe`, `nfe` ou `notaFiscal`, ou começa/termina com `nf`), com valor em link `http(s)`, `data:`, PDF em base64 ou XML da NF-e. O nome exato do campo ainda não foi confirmado com uma resposta real: o campo encontrado fica registrado no histórico (ex.: "campo linkDanfe"). O download usa a mesma estratégia do boleto (com CORS bloqueado, abre em outra aba).
- **Na geração:** quadro "Nota fiscal" com o botão **Baixar NF** quando o arquivo vier no retorno.
- **No histórico:** botão **Baixar NF** quando o arquivo tiver vindo no retorno. O número da NF (`nNF`, `numeroNF`, etc.) é gravado quando vier.
- **Situação atual (confirmada com o COMPY real):** o `ws.Pedido` e o `ws.Titulo` **não retornam a NF**. O DANFSe é gerado pela tela do ERP a cada clique (endereço temporário, sessão do usuário). Por isso o download é **manual**: o Hub mostra "NF emitida pelo COMPY. Baixe no ERP: Pedidos → [pedido] → coluna Nota", com botão para copiar o número do pedido. A detecção acima fica pronta para quando a API passar a devolver a nota (pedido aberto à Safeweb).

### Fluxo

1. Validação na tela.
2. Registro **pendente** no histórico do servidor. O servidor recusa (409) se já houver pedido **confirmado** ou operação **pendente** para o mesmo produto + protocolo. A tentativa bloqueada também é registrada (status falha).
3. Fluxo compartilhado da emissão de títulos: pré-checagem `ws.Pedido` → `ws.SavePedido` → conferência `ws.Pedido` → `ws.Titulo`.
4. Ao final, o registro é atualizado com o status, o retorno do Compy, o erro e a execução completa (chamadas).

### Status

- **Sucesso:** o pedido apareceu na conferência `ws.Pedido` (não basta o `ws.SavePedido` responder OK).
- **Falha:** nada foi gravado com certeza (validação, pedido já existente, recusa do Compy, ou o `ws.SavePedido` não foi enviado).
- **Pendente:** o `ws.SavePedido` foi enviado sem confirmação definitiva (timeout, erro de rede/5xx, pedido ainda não visível ou execução interrompida). Nova tentativa fica bloqueada até usar **Verificar no COMPY** no histórico: encontrado → sucesso; "Nenhum pedido encontrado" → falha (nova tentativa liberada); erro de comunicação → continua pendente.

### Persistência do histórico

- Rotas no Express: `GET /api/epj-epf/historico`, `POST /api/epj-epf/historico`, `PATCH /api/epj-epf/historico/:id` (o PATCH só altera status, pedido do Compy, mensagem, erro, execução e verificações).
- Arquivo JSONL **somente de acréscimo** (cada criação/atualização é uma linha), em `data/epj-epf-historico.jsonl` ou no caminho de `EPJ_EPF_HISTORICO_FILE`. Nada é apagado (trilha de auditoria).
- Sobrevive a atualizar a página, sair e entrar e reiniciar o servidor. **Requer disco persistente:** em hospedagem com sistema de arquivos efêmero (ex.: Cloud Run sem volume), aponte `EPJ_EPF_HISTORICO_FILE` para um volume montado.
- Se o histórico estiver indisponível, a geração não é iniciada.

### Testes

```bash
npm test
```
