# IONEXT Agent Builder

Painel para configurar agentes de IA em etapas visuais. O Claude projeta o agente e o backend monta, valida e implanta o workflow no n8n pela API oficial. A arquitetura dos agentes segue a da **Julia** (antigo Neo).

## Como funciona

```
Interface (Next.js) ──► Backend (rotas /api, Vercel)
                          ├─ Supabase: agentes, clientes, fontes, builds, logs, pgvector
                          ├─ Claude: escreve o prompt, as descrições das tools e o follow-up; extrai o catálogo
                          ├─ Montador: gera só os nós das capacidades marcadas (src/lib/n8n/assemble.ts)
                          ├─ Validador: estrutura, conexões, tipos de nó e busca por segredos expostos
                          └─ API do n8n: cria ou atualiza o workflow, ativa e aponta o webhook da Evolution
```

**Workflow gerado (padrão Julia):**

1. Webhook da Evolution.
2. Leitura dos dados da mensagem.
3. Filtros: mensagem própria, grupo, robô ou resposta automática, número da Julia e número da equipe que recebe os avisos.
4. Pausa de atendimento humano, se ativa.
5. Transcrição de áudio e leitura de imagem, se ativas. Sem elas, o agente pede para o cliente escrever.
6. Buffer no Postgres com pausa de 7 s, checagem de "é a última mensagem?" e agrupamento.
7. "Digitando…".
8. AI Agent, com modelo, memória e tools.
9. Divisão da resposta em mensagens curtas e envio.
10. Follow-up por agendamento, se ativo.

**Tools disponíveis:**

- `Consultar_Site`: lê o site pelo Jina Reader, como na Julia.
- `Consultar_Catalogo` e `Consultar_Documentos`: fazem RAG neste backend.
- `Pesquisar_Internet`.
- `Verificar_Disponibilidade` e `Agendar_Reuniao`: Google Agenda.
- `Transferir_Para_Humano` e `Avisar_Equipe`.
- `Enviar_Arquivo`.

**Catálogo PDF:**

1. O PDF vai direto do navegador para o Supabase Storage, por URL assinada.
2. O texto é extraído e o Claude estrutura os produtos (nome, preço, código, categoria, atributos). PDFs escaneados o Claude lê como documento.
3. Os embeddings são gerados (OpenAI) e guardados no pgvector. A busca é híbrida, por vetor e por texto.
4. A tool do agente chama `POST /api/tools/knowledge/search` com o cabeçalho `x-agent-token`. Esse token fica só na credencial do n8n, criada pela API. O workflow guarda apenas o id da credencial.

**Atualizações sem retrabalho:**

- Se só mudar tom, instruções ou modelo, o backend troca apenas o prompt no workflow existente.
- Se mudarem capacidades ou o canal, o workflow é reconstruído com o mesmo id no n8n, sem duplicar.
- Se o catálogo for trocado, não é preciso reconstruir nada, porque a busca é feita ao vivo.
- Cada build guarda o JSON do workflow, o que funciona como versionamento, e o JSON pode ser baixado.

## Preparação (uma vez)

1. Rode as migrations de `supabase/migrations`, em ordem, no SQL Editor do Supabase.
2. Rode `n8n/setup.sql` no Postgres usado pelo n8n (o mesmo da Julia).
3. Crie seu usuário em Supabase → Authentication → Users e libere o acesso: `insert into private.staff (user_id) select id from auth.users where email = 'seu@email';`. Sem isso, o Builder responde 403.
4. Preencha as variáveis de `.env.example` na Vercel. Os ids de credenciais já vêm preenchidos com os da Julia (OpenRouter, Gemini, Postgres, Evolution e Google Agenda).
5. Os tipos e versões dos nós foram alinhados com o workflow ativo da Julia e validados no seu n8n em 08/12/2026 (`src/lib/n8n/versions.ts`).

**Stack dos agentes (igual à Julia):** LLM via OpenRouter, transcrição com Gemini, envio pelo nó Evolution API. As chamadas diretas à Evolution usam o `server_url` e a `apikey` que chegam no próprio webhook, então nenhuma chave fica gravada no workflow.

## Desenvolvimento

```bash
npm install
cp .env.example .env.local
npm run dev
npx vitest run   # testes do montador e do validador de workflows
```

## Banco do app do cliente

`0002_app_clientes.sql` guarda empresas, planos, contrato, mês grátis, ativação e ajustes da IA. O cliente só lê as próprias linhas; toda escrita passa pelas funções `app_*`, que calculam preço e datas no servidor. O mês grátis começa em `app_activate`, só nos planos com fidelidade, vem antes do prazo dela e vale uma vez por CPF ou CNPJ (migration `0010`).

```bash
PGHOST=/tmp/pg PGPORT=54329 PGUSER=postgres scripts/test-migrations.sh   # só em Postgres local
```

## App do cliente (`/app`)

O dono da empresa cria a conta, cadastra a empresa e personaliza a IA em cinco etapas. Tudo é salvo por `app_create_company` e `app_save_agent`. O teste da IA ainda não existe no app.

