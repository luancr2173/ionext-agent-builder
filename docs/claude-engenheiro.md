# Modo "Claude do chat" — como o Claude constrói os agentes pendentes

Com `ENGINEER_MODE=claude_chat` (ou sem chave de API de LLM), o Agent Builder não chama nenhuma API paga para projetar o agente. Ele prepara tudo, grava o pedido em `builds.plan_request` e pausa com status `awaiting_engineer`. Quem escreve o plano é o Claude, no chat, pela assinatura do Luan.

## Passo a passo (para o Claude, com o conector do Supabase)

Projeto Supabase: `vejbvmgptyhijlguwgqu`.

1. Listar os pedidos:
   ```sql
   select b.id, a.name, b.created_at, b.plan_request
   from builds b join agents a on a.id = b.agent_id
   where b.status = 'awaiting_engineer'
   order by b.created_at;
   ```
2. Para cada pedido, ler `plan_request.system` (papel e playbook da Julia) e `plan_request.user` (cliente, objetivo, tom, instruções, capacidades, tools, catálogo, follow-up) e escrever o plano seguindo `plan_request.schema`:
   - `systemPrompt`: prompt completo em português, com no mínimo 200 caracteres, com as seções identidade, objetivo, como conversar, uso de cada tool, regras de segurança e transferência.
   - `toolDescriptions`: uma descrição por tool, com o nome **exato** de `plan_request.toolNames`, dizendo quando usar.
   - `followupMessages`: lista com `{nome}` onde entra o primeiro nome; fica vazia se o follow-up estiver desligado.
   - `handoffNotice`: aviso curto para a equipe.
   - `architectureNotes`: decisões, em frases curtas.
   - `warnings`: lacunas reais.
3. Gravar o plano, só se ainda estiver aguardando:
   ```sql
   update builds set plan = $plan${ ...json... }$plan$::jsonb
   where id = '<id>' and status = 'awaiting_engineer'
   returning id;
   ```
4. A construção continua sozinha na próxima consulta da tela do agente, que roda a cada 1,5 s enquanto a página está aberta: monta, valida e implanta no n8n. Se ninguém estiver com a página aberta, ela retoma quando o Luan abrir o agente.
5. Conferir depois de ~1 min:
   ```sql
   select status, error from builds where id = '<id>';
   select level, message from build_logs where build_id = '<id>' order by id;
   ```

## Regras

- Nunca inventar dados do cliente (preços, endereço, horários). O prompt manda consultar as tools.
- Não citar nomes de tools para o cliente final.
- O estilo de referência é a Julia: mensagens curtas, uma pergunta por vez e linguagem de WhatsApp.
