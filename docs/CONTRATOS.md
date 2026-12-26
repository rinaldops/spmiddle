# SPMIDDLE — CONTRATOS

<a id="api-surface"></a>
## API surface

- Contratos públicos expostos aos consumidores: criação de client/rest, schema, repositories, provisioning e helpers.

<a id="query-contract"></a>
## Query contract

- Forma do query, allowlists, paginação e serialização/escaping.

<a id="schema-contract"></a>
## Schema contract

- Modelagem de listas/fields, constraints e evolução aditiva.

<a id="error-catalog"></a>
## Error catalog

- Erros tipados, códigos estáveis e regras de tradução (fail-closed).

<a id="limits"></a>
## Limits

- Limites de payload, paginação e proteções anti-abuso; comportamentos de falha segura.

<a id="provisioning"></a>
## Provisioning

- Fluxo `inspect → plan → apply → verify`, idempotência e limites (sem rollback destrutivo).

## APIs de administração (validadas apenas offline, não em tenant)

- `createPermissionsClient({ transport, allowWrites })`: leitura de permissões, grupos e níveis; escrita só com `allowWrites: true` (ADR 0006). Erros: `acl-writes-disabled`, `inheritance-active`.
- `createBatchClient({ transport, origin })`: `deleteItems(listId, ids)` exclui de forma **permanente** até 1.000 itens em uma requisição, sem conferir versão, e devolve um resultado por item; conferir todos. `createItems(listId, bodies)` devolve o `id` de cada item criado, na ordem enviada; `updateItems(listId, [{ id, etag, body }])` exige a ETag exata de cada item. O servidor abandona um lote após cerca de 90 s: usar lotes menores para escrita (ADR 0008).
- `createFieldClient({ transport, listId })` e `toSchemaField`: leitura, criação, edição e exclusão permanente de campos (ADR 0007). Erros: `confirmation-required`, `field-protected`, `concurrency-conflict`.
- `createListAdminClient({ transport })`: cria e renomeia listas/bibliotecas; `updateList` exige ETag exata; não há exclusão.
- Paginação limitada a 50 páginas (`pagination-limit`) no mesmo recurso (`pagination-invalid`).
- O provisioning não cria `Title` e ignora campos Lookup (`lookup-requires-field-client`).