Taxa, tempos e chave Pix ficam na etapa de funções (`config.pedidos` e `config.pix`), só quando a função está ligada. O Pix exige Pedidos: a tela liga os dois juntos e `app_quote` recusa o Pix sozinho.

Quem conclui as cinco etapas vira um rascunho no Builder quando alguém da equipe abre a lista de agentes (`/api/app-clients`, regras em `src/lib/cliente/builder.ts`). O PDF e as respostas longas entram como fontes. Enquanto o agente não foi implantado, o que o cliente muda no app entra sozinho; depois, a equipe vê o antes e depois e escolhe o que aplicar. `company_agents.importado` guarda o último cadastro levado (migration `0008`, que vai antes do deploy).

No Supabase Auth, a lista de URLs permitidas precisa ter `https://<domínio>/app/auth`, para onde apontam os links de confirmação e de nova senha. Antes de receber clientes, configure um SMTP próprio: o envio padrão do Supabase é só para teste.

## Contratação e mensalidade (Asaas)

A contratação só abre no app com `ASAAS_API_KEY` e `CONTRATACAO_ABERTA=sim`. Sem isso, o resumo continua dizendo que ainda não abriu. Fechar de novo só barra clientes novos: quem já contratou continua pagando.

1. O cliente escolhe plano e forma em `/app/contratar`. `app_accept_contract` calcula o preço e guarda o aceite com a versão do texto (`src/lib/cobranca/contrato.ts`).
2. A equipe constrói o agente e toca em **Colocar no ar**, na lista de agentes. `app_staff_go_live` recusa funções diferentes das contratadas e começa o mês grátis (no mensal, a cobrança).
3. Pix e boleto são cadastrados no Asaas nessa hora, com a primeira cobrança depois do mês grátis, quando houver. No cartão, o cliente abre a tela do Asaas por `/app/pagamento`; os dados do cartão nunca passam por este servidor.
4. O webhook (`/api/webhooks/asaas`) só diz qual cliente mudou. `conciliar` lê a situação de volta na API, então aviso repetido, fora de ordem ou perdido não estraga nada. Abrir a lista de agentes ou a tela de pagamento também concilia.

Atraso não desliga o agente sozinho: a equipe vê "Pagamento em atraso" e decide. Só são apagadas no Asaas as assinaturas criadas pelo app.

Quem sai antes do fim da fidelidade, a pedido ou por falta de pagamento, paga multa: `app_plans.multa_pct` por cento das mensalidades que faltam vencer (`private.exit_fee`). O percentual é copiado para o contrato no aceite, e o valor é fixado no dia do pedido. Ao encerrar, a equipe escolhe entre cobrar pelo Asaas e dispensar.

**Para ligar:** migration `0009` antes do deploy; `ASAAS_API_KEY` na Vercel (o endereço de teste ou produção sai da chave) e um novo deploy; em **Integrações**, toque em **Ligar aviso**, que cadastra o webhook no Asaas; por último, `CONTRATACAO_ABERTA=sim` e outro deploy. Trocou a chave? Ligue o aviso de novo.

## Pedidos e orçamentos (`order_capture`)

A IA informa itens e quantidades; `/api/tools/orders` busca o preço no catálogo, soma e grava em `agent_orders`. O pedido só é registrado quando a confirmação vem numa mensagem posterior ao resumo. Depois do agente, o fluxo busca pedidos confirmados e avisa o WhatsApp da equipe; se o envio falhar, tenta de novo na próxima mensagem recebida. Item sem preço único e claro no catálogo entra como "preço a confirmar" e fica fora do total.

A taxa fixa de entrega (`orders.deliveryFee`) entra no total. Vazia, a taxa fica "a confirmar".

Os tempos aproximados de preparo e de entrega (`orders.prepTime` e `orders.deliveryTime`) vão para o cliente quando o pedido é confirmado e para o aviso da equipe. Vazios, o agente não informa prazo. Mudar no Builder vale na hora.

## Cobrança por Pix (`pix_charge`)

Quando o cliente confirma um pedido com valor fechado (todos os itens com preço, e retirada ou entrega com taxa fixa), o servidor gera o Pix copia e cola com o total e o código do pedido (`src/lib/orders/pix.ts`), e o fluxo o envia em mensagem própria depois da resposta. O código nunca passa pela IA. Chave e taxa são lidas na hora da configuração do agente, sem reconstruir.

O pedido só é liberado para o preparo depois do comprovante. Quando o cliente manda uma foto ou um PDF, o Gemini copia os dados e o servidor confere (`src/lib/orders/receipt.ts`): Pix concluído, valor igual ao do pedido, recebedor, data depois do pedido e código da transação que nunca foi usado. Se tudo bate, a equipe recebe "pode preparar"; se não, recebe o motivo e o pedido continua parado. **A conferência é do comprovante, e não do banco:** uma falsificação bem feita passa. Confirmação pelo banco exige uma empresa de pagamento (Mercado Pago, Asaas etc.).
