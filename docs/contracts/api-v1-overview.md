# 🌐 Contratos REST v1 (`api-v1-overview.md`)

> **Versão do Contrato:** `v1.5-frozen` (Semanas 1–6 + Payouts `v1.1` + Disputes/Webhook Lifecycle/Risk Batch `v1.2` + Transfers/Statement CSV/Admin Merchants/Risk Explain/Webhook Ping & Summary `v1.3` + Audit Logs/Account Freeze/Outbox Ops/Risk Simulate Thresholds/Webhook Export & Endpoint Stats `v1.4` + Payment Links/Admin Operators & RBAC/Risk Drift Check/Webhook Subscriptions & Delivery Detail `v1.5` congelados)  
> **Especificação OpenAPI (`ledger-core-api`):** [openapi-ledger-core-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-ledger-core-v1.yaml)  
> **Especificação OpenAPI (`risk-engine-ai`):** [openapi-risk-engine-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-risk-engine-v1.yaml)  
> **Especificação OpenAPI (`webhook-dispatcher`):** [openapi-webhook-dispatcher-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-webhook-dispatcher-v1.yaml)  
> **Fixture de Contrato Cruzado (`risk-engine-ai`):** [risk-evaluate-contract.json](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/contract-samples/risk-evaluate-contract.json)  
> **Responsável:** Chat 01 (Arquiteto de Software & Contratos)  
> **Padrão de Erro:** RFC 7807 / RFC 9457 (`application/problem+json`)

---

## 1. Convenções Globais

1. **Base Paths por Serviço:**
   - `ledger-core-api` (`:8080`): `/api/v1/...`
   - `risk-engine-ai` (`:8001`): `/v1/...` (além de `/health` e `/metrics`)
   - `webhook-dispatcher` (`:8082`): `/api/v1/...`
2. **Precisão Monetária:**
   - Todos os valores financeiros usam **centavos inteiros** (`BIGINT` no PostgreSQL, `long` em Java, `int` em Python, `number` inteiro em TypeScript). **É estritamente proibido usar `float` ou `double` para dinheiro.**
   - Moeda em código ISO-4217 (`currency`: `"BRL"` por padrão).
   - Taxas percentuais e percentuais de split em *basis points* inteiros (`defaultFeeBps`, `percentageBps`, ex.: `250` = `2.50%`, `2000` = `20.00%`).
3. **Convenções de Naming e Transporte (Congeladas):**
   - **Serviços Java (`ledger-core-api` e `webhook-dispatcher`):** todos os payloads JSON usam **`camelCase`** (`amountCents`, `platformFeeCents`, `accessToken`, `totalElements`).
   - **Serviço Python (`risk-engine-ai`):** os contratos de avaliação `POST /v1/risk/evaluate`, `POST /v1/risk/evaluate/batch`, `POST /v1/risk/explain`, `POST /v1/risk/simulate-thresholds`, `POST /v1/risk/drift-check` e o catálogo `GET /v1/risk/rules` usam **`snake_case`** (`payment_id`, `merchant_id`, `payer_id`, `amount_cents`, `payment_method`, `ip_country`, `velocity_1h`, `hour_of_day`, `account_age_days`, `risk_score`, `reason_codes`, `model_version`, `review_threshold`, `block_threshold`, `drift_detected`, `overall_severity`), com mapeamento explícito no cliente HTTP do `ledger-core-api`.
   - **Replay de DLQ (`webhook-dispatcher`):** o identificador de rota oficial é **`{deliveryId}`** (`POST /api/v1/webhooks/dlq/{deliveryId}/replay`).
   - **Stream SSE (`GET /api/v1/stream/events`):** o `web-console` deve consumir o stream via `fetch()` + `ReadableStream` enviando o header `Authorization: Bearer <jwt>` (pois a API `EventSource` nativa do browser não suporta headers de autenticação customizados).
4. **Datas e Identificadores:**
   - IDs de negócio em `UUID` (`UUID v4` ou `UUID v7` ordenável).
   - Timestamps em ISO-8601 UTC (`2026-11-20T22:30:00Z`).
5. **Headers Padrão:**
   - `Authorization: Bearer <jwt>` — obrigatório para endpoints do Console Web / Operadores (`ADMIN`, `ANALYST`, `VIEWER`).
   - `X-API-Key: <merchant_api_key>` — obrigatório para integrações S2S de merchants (`GET /api/v1/merchants/me`, `POST /api/v1/payments`, `POST /api/v1/payments/{id}/refunds`, `POST /api/v1/payouts`, `GET /api/v1/payouts`, `GET /api/v1/payouts/{id}`, `POST /api/v1/disputes`, `GET /api/v1/disputes`, `GET /api/v1/disputes/{disputeId}`, `POST /api/v1/payment-links`, `GET /api/v1/payment-links`, `GET /api/v1/payment-links/{id}`, `GET /api/v1/payment-links/code/{code}`, `PATCH /api/v1/payment-links/{id}/deactivate`, `POST /api/v1/payment-links/{code}/checkout`).
   - `Idempotency-Key: <uuid_ou_chave_unica>` — **obrigatório** em `POST /api/v1/payments`, `POST /api/v1/payments/{id}/refunds`, `POST /api/v1/payouts`, `POST /api/v1/disputes`, `POST /api/v1/transfers` e `POST /api/v1/payment-links/{code}/checkout`.
   - `X-Correlation-Id: <uuid>` — opcional na entrada (gerado automaticamente pelo filtro HTTP se ausente), sempre devolvido no header da resposta e propagado nos logs, banco, cliente Python, RabbitMQ e SSE.
   - `X-Idempotent-Replay: true` — header informativo devolvido quando `POST /api/v1/payments`, `POST /api/v1/payments/{id}/refunds`, `POST /api/v1/payouts`, `POST /api/v1/disputes`, `POST /api/v1/transfers` ou `POST /api/v1/payment-links/{code}/checkout` retorna resposta cacheada de replay idêntico.
   - `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (Unix epoch em segundos) — devolvidos em toda resposta autenticada via `X-API-Key` (acompanhados de `Retry-After` em segundos no `HTTP 429`).
   - `X-LedgerPulse-Signature: t=<unix_epoch>,v1=<hmac_sha256_hex>` — enviado pelo `webhook-dispatcher` em toda entrega HTTP de webhook.
6. **Wrapper Padrão de Paginação:**
   - Todos os endpoints paginados (`GET /api/v1/accounts`, `GET /api/v1/ledger/transactions`, `GET /api/v1/payments`, etc.) aceitam `?page=0&size=20` (com `size` máximo `100`) e devolvem exatamente este envelope:

```json
{
  "items": [],
  "page": 0,
  "size": 20,
  "totalElements": 0,
  "totalPages": 0
}
```

---

## 2. Catálogo Padrão de Erros — RFC 7807 `ProblemDetail` (`application/problem+json`)

Todas as respostas `4xx` e `5xx` dos serviços Java devem retornar `Content-Type: application/problem+json` seguindo a estrutura abaixo (a propriedade `errors` é incluída quando houver erros de validação por campo):

| Código Slug (`type`) | URI Oficial `type` | HTTP Status | `title` Padrão | Quando Ocorre |
| :--- | :--- | :---: | :--- | :--- |
| `validation-error` | `https://ledgerpulse.dev/errors/validation-error` | `400` | `Validation Error` | Bean Validation falhou, JSON inválido, header obrigatório ausente (`Idempotency-Key`) ou regra de domínio de entrada inválida (ex.: soma de splits > valor bruto). |
| `invalid-credentials` | `https://ledgerpulse.dev/errors/invalid-credentials` | `401` | `Invalid Credentials` | Email ou senha incorretos no `POST /api/v1/auth/login`. |
| `unauthorized` | `https://ledgerpulse.dev/errors/unauthorized` | `401` | `Unauthorized` | JWT ausente/expirado/inválido ou `X-API-Key` ausente/inválida. |
| `forbidden` | `https://ledgerpulse.dev/errors/forbidden` | `403` | `Forbidden` | Usuário autenticado sem a role exigida (ex.: `ANALYST`/`VIEWER` em rota exclusiva `ADMIN`) ou acesso a recurso de outro merchant. |
| `resource-not-found` | `https://ledgerpulse.dev/errors/resource-not-found` | `404` | `Resource Not Found` | Entidade (`account`, `payment`, `payout`, `dispute`, `ledgerTransaction`, `merchant`, `webhookEndpoint`, `webhookDelivery`) não encontrada. |
| `idempotency-conflict` | `https://ledgerpulse.dev/errors/idempotency-conflict` | `409` | `Idempotency Key Conflict` | **Decisão congelada (`409` em vez de `422`):** mesma `Idempotency-Key` reutilizada com payload divergente (ou requisição concorrente ainda em processamento). |
| `invalid-payment-state` | `https://ledgerpulse.dev/errors/invalid-payment-state` | `409` | `Invalid Payment State` | Transição de estado inválida, tentativa de decisão manual quando o pagamento não se encontra em `MANUAL_REVIEW` ou tentativa de resolver disputa quando não está em `OPEN`. |
| `invalid-delivery-state` | `https://ledgerpulse.dev/errors/invalid-delivery-state` | `409` | `Invalid Delivery State` | Tentativa de replay manual na DLQ quando a entrega não se encontra no estado `DLQ`. |
| `optimistic-lock-conflict` | `https://ledgerpulse.dev/errors/optimistic-lock-conflict` | `409` | `Optimistic Lock Conflict` | Colisão de `@Version` em atualização concorrente de conta ou pagamento. |
| `rate-limit-exceeded` | `https://ledgerpulse.dev/errors/rate-limit-exceeded` | `429` | `Rate Limit Exceeded` | Limite do Token Bucket no Redis excedido para a `X-API-Key`. |
| `internal-error` | `https://ledgerpulse.dev/errors/internal-error` | `500` | `Internal Server Error` | Falha inesperada não tratada (sem vazar stacktrace ou segredos ao cliente). |

### Exemplo Canônico (`400 validation-error`)

```json
{
  "type": "https://ledgerpulse.dev/errors/validation-error",
  "title": "Validation Error",
  "status": 400,
  "detail": "Um ou mais campos da requisição são inválidos.",
  "instance": "/api/v1/payments",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "timestamp": "2026-11-20T22:30:00Z",
  "errors": [
    {
      "field": "amountCents",
      "message": "must be greater than 0"
    }
  ]
}
```

### Exemplo Canônico (`409 idempotency-conflict`)

```json
{
  "type": "https://ledgerpulse.dev/errors/idempotency-conflict",
  "title": "Idempotency Key Conflict",
  "status": 409,
  "detail": "Idempotency-Key já utilizada anteriormente com payload divergente.",
  "instance": "/api/v1/payments",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "timestamp": "2026-11-20T22:30:00Z"
}
```

### Exemplo Canônico (`429 rate-limit-exceeded`)

> Acompanhado dos headers `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, `X-RateLimit-Reset` (Unix epoch segundos) e `Retry-After`.

```json
{
  "type": "https://ledgerpulse.dev/errors/rate-limit-exceeded",
  "title": "Rate Limit Exceeded",
  "status": 429,
  "detail": "Limite de requisições do Token Bucket excedido para a X-API-Key informada.",
  "instance": "/api/v1/payments",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "timestamp": "2026-11-24T14:30:00Z"
}
```

---

## 3. Mapa de Endpoints — `ledger-core-api` (`:8080`)

| Domínio | Semana | Método & Rota | Auth / Role | Resumo |
| :--- | :---: | :--- | :--- | :--- |
| **Health** | `S1` | `GET /api/v1/health` | Público | Status operacional e versão da aplicação. |
| **Auth** | `S1` | `POST /api/v1/auth/login` | Público | Autentica operador e emite JWT + perfil (`ADMIN`, `ANALYST`, `VIEWER`). |
| **Auth** | `S1` | `GET /api/v1/auth/me` | JWT | Retorna dados e papel do operador autenticado. |
| **Admin** | `S1` | `GET /api/v1/admin/status` | JWT (`ADMIN`) | Endpoint exclusivo de verificação RBAC `ADMIN` (`403` para `ANALYST`/`VIEWER`). |
| **Admin Merchants** | `v1.3` | `GET /api/v1/admin/merchants` | JWT (`ADMIN`) | Lista merchants paginados (`apiKeyFingerprint` 8 hex + `...`, sem hash/chave em texto puro). |
| **Admin Merchants** | `v1.3` | `POST /api/v1/admin/merchants` | JWT (`ADMIN`) | Cria merchant, provisiona conta `MERCHANT` BRL e gera `lp_live_<48 hex>` (*one-time reveal*). |
| **Admin Merchants** | `v1.3` | `PATCH /api/v1/admin/merchants/{merchantId}/status` | JWT (`ADMIN`) | Alterna status do merchant (`ACTIVE` ↔ `SUSPENDED`). |
| **Admin Merchants** | `v1.3` | `POST /api/v1/admin/merchants/{merchantId}/rotate-api-key` | JWT (`ADMIN`) | Rotaciona `X-API-Key` (`lp_live_<48 hex>`, *one-time reveal*) e incrementa métrica. |
| **Admin Audit** | `v1.4` | `GET /api/v1/admin/audit-logs` | JWT (`ADMIN`/`ANALYST`) | Lista trilha imutável de auditoria de operadores (`VIEWER`/`MERCHANT` → `403`). |
| **Admin Audit** | `v1.4` | `GET /api/v1/admin/audit-logs/export.csv` | JWT (`ADMIN`/`ANALYST`) | Exporta trilha imutável de auditoria em `text/csv; charset=UTF-8`. |
| **Admin Outbox** | `v1.4` | `GET /api/v1/admin/outbox/summary` | JWT (`ADMIN`/`ANALYST`) | Totais consolidados do Outbox (`total`, `PENDING`, `PUBLISHED`, `FAILED`). |
| **Admin Outbox** | `v1.4` | `GET /api/v1/admin/outbox/events` | JWT (`ADMIN`/`ANALYST`) | Lista eventos do Outbox paginados com filtros (`status`, `eventType`, `aggregateType`). |
| **Admin Outbox** | `v1.4` | `POST /api/v1/admin/outbox/events/{eventId}/requeue` | JWT (`ADMIN`) | Reenfileira evento `FAILED` → `PENDING`, zera `attempts` e audita (`409` se != `FAILED`). |
| **Admin Outbox** | `v1.4` | `POST /api/v1/admin/outbox/requeue-failed` | JWT (`ADMIN`) | Reenfileira em lote até `100` eventos em `FAILED` para `PENDING` e audita. |
| **Admin Users** | `v1.5` | `GET /api/v1/admin/users` | JWT (`ADMIN`) | Lista operadores internos paginados com filtros `role`/`status` (nunca expõe `passwordHash`). |
| **Admin Users** | `v1.5` | `POST /api/v1/admin/users` | JWT (`ADMIN`) | Cria operador interno (`BCrypt`), audita `USER_CREATED` (`400` se email duplicado). |
| **Admin Users** | `v1.5` | `PATCH /api/v1/admin/users/{userId}/role` | JWT (`ADMIN`) | Altera role (`ADMIN`/`ANALYST`/`VIEWER`), protege auto-rebaixamento e audita `USER_ROLE_CHANGED`. |
| **Admin Users** | `v1.5` | `PATCH /api/v1/admin/users/{userId}/status` | JWT (`ADMIN`) | Altera status (`ACTIVE`/`INACTIVE`), protege auto-inativação e audita `USER_STATUS_CHANGED`. |
| **Merchants** | `S1` | `GET /api/v1/merchants/me` | `X-API-Key` | Retorna dados do merchant autenticado via API Key. |
| **Accounts** | `S2` | `POST /api/v1/accounts` | JWT (`ADMIN`) | Cria conta (`MERCHANT`, `PLATFORM_FEE`, `ESCROW`, `RECIPIENT`) com saldo inicial `0`. |
| **Accounts** | `S2` | `GET /api/v1/accounts` | JWT | Lista contas paginadas com saldos em centavos (`availableBalanceCents`, `pendingBalanceCents`). |
| **Accounts** | `S2` | `GET /api/v1/accounts/{id}` | JWT | Detalhes da conta e `version` de concorrência otimista. |
| **Accounts** | `v1.4` | `PATCH /api/v1/accounts/{id}/status` | JWT (`ADMIN`) | Congela/desbloqueia conta (`ACTIVE` ↔ `BLOCKED`), grava auditoria e SSE `account.status_changed`. |
| **Accounts** | `v1.3` | `GET /api/v1/accounts/{id}/statement.csv` | JWT | Exporta extrato contábil completo da conta em `text/csv; charset=UTF-8`. |
| **Ledger** | `S2` | `GET /api/v1/ledger/transactions` | JWT | Lista transações contábeis paginadas com filtros. |
| **Ledger** | `S2` | `GET /api/v1/ledger/transactions/{id}` | JWT | Detalha todas as `ledger_entries` (`DEBIT`/`CREDIT`) provando balanço zerado. |
| **Payments** | `S2` | `POST /api/v1/payments` | `X-API-Key` ou JWT + `Idempotency-Key` | Cria cobrança, calcula risco, executa Split + Ledger + Outbox. |
| **Payments** | `S2` | `GET /api/v1/payments` | JWT | Lista pagamentos paginados com filtros por `status`, `merchantId` e período. |
| **Payments** | `S2` | `GET /api/v1/payments/{id}` | JWT ou `X-API-Key` | Consulta pagamento, split calculado, score de risco e `reasonCodes`. |
| **Risk Review** | `S3` | `GET /api/v1/risk/reviews` | JWT (`ANALYST`/`ADMIN`) | Fila paginada de pagamentos em `MANUAL_REVIEW`. |
| **Risk Review** | `S3` | `POST /api/v1/risk/reviews/{paymentId}/decision` | JWT (`ANALYST`/`ADMIN`) | Analista decide `APPROVE` ou `DECLINE` com justificativa. |
| **Dashboard** | `S5` | `GET /api/v1/dashboard/summary` | JWT | KPIs executivos e série horária (TPV, aprovação, risco médio, estornos). |
| **Refunds** | `S5` | `POST /api/v1/payments/{id}/refunds` | `X-API-Key` ou JWT (`ADMIN`/`ANALYST`) + `Idempotency-Key` | Estorno total ou parcial com lançamentos compensatórios imutáveis. |
| **Refunds** | `S5` | `GET /api/v1/payments/{id}/refunds` | JWT ou `X-API-Key` | Lista estornos de um pagamento ordenados por `createdAt DESC`. |
| **Reconciliation** | `S5` | `POST /api/v1/reconciliation/run` | JWT (`ADMIN`) | Dispara conciliação contábil sob demanda (`201 Created`). |
| **Reconciliation** | `S5` | `GET /api/v1/reconciliation/reports` | JWT | Lista relatórios periódicos de conciliação (`PageResponse`). |
| **Reconciliation** | `S5` | `GET /api/v1/reconciliation/export.csv` | JWT | Exporta relatórios de conciliação em `text/csv; charset=UTF-8`. |
| **SSE Stream** | `S5` | `GET /api/v1/stream/events` | JWT (via `fetch` `ReadableStream`) | Stream `text/event-stream` em tempo real para o Dashboard Executivo. |
| **Payouts** | `v1.1` | `POST /api/v1/payouts` | `X-API-Key` ou JWT (`ADMIN`/`ANALYST`) + `Idempotency-Key` | Executa saque/liquidação bancária com tarifa, partidas dobradas (`MERCHANT_PAYOUT`) e Outbox (`payout.settled`). |
| **Payouts** | `v1.1` | `GET /api/v1/payouts` | JWT ou `X-API-Key` | Lista payouts paginados (`PageResponse`) ordenados por `createdAt DESC`. |
| **Payouts** | `v1.1` | `GET /api/v1/payouts/{id}` | JWT ou `X-API-Key` | Consulta detalhes de um payout por ID (validando ownership quando `X-API-Key`). |
| **Disputes** | `v1.2` | `POST /api/v1/disputes` | `X-API-Key` ou JWT (`ADMIN`/`ANALYST`) + `Idempotency-Key` | Abre disputa/chargeback, aplica retenção `DISPUTE_HOLD` (`DEBIT MERCHANT` -> `CREDIT ESCROW`), grava Outbox (`dispute.opened`) e SSE. |
| **Disputes** | `v1.2` | `GET /api/v1/disputes` | JWT ou `X-API-Key` | Lista disputas paginadas (`PageResponse`) com filtros `status`, `paymentId` e `reasonCode` (tenant-scoped para `X-API-Key`). |
| **Disputes** | `v1.2` | `GET /api/v1/disputes/{disputeId}` | JWT ou `X-API-Key` | Consulta detalhes de uma disputa por ID (validando ownership quando `X-API-Key`). |
| **Disputes** | `v1.2` | `POST /api/v1/disputes/{disputeId}/resolve` | JWT (`ADMIN`/`ANALYST`) | Resolve disputa `OPEN` como `WON` (`DISPUTE_RELEASE`) ou `LOST` (+ `DISPUTE_FEE` opcional de `1500` centavos) e emite `dispute.resolved`. |
| **Transfers** | `v1.3` | `POST /api/v1/transfers` | JWT (`ADMIN`/`ANALYST`) + `Idempotency-Key` | Executa transferência interna (`INTERNAL_TRANSFER`) entre contas `MERCHANT`/`RECIPIENT`, grava Outbox/SSE (`transfer.completed`). (`VIEWER`/`MERCHANT` → `403`). |
| **Transfers** | `v1.3` | `GET /api/v1/transfers` | JWT | Lista transferências internas paginadas (`PageResponse`), com filtro opcional `accountId`. |
| **Transfers** | `v1.3` | `GET /api/v1/transfers/{transferId}` | JWT | Consulta detalhes de uma transferência interna por ID. |
| **Payment Links** | `v1.5` | `POST /api/v1/payment-links` | `X-API-Key` ou JWT (`ADMIN`/`ANALYST`) | Cria Hosted Payment Link com valor fixo em centavos, expiração e limite de usos (`VIEWER` → `403`), audita `PAYMENT_LINK_CREATED`. |
| **Payment Links** | `v1.5` | `GET /api/v1/payment-links` | JWT ou `X-API-Key` | Lista links paginados com filtros `status`/`merchantId` (tenant-scoped para `MERCHANT`). |
| **Payment Links** | `v1.5` | `GET /api/v1/payment-links/{id}` | JWT ou `X-API-Key` | Consulta link por ID (validando ownership quando `X-API-Key`). |
| **Payment Links** | `v1.5` | `GET /api/v1/payment-links/code/{code}` | JWT ou `X-API-Key` | Consulta link pelo código público `code` (validando ownership quando `X-API-Key`). |
| **Payment Links** | `v1.5` | `PATCH /api/v1/payment-links/{id}/deactivate` | `X-API-Key` (dono) ou JWT (`ADMIN`/`ANALYST`) | Desativa link (`status = DISABLED`), audita `PAYMENT_LINK_DEACTIVATED`. (`VIEWER`/outro merchant → `403`). |
| **Payment Links** | `v1.5` | `POST /api/v1/payment-links/{code}/checkout` | `X-API-Key` (dono) ou JWT (`ADMIN`/`ANALYST`) + `Idempotency-Key` | Valida link `ACTIVE`/prazo/método/`maxUses` e delega criação idempotente de pagamento (`PaymentService.createPayment`), atualizando `currentUses` se `!replayed`. |

---

## 4. Payloads JSON Congelados — `v1.0`, `v1.1`, `v1.2`, `v1.3`, `v1.4` & `v1.5` (`ledger-core-api`)

> Os contratos detalhados abaixo correspondem ao arquivo OpenAPI [openapi-ledger-core-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-ledger-core-v1.yaml).

### 4.1 `GET /api/v1/health` (Público)

**Response `200 OK`:**
```json
{
  "status": "UP",
  "service": "ledger-core-api",
  "version": "0.1.0",
  "timestamp": "2026-11-20T22:30:00Z"
}
```

### 4.2 `POST /api/v1/auth/login` (Público)

**Request:**
```json
{
  "email": "admin@ledgerpulse.dev",
  "password": "LedgerPulse@2026"
}
```

**Response `200 OK`:**
```json
{
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresInSeconds": 3600,
  "user": {
    "id": "11111111-1111-4111-8111-111111111111",
    "name": "LedgerPulse Admin",
    "email": "admin@ledgerpulse.dev",
    "role": "ADMIN"
  }
}
```

**Response `401 Unauthorized` (`application/problem+json`):**
```json
{
  "type": "https://ledgerpulse.dev/errors/invalid-credentials",
  "title": "Invalid Credentials",
  "status": 401,
  "detail": "Credenciais inválidas para o email informado.",
  "instance": "/api/v1/auth/login",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "timestamp": "2026-11-20T22:30:00Z"
}
```

### 4.3 `GET /api/v1/auth/me` (Header `Authorization: Bearer <jwt>`)

**Response `200 OK`:**
```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "name": "LedgerPulse Admin",
  "email": "admin@ledgerpulse.dev",
  "role": "ADMIN"
}
```

### 4.4 `GET /api/v1/admin/status` (Header `Authorization: Bearer <jwt>`, role `ADMIN` exclusiva)

- Sem token ou token inválido → `401 Unauthorized` (`unauthorized`)
- Token válido com role `ANALYST` ou `VIEWER` → `403 Forbidden` (`forbidden`)

**Response `200 OK`:**
```json
{
  "status": "OK",
  "scope": "ADMIN",
  "checkedAt": "2026-11-20T22:30:00Z"
}
```

### 4.5 `GET /api/v1/merchants/me` (Header `X-API-Key: <merchant_api_key>`)

- Sem `X-API-Key` ou chave desconhecida/suspensa → `401 Unauthorized` (`unauthorized`)

**Response `200 OK`:**
```json
{
  "id": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "name": "Acme Fintech Store",
  "defaultFeeBps": 250,
  "status": "ACTIVE"
}
```

### 4.6 `POST /api/v1/accounts` (JWT `ADMIN`)

**Request:**
> `merchantId` é obrigatório para `MERCHANT` e `RECIPIENT`, e opcional (`null`) para contas sistêmicas globais (`PLATFORM_FEE`, `ESCROW`).

```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "accountType": "RECIPIENT",
  "holderName": "Partner Seller Alpha",
  "currency": "BRL"
}
```

**Response `201 Created`:**
```json
{
  "id": "22222222-2222-4222-8222-222222222222",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "accountType": "RECIPIENT",
  "holderName": "Partner Seller Alpha",
  "currency": "BRL",
  "availableBalanceCents": 0,
  "pendingBalanceCents": 0,
  "status": "ACTIVE",
  "version": 0,
  "createdAt": "2026-11-20T22:30:00Z",
  "updatedAt": "2026-11-20T22:30:00Z"
}
```

### 4.7 `GET /api/v1/accounts` e `GET /api/v1/accounts/{id}` (JWT)

**Query params opcionais (`GET /api/v1/accounts`):** `page` (`0`), `size` (`20`), `accountType`, `merchantId`.

**Response `200 OK` (`GET /api/v1/accounts`):**
```json
{
  "items": [
    {
      "id": "22222222-2222-4222-8222-222222222222",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "accountType": "RECIPIENT",
      "holderName": "Partner Seller Alpha",
      "currency": "BRL",
      "availableBalanceCents": 3000,
      "pendingBalanceCents": 0,
      "status": "ACTIVE",
      "version": 1,
      "createdAt": "2026-11-20T22:30:00Z",
      "updatedAt": "2026-11-20T22:31:05Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

**Response `200 OK` (`GET /api/v1/accounts/{id}`):** retorna o mesmo objeto de conta acima (ou `404 resource-not-found`).

### 4.8 `GET /api/v1/ledger/transactions` e `GET /api/v1/ledger/transactions/{id}` (JWT)

**Query params opcionais (`GET /api/v1/ledger/transactions`):** `page` (`0`), `size` (`20`), `accountId`, `referenceType`, `referenceId`, `from`, `to`.

**Response `200 OK` (`GET /api/v1/ledger/transactions`):**
```json
{
  "items": [
    {
      "id": "f9e8d7c6-5b4a-4321-8765-112233445566",
      "referenceType": "PAYMENT_SETTLEMENT",
      "referenceId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "description": "Liquidação de pagamento com split de marketplace",
      "currency": "BRL",
      "totalDebitCents": 15000,
      "totalCreditCents": 15000,
      "balanced": true,
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "createdAt": "2026-11-20T22:31:05Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

**Response `200 OK` (`GET /api/v1/ledger/transactions/{id}`):**
```json
{
  "id": "f9e8d7c6-5b4a-4321-8765-112233445566",
  "referenceType": "PAYMENT_SETTLEMENT",
  "referenceId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "description": "Liquidação de pagamento com split de marketplace",
  "currency": "BRL",
  "totalDebitCents": 15000,
  "totalCreditCents": 15000,
  "balanced": true,
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-20T22:31:05Z",
  "entries": [
    {
      "id": "a1111111-1111-4111-8111-111111111111",
      "accountId": "00000000-0000-4000-8000-000000000001",
      "accountType": "ESCROW",
      "direction": "DEBIT",
      "amountCents": 15000,
      "balanceAfterCents": -15000,
      "createdAt": "2026-11-20T22:31:05Z"
    },
    {
      "id": "a2222222-2222-4222-8222-222222222222",
      "accountId": "00000000-0000-4000-8000-000000000002",
      "accountType": "PLATFORM_FEE",
      "direction": "CREDIT",
      "amountCents": 375,
      "balanceAfterCents": 375,
      "createdAt": "2026-11-20T22:31:05Z"
    },
    {
      "id": "a3333333-3333-4333-8333-333333333333",
      "accountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "accountType": "MERCHANT",
      "direction": "CREDIT",
      "amountCents": 11625,
      "balanceAfterCents": 11625,
      "createdAt": "2026-11-20T22:31:05Z"
    },
    {
      "id": "a4444444-4444-4444-8444-444444444444",
      "accountId": "22222222-2222-4222-8222-222222222222",
      "accountType": "RECIPIENT",
      "direction": "CREDIT",
      "amountCents": 3000,
      "balanceAfterCents": 3000,
      "createdAt": "2026-11-20T22:31:05Z"
    }
  ]
}
```

### 4.9 `POST /api/v1/payments`, `GET /api/v1/payments` e `GET /api/v1/payments/{id}`

> **Nota de Transição Semana 2 → Semana 3:** Durante a Semana 2 (Dias 11–14), o `ledger-core-api` operou com um avaliador *stub* retornando `APPROVE`. A partir da **Semana 3 (Dia 18)**, `POST /api/v1/payments` chama `risk-engine-ai` (`POST /v1/risk/evaluate`) protegido por **Resilience4j** (Timeout `1.5s`, Retry curto e Circuit Breaker), enviando o pagamento para `MANUAL_REVIEW` quando `decision = "REVIEW"` ou via fallback (`RISK_ENGINE_UNAVAILABLE`), e para `DECLINED` quando `decision = "BLOCK"`.

**Request (`POST /api/v1/payments` — Header obrigatório `Idempotency-Key`):**
> Quando autenticado via `X-API-Key`, o `merchantId` é resolvido pela chave (e se enviado no body, deve coincidir com o merchant autenticado). `splits` aceita `splitType: "PERCENTAGE"` (`percentageBps` obrigatório) ou `"FIXED"` (`amountCents` obrigatório); se omitido ou vazio, 100% do líquido após `platformFeeCents` vai para a conta `MERCHANT`.

```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "payerId": "payer-98765",
  "amountCents": 15000,
  "currency": "BRL",
  "paymentMethod": "CARD",
  "description": "Pedido #4021",
  "splits": [
    {
      "recipientAccountId": "22222222-2222-4222-8222-222222222222",
      "splitType": "PERCENTAGE",
      "percentageBps": 2000
    }
  ]
}
```

**Response `201 Created` (`POST /api/v1/payments`) / `200 OK` (`GET /api/v1/payments/{id}`):**
```json
{
  "id": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "payerId": "payer-98765",
  "amountCents": 15000,
  "platformFeeCents": 375,
  "netMerchantCents": 11625,
  "currency": "BRL",
  "paymentMethod": "CARD",
  "description": "Pedido #4021",
  "status": "SETTLED",
  "riskScore": 14,
  "riskDecision": "APPROVE",
  "reasonCodes": [],
  "ledgerTransactionId": "f9e8d7c6-5b4a-4321-8765-112233445566",
  "idempotencyKey": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "splits": [
    {
      "recipientAccountId": "22222222-2222-4222-8222-222222222222",
      "splitType": "PERCENTAGE",
      "percentageBps": 2000,
      "amountCents": 3000
    }
  ],
  "createdAt": "2026-11-20T22:31:05Z",
  "updatedAt": "2026-11-20T22:31:05Z"
}
```

**Response `200 OK` (`GET /api/v1/payments` — query params `page`, `size`, `status`, `merchantId`, `from`, `to`):**
```json
{
  "items": [
    {
      "id": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payerId": "payer-98765",
      "amountCents": 15000,
      "platformFeeCents": 375,
      "netMerchantCents": 11625,
      "currency": "BRL",
      "paymentMethod": "CARD",
      "description": "Pedido #4021",
      "status": "SETTLED",
      "riskScore": 14,
      "riskDecision": "APPROVE",
      "reasonCodes": [],
      "ledgerTransactionId": "f9e8d7c6-5b4a-4321-8765-112233445566",
      "idempotencyKey": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "splits": [
        {
          "recipientAccountId": "22222222-2222-4222-8222-222222222222",
          "splitType": "PERCENTAGE",
          "percentageBps": 2000,
          "amountCents": 3000
        }
      ],
      "createdAt": "2026-11-20T22:31:05Z",
      "updatedAt": "2026-11-20T22:31:05Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### 4.10 `GET /api/v1/risk/reviews` (JWT `ANALYST` ou `ADMIN`; `VIEWER` → `403 Forbidden`)

**Query params opcionais:** `page` (`0`), `size` (`20`), `merchantId` (`UUID`), `minRiskScore` (`0..100`), `from` (`ISO-8601 UTC`), `to` (`ISO-8601 UTC`).

**Response `200 OK`:**
```json
{
  "items": [
    {
      "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payerId": "payer-98765",
      "amountCents": 185000,
      "platformFeeCents": 4625,
      "netMerchantCents": 180375,
      "currency": "BRL",
      "paymentMethod": "CARD",
      "description": "Compra de alto valor fora do horário padrão",
      "status": "MANUAL_REVIEW",
      "riskScore": 58,
      "riskDecision": "REVIEW",
      "reasonCodes": [
        "NIGHT_ANOMALY",
        "ML_ANOMALY_DETECTED"
      ],
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "createdAt": "2026-11-22T02:15:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### 4.11 `POST /api/v1/risk/reviews/{paymentId}/decision` (JWT `ANALYST` ou `ADMIN`; `VIEWER` → `403 Forbidden`)

- Caso o pagamento não exista → `404 Not Found` (`resource-not-found`).
- Caso o pagamento não esteja em `MANUAL_REVIEW` → `409 Conflict` (`invalid-payment-state`).
- Caso `justification` tenha menos de `5` ou mais de `500` caracteres → `400 Bad Request` (`validation-error`).

**Request:**
```json
{
  "decision": "APPROVE",
  "justification": "Titular confirmou a operação via contato telefônico antifraude."
}
```

**Response `200 OK` (quando `decision = "APPROVE"` → `paymentStatus = "SETTLED"`):**
```json
{
  "decisionId": "d1a2b3c4-1111-4222-8333-444455556666",
  "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "decision": "APPROVE",
  "paymentStatus": "SETTLED",
  "ledgerTransactionId": "f9e8d7c6-5b4a-4321-8765-112233445566",
  "justification": "Titular confirmou a operação via contato telefônico antifraude.",
  "reviewedByUserId": "11111111-1111-4111-8111-111111111112",
  "reviewedByEmail": "analyst@ledgerpulse.dev",
  "reviewedAt": "2026-11-22T12:45:00Z"
}
```

> Quando `decision = "DECLINE"`, `paymentStatus` é `"DECLINED"` e `ledgerTransactionId` é `null`.

### 4.12 `GET /api/v1/stream/events` (JWT, `Content-Type: text/event-stream`)

- O `web-console` consome este endpoint via `fetch()` + `ReadableStream` enviando `Authorization: Bearer <jwt>`.
- **Eventos suportados (`event:`):** `connected`, `heartbeat`, `payment.settled`, `payment.manual_review_required`, `payment.declined`, `payment.refunded`, `payout.settled`, `dispute.opened`, `dispute.resolved`, `transfer.completed`, `account.status_changed`, `risk.feedback.recorded`, `reconciliation.completed`.

**Payload `data` para `connected` e `heartbeat`:**
```json
{
  "eventType": "connected",
  "timestamp": "2026-11-24T14:30:00Z",
  "message": "SSE stream connected"
}
```
*(Em `heartbeat`, `eventType` é `"heartbeat"` e `message` ex.: `"keepalive"`.)*

**Payload `data` para eventos de domínio (`payment.settled`, `payment.manual_review_required`, `payment.declined`, `payment.refunded`, `payout.settled`, `dispute.opened`, `dispute.resolved`, `transfer.completed`, `account.status_changed`, `risk.feedback.recorded`, `reconciliation.completed`):**
```json
{
  "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
  "eventType": "payment.settled",
  "schemaVersion": "1.0",
  "occurredAt": "2026-11-24T14:31:05Z",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "payload": {
    "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
    "ledgerTransactionId": "f9e8d7c6-5b4a-4321-8765-112233445566",
    "amountCents": 15000,
    "status": "SETTLED"
  }
}
```
*(Em `reconciliation.completed`, `merchantId` pode ser `null` por se tratar de verificação global da plataforma.)*

### 4.13 `GET /api/v1/dashboard/summary` (JWT)

**Response `200 OK`:**
```json
{
  "tpvCents": 1500000,
  "totalPayments": 42,
  "settledCount": 36,
  "manualReviewCount": 3,
  "declinedCount": 2,
  "refundedCount": 1,
  "totalRefundedCents": 15000,
  "approvalRateBps": 8571,
  "averageRiskScore": 22,
  "hourlySeries": [
    {
      "hourLabel": "14:00",
      "volumeCents": 320000,
      "paymentCount": 8,
      "averageRiskScore": 19
    }
  ],
  "generatedAt": "2026-11-24T14:30:00Z"
}
```

### 4.14 `POST /api/v1/payments/{id}/refunds` (`X-API-Key` ou JWT `ADMIN`/`ANALYST`; `VIEWER` → `403 Forbidden`)

- **Header obrigatório:** `Idempotency-Key` (replay idêntico devolve resposta cacheada com `X-Idempotent-Replay: true`; payload divergente devolve `409 Conflict` `idempotency-conflict`).
- **Invariantes Contábeis do Estorno:**
  - Só aceita pagamentos em `SETTLED` ou `PARTIALLY_REFUNDED` (caso contrário → `409 Conflict` `invalid-payment-state`).
  - Quando `amountCents` for omitido ou `null`, estorna integralmente `remainingRefundableCents`.
  - Se `amountCents <= 0` ou `amountCents > remainingRefundableCents`, ou `reason` inválido → `400 Bad Request` (`validation-error`).
  - Gera uma nova `ledger_transaction` (`referenceType = "PAYMENT_REFUND"`) **estritamente append-only**, revertendo proporcionalmente taxa da plataforma, merchant e recebedores de split (`CREDIT ESCROW`, `DEBIT PLATFORM_FEE`, `DEBIT MERCHANT`, `DEBIT RECIPIENT...`), sem nunca alterar lançamentos antigos e sem usar `float`/`double`.

**Request:**
```json
{
  "amountCents": 5000,
  "reason": "Estorno parcial solicitado pelo comprador"
}
```

**Response `201 Created`:**
```json
{
  "refundId": "b1c2d3e4-1111-4222-8333-555566667777",
  "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "ledgerTransactionId": "a9b8c7d6-5e4f-4321-8765-998877665544",
  "amountCents": 5000,
  "platformFeeReversedCents": 125,
  "netMerchantReversedCents": 3875,
  "recipientReversals": [
    {
      "recipientAccountId": "22222222-2222-4222-8222-222222222222",
      "amountCents": 1000
    }
  ],
  "paymentStatus": "PARTIALLY_REFUNDED",
  "totalRefundedCents": 5000,
  "remainingRefundableCents": 10000,
  "reason": "Estorno parcial solicitado pelo comprador",
  "idempotencyKey": "refund-key-001",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-24T14:35:00Z"
}
```

### 4.15 `GET /api/v1/payments/{id}/refunds` (JWT ou `X-API-Key`)

**Response `200 OK` (ordenado por `createdAt DESC`):**
```json
{
  "items": [
    {
      "refundId": "b1c2d3e4-1111-4222-8333-555566667777",
      "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "ledgerTransactionId": "a9b8c7d6-5e4f-4321-8765-998877665544",
      "amountCents": 5000,
      "platformFeeReversedCents": 125,
      "netMerchantReversedCents": 3875,
      "recipientReversals": [
        {
          "recipientAccountId": "22222222-2222-4222-8222-222222222222",
          "amountCents": 1000
        }
      ],
      "paymentStatus": "PARTIALLY_REFUNDED",
      "totalRefundedCents": 5000,
      "remainingRefundableCents": 10000,
      "reason": "Estorno parcial solicitado pelo comprador",
      "idempotencyKey": "refund-key-001",
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "createdAt": "2026-11-24T14:35:00Z"
    }
  ]
}
```

### 4.16 `POST /api/v1/reconciliation/run` (JWT `ADMIN`; `ANALYST`/`VIEWER` → `403 Forbidden`) e `GET /api/v1/reconciliation/reports` (JWT)

**Response `201 Created` (`POST /api/v1/reconciliation/run`):**
```json
{
  "id": "c1d2e3f4-1111-4222-8333-112233445566",
  "status": "BALANCED",
  "checkedAccountsCount": 4,
  "divergentAccountsCount": 0,
  "checkedTransactionsCount": 12,
  "unbalancedTransactionsCount": 0,
  "totalSettledPaymentsCents": 150000,
  "totalLedgerSettlementsCents": 150000,
  "totalRefundsCents": 5000,
  "totalLedgerRefundsCents": 5000,
  "discrepancyCents": 0,
  "triggerSource": "MANUAL",
  "findings": [],
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-24T14:40:00Z"
}
```
> `status`: `"BALANCED"` | `"DIVERGENT"`. `triggerSource`: `"MANUAL"` | `"SCHEDULED"`.  
> `GET /api/v1/reconciliation/reports` (`?page=0&size=20`) devolve `PageResponse` (`{ items, page, size, totalElements, totalPages }`) contendo objetos `ReconciliationReportResponse` ordenados por `createdAt DESC`.

### 4.17 `GET /api/v1/reconciliation/export.csv` (JWT)

- **Response `200 OK`:**
  - `Content-Type: text/csv; charset=UTF-8`
  - `Content-Disposition: attachment; filename="ledgerpulse-reconciliation.csv"`
  - **Colunas exatas do cabeçalho:**
    `reportId,createdAt,status,triggerSource,checkedAccountsCount,divergentAccountsCount,checkedTransactionsCount,unbalancedTransactionsCount,totalSettledPaymentsCents,totalLedgerSettlementsCents,totalRefundsCents,totalLedgerRefundsCents,discrepancyCents`

### 4.18 Rate Limiting por `X-API-Key` (Token Bucket Redis)

- Aplicado em todas as requisições autenticadas via `X-API-Key` (`GET /api/v1/merchants/me`, `POST /api/v1/payments`, `GET /api/v1/payments/{id}`, `POST /api/v1/payments/{id}/refunds`, `GET /api/v1/payments/{id}/refunds`, `POST /api/v1/payouts`, `GET /api/v1/payouts`, `GET /api/v1/payouts/{id}`, `POST /api/v1/disputes`, `GET /api/v1/disputes`, `GET /api/v1/disputes/{disputeId}`, `POST /api/v1/payment-links`, `GET /api/v1/payment-links`, `GET /api/v1/payment-links/{id}`, `GET /api/v1/payment-links/code/{code}`, `PATCH /api/v1/payment-links/{id}/deactivate`, `POST /api/v1/payment-links/{code}/checkout`).
- **Headers devolvidos em todas as respostas `X-API-Key`:**
  - `X-RateLimit-Limit`: capacidade total do bucket;
  - `X-RateLimit-Remaining`: tokens restantes após o consumo atual (`0` quando bloqueado);
  - `X-RateLimit-Reset`: timestamp Unix epoch (segundos) da próxima janela/recarga completa.
- **Quando o bucket esgota:** retorna `HTTP 429 Too Many Requests` (`Content-Type: application/problem+json`, `type: "https://ledgerpulse.dev/errors/rate-limit-exceeded"`, `title: "Rate Limit Exceeded"`) acrescido do header **`Retry-After`** (segundos inteiros).

### 4.19 Payouts (`v1.1` · Saques / Liquidação Bancária)

#### `POST /api/v1/payouts` (`X-API-Key` ou JWT `ADMIN`/`ANALYST`; `VIEWER` → `403 Forbidden`)

- **Header obrigatório:** `Idempotency-Key` (replay idêntico devolve resposta cacheada com `X-Idempotent-Replay: true`; payload divergente devolve `409 Conflict` `idempotency-conflict`).
- **Tarifas (`payoutFeeCents` e `netPayoutCents`):**
  - `PIX`: `payoutFeeCents = 0`, `netPayoutCents = amountCents` (exige `amountCents > 0`).
  - `BANK_TRANSFER`: `payoutFeeCents = 150` (`R$ 1,50`), exigindo `amountCents > 150` (`netPayoutCents = amountCents - 150`).
- **Validações Obrigatórias:**
  - Conta `accountId` deve existir (`404 resource-not-found`).
  - Conta deve estar `ACTIVE` e ser do tipo `MERCHANT` ou `RECIPIENT` (`ESCROW`, `PLATFORM_FEE` ou conta `BLOCKED` → `400 validation-error`).
  - `currency` deve ser `"BRL"`, `destinationKey` entre `3` e `160` caracteres, `description` opcional até `255` caracteres, e `amountCents <= account.availableBalanceCents` (`400 validation-error` se saldo insuficiente).
  - Quando autenticado via `X-API-Key`, `account.merchantId` deve coincidir com o merchant autenticado (`403 forbidden` caso contrário).
- **Partidas Dobradas (`referenceType = "MERCHANT_PAYOUT"`):**
  - `DEBIT` na conta origem (`amountCents`);
  - `CREDIT` na conta sistêmica `PLATFORM_FEE` (`payoutFeeCents`, quando `payoutFeeCents > 0`);
  - `CREDIT` na conta sistêmica `ESCROW` (`netPayoutCents`).
  - Emite evento `payout.settled` na tabela `outbox_events` (mesma `@Transactional`) e publica no SSE pós-commit.

**Request:**
```json
{
  "accountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "amountCents": 5000,
  "currency": "BRL",
  "payoutMethod": "PIX",
  "destinationKey": "financeiro@acmestore.com.br",
  "description": "Saque diario conta merchant"
}
```

**Response `201 Created` (`PayoutResponse`):**
```json
{
  "id": "d4e5f6a7-1111-4222-8333-444455556666",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "accountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "accountType": "MERCHANT",
  "holderName": "Acme Fintech Store Main",
  "ledgerTransactionId": "c8d9e0f1-2222-4333-8444-555566667777",
  "amountCents": 5000,
  "payoutFeeCents": 0,
  "netPayoutCents": 5000,
  "accountBalanceAfterCents": 6625,
  "currency": "BRL",
  "payoutMethod": "PIX",
  "destinationKey": "financeiro@acmestore.com.br",
  "description": "Saque diario conta merchant",
  "status": "SETTLED",
  "idempotencyKey": "payout-key-001",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-28T18:10:00Z"
}
```

#### `GET /api/v1/payouts` (JWT ou `X-API-Key`) e `GET /api/v1/payouts/{id}` (JWT ou `X-API-Key`)

- Quando autenticado via `X-API-Key`, `GET /api/v1/payouts` restringe automaticamente os resultados ao `merchantId` autenticado, e `GET /api/v1/payouts/{id}` valida ownership (`403 forbidden` se o payout pertencer a outro merchant; `404 resource-not-found` se inexistente).
- **Query params opcionais (`GET /api/v1/payouts`):** `page` (`0`), `size` (`20`), `accountId` (`UUID`), `merchantId` (`UUID`), `payoutMethod` (`PIX` | `BANK_TRANSFER`).
- **Response `200 OK` (`GET /api/v1/payouts`):** `PageResponse` (`{ items, page, size, totalElements, totalPages }`) contendo objetos `PayoutResponse` ordenados por `createdAt DESC`.
- **Response `200 OK` (`GET /api/v1/payouts/{id}`):** retorna `PayoutResponse`.

### 4.20 Disputes / Chargebacks (`v1.2`)

#### `POST /api/v1/disputes` (`X-API-Key` ou JWT `ADMIN`/`ANALYST`; `VIEWER` → `403 Forbidden`)

- **Header obrigatório:** `Idempotency-Key` (replay idêntico retorna `201 Created` com `X-Idempotent-Replay: true`; payload divergente retorna `409 Conflict` `idempotency-conflict`).
- **Motivos oficiais (`DisputeReasonCode`):** `"FRAUDULENT"` | `"DUPLICATE"` | `"PRODUCT_NOT_RECEIVED"` | `"UNRECOGNIZED"` | `"CREDIT_NOT_PROCESSED"`.
- **Estados oficiais (`DisputeStatus`):** `"OPEN"` | `"WON"` | `"LOST"`.
- **Validações Obrigatórias:**
  - Pagamento `paymentId` deve existir (`404 resource-not-found`).
  - Quando autenticado via `X-API-Key`, `payment.merchantId` deve coincidir com o merchant autenticado (`403 forbidden` caso contrário).
  - Pagamento deve estar em `SETTLED` ou `PARTIALLY_REFUNDED` (senão `400 validation-error`).
  - `amountCents > 0` e `amountCents <= payment.amountCents - totalRefundedCents - totalActiveOrLostDisputesCents` (`400 validation-error`).
  - Saldo disponível da conta `MERCHANT` deve ser `>= amountCents` (`400 validation-error`).
- **Partidas Dobradas (`referenceType = "DISPUTE_HOLD"`):**
  - `DEBIT` na conta `MERCHANT` (`amountCents`);
  - `CREDIT` na conta sistêmica `ESCROW` (`amountCents`).
  - Grava evento `dispute.opened` na tabela `outbox_events` (mesma `@Transactional`), publica no SSE pós-commit e incrementa `ledger_disputes_total{action="opened",reason="<reasonCode>"}`.

**Request (`CreateDisputeRequest`):**
```json
{
  "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "amountCents": 5000,
  "reasonCode": "FRAUDULENT",
  "reasonDescription": "Portador contestou compra via app do banco"
}
```

**Response `201 Created` (`DisputeResponse`):**
```json
{
  "id": "a1b2c3d4-3333-4444-8555-666677778888",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "accountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "holdLedgerTransactionId": "b2c3d4e5-4444-4555-8666-777788889999",
  "resolutionLedgerTransactionId": null,
  "amountCents": 5000,
  "disputeFeeCents": 0,
  "currency": "BRL",
  "reasonCode": "FRAUDULENT",
  "reasonDescription": "Portador contestou compra via app do banco",
  "resolutionNotes": null,
  "status": "OPEN",
  "resolvedBy": null,
  "resolvedAt": null,
  "idempotencyKey": "dispute-key-001",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-30T10:15:00Z",
  "updatedAt": "2026-11-30T10:15:00Z"
}
```

#### `GET /api/v1/disputes` e `GET /api/v1/disputes/{disputeId}` (`ADMIN`/`ANALYST`/`VIEWER` via JWT ou `MERCHANT` via `X-API-Key`)

- Quando autenticado via `X-API-Key` (`MERCHANT`), `GET /api/v1/disputes` é automaticamente restringido ao `merchantId` autenticado (`tenant-scoped`) e `GET /api/v1/disputes/{disputeId}` valida ownership (`403 forbidden` para outro merchant; `404 resource-not-found` se inexistente).
- **Query params opcionais (`GET /api/v1/disputes`):** `page` (`0`), `size` (`20`), `status` (`OPEN` | `WON` | `LOST`), `paymentId` (`UUID`), `reasonCode` (`DisputeReasonCode`).
- **Response `200 OK` (`GET /api/v1/disputes`):** `PageResponse` contendo objetos `DisputeResponse`.

#### `POST /api/v1/disputes/{disputeId}/resolve` (JWT `ADMIN` ou `ANALYST`; `MERCHANT` via `X-API-Key` ou `VIEWER` → `403 Forbidden`)

- Se `disputeId` inexistente → `404 Not Found` (`resource-not-found`).
- Se disputa não se encontra em estado `OPEN` → `409 Conflict` (`invalid-payment-state`).
- **`outcome = "WON"`:** lança `DISPUTE_RELEASE` (`DEBIT` `ESCROW`, `CREDIT` conta `MERCHANT` em `amountCents`), define `disputeFeeCents = 0`, preenche `resolutionLedgerTransactionId`, `resolvedBy`, `resolvedAt`.
- **`outcome = "LOST"`:** o principal permanece retido na `ESCROW`; se `applyDisputeFee == true`, cobra tarifa fixa de **`1500` centavos (`R$ 15,00`)** via `DISPUTE_FEE` (`DEBIT` conta `MERCHANT`, `CREDIT` conta sistêmica `PLATFORM_FEE`, validando saldo disponível da conta `MERCHANT` `>= 1500` com `400 validation-error`), grava `disputeFeeCents = 1500` e preenche `resolutionLedgerTransactionId` (se `applyDisputeFee` for `false`/omitido, `disputeFeeCents = 0` e `resolutionLedgerTransactionId = null`).
- Emite evento `dispute.resolved` na tabela `outbox_events`, publica no SSE pós-commit e incrementa `ledger_disputes_total{action="won"|"lost",reason="<reasonCode>"}`.

**Request (`ResolveDisputeRequest`):**
```json
{
  "outcome": "LOST",
  "resolutionNotes": "Evidencia de entrega nao apresentada no prazo do emissor",
  "applyDisputeFee": true
}
```

**Response `200 OK` (`DisputeResponse`):**
```json
{
  "id": "a1b2c3d4-3333-4444-8555-666677778888",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "paymentId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "accountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "holdLedgerTransactionId": "b2c3d4e5-4444-4555-8666-777788889999",
  "resolutionLedgerTransactionId": "c3d4e5f6-5555-4666-8777-888899990000",
  "amountCents": 5000,
  "disputeFeeCents": 1500,
  "currency": "BRL",
  "reasonCode": "FRAUDULENT",
  "reasonDescription": "Portador contestou compra via app do banco",
  "resolutionNotes": "Evidencia de entrega nao apresentada no prazo do emissor",
  "status": "LOST",
  "resolvedBy": "11111111-1111-4111-8111-111111111112",
  "resolvedAt": "2026-11-30T11:30:00Z",
  "idempotencyKey": "dispute-key-001",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-30T10:15:00Z",
  "updatedAt": "2026-11-30T11:30:00Z"
}
```

### 4.21 Transferências Internas em Partidas Dobradas (`v1.3`)

#### `POST /api/v1/transfers` (JWT `ADMIN` ou `ANALYST`; `VIEWER` e `MERCHANT` via `X-API-Key` → `403 Forbidden`)

- **Header obrigatório:** `Idempotency-Key` (`1..128` caracteres; replay idêntico retorna `201 Created` com `X-Idempotent-Replay: true`; payload divergente retorna `409 Conflict` `idempotency-conflict`).
- **Validações Obrigatórias:**
  - `sourceAccountId != destinationAccountId` (`400 validation-error` se idênticos).
  - Ambas as contas devem existir (`404 resource-not-found`).
  - Ambas as contas devem estar com status `"ACTIVE"` (`400 validation-error`).
  - Ambas as contas devem possuir `accountType` em `"MERCHANT"` ou `"RECIPIENT"` (`400 validation-error` — protege contas sistêmicas `ESCROW` e `PLATFORM_FEE` e garante `merchant_id` válido em `outbox_events`).
  - `amountCents > 0`, `currency == "BRL"` e `sourceAccount.availableBalanceCents >= amountCents` (`400 validation-error`).
- **Partidas Dobradas (`referenceType = "INTERNAL_TRANSFER"`):**
  - `DEBIT` na conta origem (`amountCents`);
  - `CREDIT` na conta destino (`amountCents`).
  - Persiste registro em `ledger_core.internal_transfers`, grava evento `transfer.completed` (`aggregateType = "TRANSFER"`, `merchantId = sourceAccount.merchantId`) em `outbox_events`, publica no SSE pós-commit (`transfer.completed`) e incrementa `ledger_transfers_total{sourceType,destinationType}`.

**Request (`CreateInternalTransferRequest`):**
```json
{
  "sourceAccountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "destinationAccountId": "22222222-2222-4222-8222-222222222222",
  "amountCents": 2500,
  "currency": "BRL",
  "description": "Repasse interno operacional"
}
```

**Response `201 Created` (`InternalTransferResponse`):**
```json
{
  "id": "d1e2f3a4-7777-4888-8999-001122334455",
  "sourceAccountId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "sourceAccountType": "MERCHANT",
  "sourceHolderName": "Acme Fintech Store Main",
  "destinationAccountId": "22222222-2222-4222-8222-222222222222",
  "destinationAccountType": "RECIPIENT",
  "destinationHolderName": "Partner Seller Alpha",
  "ledgerTransactionId": "e2f3a4b5-8888-4999-8000-112233445566",
  "amountCents": 2500,
  "sourceBalanceAfterCents": 12125,
  "destinationBalanceAfterCents": 2500,
  "currency": "BRL",
  "description": "Repasse interno operacional",
  "initiatedBy": "11111111-1111-4111-8111-111111111111",
  "idempotencyKey": "transfer-key-001",
  "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
  "createdAt": "2026-11-30T19:15:00Z"
}
```

#### `GET /api/v1/transfers` e `GET /api/v1/transfers/{transferId}` (JWT `ADMIN` / `ANALYST` / `VIEWER`)

- **Query params opcionais (`GET /api/v1/transfers`):** `page` (`0`), `size` (`20`), `accountId` (`UUID` — filtra transferências onde `sourceAccountId == accountId` ou `destinationAccountId == accountId`).
- **Response `200 OK` (`GET /api/v1/transfers`):** `PageResponse` de `InternalTransferResponse`.
- **Response `200 OK` (`GET /api/v1/transfers/{transferId}`):** retorna `InternalTransferResponse` (`404 resource-not-found` se inexistente).

### 4.22 Extrato CSV por Conta (`v1.3`)

#### `GET /api/v1/accounts/{id}/statement.csv` (JWT `ADMIN` / `ANALYST` / `VIEWER`; `404 resource-not-found` se inexistente)

- **Response `200 OK`:**
  - `Content-Type: text/csv; charset=UTF-8`
  - `Content-Disposition: attachment; filename="account-statement-{id}.csv"`
  - **Cabeçalho CSV exato:**
```csv
entryId,transactionId,createdAt,referenceType,referenceId,direction,amountCents,balanceAfterCents,currency,description,correlationId
```

### 4.23 Gestão Administrativa de Merchants & Rotação de API Key (`v1.3`, JWT `ADMIN` exclusivo)

> **Segurança e RBAC:** todos os endpoints `/api/v1/admin/merchants*` exigem exclusivamente JWT com role **`ADMIN`** (`ANALYST`, `VIEWER` ou `X-API-Key` → `403 Forbidden`). A chave `lp_live_<48 hex>` gerada via `SecureRandom` só é exibida uma única vez (*one-time reveal*) na resposta da criação (`POST`) ou da rotação (`/rotate-api-key`). `GET /api/v1/admin/merchants` exibe somente `apiKeyFingerprint` (8 primeiros caracteres hexadecimais do hash SHA-256 seguidos de `"..."`).

#### `GET /api/v1/admin/merchants` (JWT `ADMIN`)
- **Query params opcionais:** `page` (`0`), `size` (`20`), `status` (`"ACTIVE"` | `"SUSPENDED"`).
- **Response `200 OK` (`PageResponse` de `MerchantAdminResponse`):**
```json
{
  "items": [
    {
      "id": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "name": "Acme Fintech Store",
      "defaultFeeBps": 250,
      "status": "ACTIVE",
      "apiKeyFingerprint": "c7c6a214...",
      "createdAt": "2026-11-20T22:00:00Z",
      "updatedAt": "2026-11-30T19:00:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

#### `POST /api/v1/admin/merchants` (JWT `ADMIN`)
- Gera chave `lp_live_<48 hex>` via `SecureRandom`, persiste hash SHA-256 em `ledger_core.merchants` (`status = "ACTIVE"`), provisiona automaticamente conta `AccountType.MERCHANT` em `"BRL"` (`holderName = name + " Main"`) e retorna `201 Created` com `apiKey` em *one-time reveal*.

**Request (`CreateMerchantRequest`):**
```json
{
  "name": "Beta Marketplace Ltd",
  "defaultFeeBps": 275
}
```

**Response `201 Created` (`CreateMerchantResponse`):**
```json
{
  "id": "8c03d4f1-2a53-4987-b2f3-012394582345",
  "name": "Beta Marketplace Ltd",
  "defaultFeeBps": 275,
  "status": "ACTIVE",
  "primaryAccountId": "9d14e5a2-3b64-4a98-c3a4-123405693456",
  "apiKey": "lp_live_0123456789abcdef0123456789abcdef0123456789abcdef",
  "apiKeyFingerprint": "4f8a91c2...",
  "createdAt": "2026-11-30T19:20:00Z"
}
```

#### `PATCH /api/v1/admin/merchants/{merchantId}/status` (JWT `ADMIN`; `404 resource-not-found` se inexistente)

**Request (`UpdateMerchantStatusRequest`):**
```json
{
  "status": "SUSPENDED"
}
```
- **Response `200 OK`:** retorna `MerchantAdminResponse`.

#### `POST /api/v1/admin/merchants/{merchantId}/rotate-api-key` (JWT `ADMIN`; `404 resource-not-found` se inexistente)
- Gera nova chave `lp_live_<48 hex>`, atualiza `apiKeyHash`, incrementa `ledger_merchant_api_key_rotations_total` e retorna `200 OK` com *one-time reveal*.

**Response `200 OK` (`RotateMerchantApiKeyResponse`):**
```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "name": "Acme Fintech Store",
  "apiKey": "lp_live_fedcba9876543210fedcba9876543210fedcba9876543210",
  "apiKeyFingerprint": "9a1b2c3d...",
  "rotatedAt": "2026-11-30T19:25:00Z"
}
```

### 4.24 Trilha Imutável de Auditoria & Export CSV (`v1.4`)

#### `GET /api/v1/admin/audit-logs` (JWT `ADMIN` ou `ANALYST`; `VIEWER` e `X-API-Key` → `403 Forbidden`)
- Lista registros *append-only* da tabela `ledger_core.operator_audit_logs` ordenados por `createdAt DESC`.
- **Query params opcionais:** `page` (`0`), `size` (`20`), `action` (`string`), `resourceType` (`string`), `actorEmail` (`string`).
- **Response `200 OK` (`PageResponse` de `OperatorAuditLogResponse`):**
```json
{
  "items": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440100",
      "actorUserId": "11111111-1111-4111-8111-111111111111",
      "actorEmail": "admin@ledgerpulse.dev",
      "actorRole": "ADMIN",
      "action": "ACCOUNT_STATUS_CHANGED",
      "resourceType": "ACCOUNT",
      "resourceId": "22222222-2222-4222-8222-222222222222",
      "detailsJson": "{\"previousStatus\":\"ACTIVE\",\"newStatus\":\"BLOCKED\",\"reason\":\"Revisao preventiva\"}",
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "createdAt": "2026-12-01T10:15:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

#### `GET /api/v1/admin/audit-logs/export.csv` (JWT `ADMIN` ou `ANALYST`; `VIEWER` e `X-API-Key` → `403 Forbidden`)
- Aceita os mesmos filtros opcionais `action`, `resourceType` e `actorEmail`.
- **Response `200 OK`:**
  - `Content-Type: text/csv; charset=UTF-8`
  - `Content-Disposition: attachment; filename="ledgerpulse-operator-audit-logs.csv"`
  - **Cabeçalho CSV exato:**
```csv
id,createdAt,actorUserId,actorEmail,actorRole,action,resourceType,resourceId,correlationId,detailsJson
```

### 4.25 Bloqueio / Desbloqueio Administrativo de Contas (`v1.4`)

#### `PATCH /api/v1/accounts/{id}/status` (JWT `ADMIN` exclusivo; `ANALYST`, `VIEWER` e `X-API-Key` → `403 Forbidden`)
- Retorna `404 Not Found` (`resource-not-found`) se a conta não existir.
- Retorna `400 Bad Request` (`validation-error`) se houver tentativa de alterar status de contas sistêmicas (`ESCROW` ou `PLATFORM_FEE`).
- Grava registro em `operator_audit_logs` (`action = "ACCOUNT_STATUS_CHANGED"`), publica evento SSE **`account.status_changed`** pós-commit e incrementa **`ledger_account_status_changes_total{status="<status>"}`**.

**Request (`UpdateAccountStatusRequest`):**
```json
{
  "status": "BLOCKED",
  "reason": "Revisao preventiva de compliance"
}
```
- **Response `200 OK`:** retorna `AccountResponse`.

### 4.26 Operação & Replay do Outbox Transacional (`v1.4`)

#### `GET /api/v1/admin/outbox/summary` (JWT `ADMIN` ou `ANALYST`; `VIEWER` e `X-API-Key` → `403 Forbidden`)
**Response `200 OK` (`OutboxSummaryResponse`):**
```json
{
  "totalEvents": 42,
  "pendingCount": 1,
  "publishedCount": 39,
  "failedCount": 2
}
```

#### `GET /api/v1/admin/outbox/events` (JWT `ADMIN` ou `ANALYST`; `VIEWER` e `X-API-Key` → `403 Forbidden`)
- **Query params opcionais:** `page` (`0`), `size` (`20`), `status` (`"PENDING"` | `"PUBLISHED"` | `"FAILED"`), `eventType` (`string`), `aggregateType` (`string`).
- **Response `200 OK` (`PageResponse` de `OutboxEventResponse`):**
```json
{
  "items": [
    {
      "id": "9f8e7d6c-5b4a-3210-fedc-ba9876543210",
      "aggregateType": "PAYMENT",
      "aggregateId": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "eventType": "payment.settled",
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "status": "FAILED",
      "attempts": 5,
      "lastError": "Broker connection refused",
      "createdAt": "2026-12-01T09:50:00Z",
      "publishedAt": null
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

#### `POST /api/v1/admin/outbox/events/{eventId}/requeue` (JWT `ADMIN` exclusivo; `ANALYST`/`VIEWER`/`X-API-Key` → `403 Forbidden`)
- Se `eventId` não existir → `404 Not Found` (`resource-not-found`).
- Se `status != "FAILED"` → `409 Conflict` (`invalid-payment-state`).
- Reseta o evento para `status = "PENDING"`, `attempts = 0`, `lastError = null`, `publishedAt = null`, grava auditoria (`action = "OUTBOX_EVENT_REQUEUED"`), incrementa `ledger_outbox_requeues_total{mode="single"}` e retorna `200 OK` (`OutboxEventResponse`).

#### `POST /api/v1/admin/outbox/requeue-failed` (JWT `ADMIN` exclusivo; `ANALYST`/`VIEWER`/`X-API-Key` → `403 Forbidden`)
- Reenfileira em lote até `100` eventos atualmente em `"FAILED"` para `"PENDING"`, grava auditoria (`action = "OUTBOX_FAILED_REQUEUED"`), incrementa `ledger_outbox_requeues_total{mode="batch"}` pela quantidade reenfileirada e retorna `200 OK` (`OutboxBatchRequeueResponse`):
```json
{
  "requeuedCount": 2,
  "eventIds": [
    "9f8e7d6c-5b4a-3210-fedc-ba9876543210",
    "8e7d6c5b-4a32-10fe-dcba-987654321098"
  ]
}
```

### 4.27 Hosted Payment Links (`v1.5`)

#### `POST /api/v1/payment-links` (`X-API-Key` ou JWT `ADMIN`/`ANALYST`; `VIEWER` → `403 Forbidden`)
- **Regras:** `merchantId` obrigatório quando autenticado via JWT (`ADMIN`/`ANALYST`); quando via `X-API-Key`, usa o merchant autenticado (rejeitando `merchantId` divergente com `403 forbidden`). `allowedMethods` deve ser subconjunto não-vazio de `["CARD", "PIX", "BOLETO"]`, `expiresInHours` (`1..720`) e `maxUses` (`> 0`) opcionais.
- Grava auditoria `PAYMENT_LINK_CREATED` em `operator_audit_logs`.

**Request (`CreatePaymentLinkRequest`):**
```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "title": "Plano Pro Mensal LedgerPulse",
  "description": "Assinatura mensal gateway enterprise",
  "amountCents": 19900,
  "currency": "BRL",
  "allowedMethods": ["PIX", "CARD"],
  "maxUses": 50,
  "expiresInHours": 72
}
```

**Response `201 Created` (`PaymentLinkResponse`):**
```json
{
  "id": "a9b8c7d6-1111-4222-8333-444455556666",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "code": "lp_pay_9k2m7x",
  "title": "Plano Pro Mensal LedgerPulse",
  "description": "Assinatura mensal gateway enterprise",
  "amountCents": 19900,
  "currency": "BRL",
  "allowedMethods": ["PIX", "CARD"],
  "maxUses": 50,
  "currentUses": 0,
  "status": "ACTIVE",
  "expiresAt": "2026-12-05T11:30:00Z",
  "createdAt": "2026-12-02T11:30:00Z",
  "updatedAt": "2026-12-02T11:30:00Z"
}
```

#### `GET /api/v1/payment-links`, `GET /api/v1/payment-links/{id}` e `GET /api/v1/payment-links/code/{code}` (`ADMIN`/`ANALYST`/`VIEWER`/`MERCHANT`)
- Para `X-API-Key` (`MERCHANT`), `GET /api/v1/payment-links` é *tenant-scoped* (`merchantId` autenticado) e consultas individuais validam ownership (`403 forbidden` se de outro merchant; `404 resource-not-found` se inexistente).
- **Query params (`GET /api/v1/payment-links`):** `page` (`0`), `size` (`20`), `status` (`"ACTIVE"` | `"DISABLED"` | `"EXHAUSTED"` | `"EXPIRED"`), `merchantId` (`UUID`).

#### `PATCH /api/v1/payment-links/{id}/deactivate` (`ADMIN` / `ANALYST` / `MERCHANT` dono; `VIEWER` ou outro merchant → `403 Forbidden`)
- Altera `status` para `"DISABLED"`, grava auditoria `PAYMENT_LINK_DEACTIVATED` e retorna `200 OK` (`PaymentLinkResponse`).

#### `POST /api/v1/payment-links/{code}/checkout` (`X-API-Key` ou JWT `ADMIN`/`ANALYST`; `VIEWER` → `403`; header obrigatório `Idempotency-Key`)
- Valida link `ACTIVE`, não expirado, `paymentMethod` contido em `allowedMethods` e `maxUses == null || currentUses < maxUses` (`400 validation-error` caso contrário; `403` se `X-API-Key` for de outro merchant).
- Delega criação para `PaymentService.createPayment`, retorna `201 Created` (`PaymentResponse`, ou `X-Idempotent-Replay: true` no replay idêntico; `409 idempotency-conflict` se divergente), incrementa `currentUses` **somente quando `!replayed`** (marcando `"EXHAUSTED"` ao atingir `maxUses`) e incrementa `ledger_payment_link_checkouts_total{method,status}`.

**Request (`PaymentLinkCheckoutRequest`):**
```json
{
  "payerId": "customer-link-001",
  "paymentMethod": "PIX"
}
```
- **Response `201 Created`:** retorna `PaymentResponse`.

### 4.28 Gestão Administrativa de Operadores & RBAC (`v1.5`, JWT `ADMIN` exclusivo)

> **RBAC e Segurança:** exclusivo para JWT **`ADMIN`** (`ANALYST`, `VIEWER` e `X-API-Key` recebem `403 Forbidden`). **Proibição estrita:** `passwordHash` nunca é retornado em `OperatorUserResponse`. O `ADMIN` autenticado é impedido de rebaixar a própria role ou inativar a própria conta (`400 validation-error`).

#### `GET /api/v1/admin/users` (JWT `ADMIN`)
- **Query params opcionais:** `page` (`0`), `size` (`20`), `role` (`"ADMIN"` | `"ANALYST"` | `"VIEWER"`), `status` (`"ACTIVE"` | `"INACTIVE"`).
- **Response `200 OK` (`PageResponse` de `OperatorUserResponse`):**
```json
{
  "items": [
    {
      "id": "11111111-1111-4111-8111-111111111112",
      "name": "LedgerPulse Analyst",
      "email": "analyst@ledgerpulse.dev",
      "role": "ANALYST",
      "status": "ACTIVE",
      "createdAt": "2026-11-20T22:00:00Z",
      "updatedAt": "2026-11-20T22:00:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

#### `POST /api/v1/admin/users` (JWT `ADMIN`)
- Gera hash **BCrypt**, rejeita email duplicado com `400 validation-error`, grava auditoria `USER_CREATED` e retorna `201 Created` (`OperatorUserResponse`).

**Request (`CreateOperatorUserRequest`):**
```json
{
  "name": "Auditor Compliance Jr",
  "email": "compliance@ledgerpulse.dev",
  "password": "StrongPass@2026",
  "role": "ANALYST"
}
```

#### `PATCH /api/v1/admin/users/{userId}/role` e `PATCH /api/v1/admin/users/{userId}/status` (JWT `ADMIN`; `404` se inexistente)
- **Request (`PATCH .../role`):** `{ "role": "VIEWER" }` → protege contra auto-rebaixamento do `ADMIN` autenticado (`400 validation-error`), audita `USER_ROLE_CHANGED`, retorna `200 OK` (`OperatorUserResponse`).
- **Request (`PATCH .../status`):** `{ "status": "INACTIVE" }` → protege contra auto-inativação do `ADMIN` autenticado (`400 validation-error`), audita `USER_STATUS_CHANGED`, retorna `200 OK` (`OperatorUserResponse`).

---

## 5. Contratos JSON Congelados — `risk-engine-ai` (`:8001`) — Semana 3, `v1.2`, `v1.3`, `v1.4` & `v1.5`

> **Especificação OpenAPI (`risk-engine-ai`):** [openapi-risk-engine-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-risk-engine-v1.yaml)  
> **Fixture de Contrato Cruzado:** [risk-evaluate-contract.json](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/contract-samples/risk-evaluate-contract.json)  
> **Regra de Naming:** os contratos `POST /v1/risk/evaluate`, `POST /v1/risk/evaluate/batch` e `GET /v1/risk/rules` utilizam **`snake_case`** estrito (Pydantic v2), com valores monetários sempre em centavos inteiros (`amount_cents`).

### 5.1 Vocabulário Oficial de `reason_codes` (Congelado)

| Código | Emissor | Semântica |
| :--- | :--- | :--- |
| `VELOCITY_SPIKE` | `risk-engine-ai` | Elevado volume de transações em janela de 1 hora (`velocity_1h >= 5`). |
| `HIGH_TICKET_NEW_ACCOUNT` | `risk-engine-ai` | Valor elevado (`amount_cents >= 100000`) em conta de pagador recém-criada (`account_age_days <= 14`). |
| `NIGHT_ANOMALY` | `risk-engine-ai` | Transação realizada em faixa horária atípica de madrugada (`0 <= hour_of_day <= 5`) com `amount_cents >= 50000`. |
| `FOREIGN_IP_HIGH_AMOUNT` | `risk-engine-ai` | IP fora do país padrão (`ip_country != "BR"`) combinado com ticket alto (`amount_cents >= 50000`). |
| `ML_ANOMALY_DETECTED` | `risk-engine-ai` | `IsolationForest` classificou o vetor de features como anomalia estatística. |
| `ML_HIGH_FRAUD_PROBABILITY` | `risk-engine-ai` | `RandomForestClassifier` apontou alta probabilidade de fraude. |
| `RISK_ENGINE_UNAVAILABLE` | `ledger-core-api` (Fallback) | Emitido pelo fallback Resilience4j quando `risk-engine-ai` está indisponível/timeout (força `MANUAL_REVIEW`). |

### 5.2 Mapa e Payloads Exatos — `risk-engine-ai`

| Método & Rota | Versão | Resumo | Status |
| :--- | :---: | :--- | :---: |
| `GET /health` | `v1.0` | Healthcheck do serviço FastAPI e status do modelo `.joblib`. | `200 OK` |
| `GET /v1/risk/model-info` | `v1.0` | Metadados do modelo treinado (algoritmo, features, métricas de treino). | `200 OK` |
| `POST /v1/risk/evaluate` | `v1.0` | Avalia risco híbrido (ML + Regras determinísticas) em `snake_case`. | `200 OK` |
| `GET /v1/risk/rules` | `v1.2` | Expõe catálogo oficial de regras determinísticas, pesos e thresholds em `snake_case`. | `200 OK` |
| `POST /v1/risk/evaluate/batch` | `v1.2` | Avalia risco em lote (`1..50` itens) retornando resumo estatístico e decisões em `snake_case`. | `200 OK` |
| `POST /v1/risk/explain` | `v1.3` | Avalia pagamento e retorna decomposição completa (RF, IsolationForest, regras e features) em `snake_case`. | `200 OK` |
| `POST /v1/risk/simulate-thresholds` | `v1.4` | Simula impacto *what-if* de novos thresholds de `REVIEW` e `BLOCK` em um lote (`1..50` itens) em `snake_case`. | `200 OK` |
| `POST /v1/risk/drift-check` | `v1.5` | Verifica *feature drift* (`5..100` itens) contra baseline de treino e severidade (`LOW`/`MEDIUM`/`HIGH`) em `snake_case`. | `200 OK` |
| `GET /metrics` | `v1.0` | Métricas Prometheus/OpenMetrics do serviço Python. | `200 OK` |

#### `GET /health` (`200 OK`)
```json
{
  "status": "ok",
  "modelLoaded": true,
  "modelVersion": "v1.0.0"
}
```

#### `GET /v1/risk/model-info` (`200 OK`)
```json
{
  "modelVersion": "v1.0.0",
  "algorithm": "Hybrid(IsolationForest+RandomForest+Rules)",
  "features": [
    "amount_cents",
    "velocity_1h",
    "hour_of_day",
    "account_age_days",
    "payment_method_code",
    "is_foreign_ip"
  ],
  "metrics": {
    "precision": 0.91,
    "recall": 0.89,
    "f1Score": 0.90,
    "rocAuc": 0.96
  },
  "trainedAt": "2026-11-22T12:00:00Z"
}
```

#### `POST /v1/risk/evaluate` (`snake_case` estrito)

**Request:**
```json
{
  "payment_id": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
  "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "payer_id": "payer-98765",
  "amount_cents": 15000,
  "payment_method": "CARD",
  "ip_country": "BR",
  "velocity_1h": 1,
  "hour_of_day": 14,
  "account_age_days": 180
}
```

**Regras de Validação de Entrada (`POST /v1/risk/evaluate`):**
- `payment_id`, `merchant_id`: UUID string obrigatório.
- `payer_id`: string não vazia.
- `amount_cents`: inteiro estritamente positivo (`> 0`).
- `payment_method`: `"CARD"` | `"PIX"` | `"BOLETO"`.
- `ip_country`: string ISO-3166-1 alpha-2 (`2` letras maiúsculas, ex.: `"BR"`).
- `velocity_1h`: inteiro `>= 0`.
- `hour_of_day`: inteiro `0..23`.
- `account_age_days`: inteiro `>= 0`.

**Response `200 OK`:**
- `risk_score`: inteiro `0..100`
- `decision`: `"APPROVE"` | `"REVIEW"` | `"BLOCK"`
- `reason_codes`: lista de strings do vocabulário oficial
- `model_version`: string

```json
{
  "risk_score": 58,
  "decision": "REVIEW",
  "reason_codes": [
    "NIGHT_ANOMALY",
    "ML_ANOMALY_DETECTED"
  ],
  "model_version": "v1.0.0"
}
```

### 5.3 Batch Scoring & Rule Catalog (`v1.2` · Mapeamento Estrito `snake_case`)

#### `GET /v1/risk/rules` (`200 OK` — `RiskRulesCatalogResponse`)
Reflete os thresholds e regras determinísticas de `app/config.py` e `app/scoring/rules.py`:
```json
{
  "model_version": "v1.0.0",
  "algorithm": "Hybrid(IsolationForest+RandomForest+Rules)",
  "review_threshold": 45,
  "block_threshold": 75,
  "rules": [
    {
      "code": "VELOCITY_SPIKE",
      "description": "Pico de velocidade na ultima hora (>= 5 transacoes)",
      "score_boost": 30,
      "conditions": [
        "velocity_1h >= 5"
      ]
    },
    {
      "code": "HIGH_TICKET_NEW_ACCOUNT",
      "description": "Ticket alto em conta com poucos dias de historico",
      "score_boost": 30,
      "conditions": [
        "amount_cents >= 100000",
        "account_age_days <= 14"
      ]
    },
    {
      "code": "NIGHT_ANOMALY",
      "description": "Transacao de valor elevado durante a madrugada",
      "score_boost": 22,
      "conditions": [
        "0 <= hour_of_day <= 5",
        "amount_cents >= 50000"
      ]
    },
    {
      "code": "FOREIGN_IP_HIGH_AMOUNT",
      "description": "Origem IP fora do Brasil combinada com ticket elevado",
      "score_boost": 25,
      "conditions": [
        "ip_country != \"BR\"",
        "amount_cents >= 50000"
      ]
    }
  ]
}
```

#### `POST /v1/risk/evaluate/batch` (`X-Correlation-Id` opcional, `200 OK` — `RiskBatchEvaluateResponse`)
- **Nota de Mapeamento `v1.2`:**
  - `items`: lista obrigatória de `1` a `50` itens `RiskEvaluateRequest` (lista vazia ou `> 50` itens → `422 Unprocessable Entity`).
  - Mantém estritamente `snake_case` e `amount_cents` inteiro positivo por item (proibido `float`/`bool`).
  - `avg_risk_score` representa média estatística de score (`0.0..100.0`, campo não monetário).
  - Incrementa `risk_evaluation_total{decision=...}` para cada item avaliado e `risk_batch_evaluation_total` para a requisição em lote.

**Request (`RiskBatchEvaluateRequest`):**
```json
{
  "items": [
    {
      "payment_id": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payer_id": "payer-98765",
      "amount_cents": 15000,
      "payment_method": "CARD",
      "ip_country": "BR",
      "velocity_1h": 1,
      "hour_of_day": 14,
      "account_age_days": 180
    },
    {
      "payment_id": "f2e3d4c5-6b7c-4d8e-9f0a-112233445566",
      "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payer_id": "payer-risk-02",
      "amount_cents": 120000,
      "payment_method": "CARD",
      "ip_country": "US",
      "velocity_1h": 6,
      "hour_of_day": 2,
      "account_age_days": 5
    }
  ]
}
```

**Response `200 OK` (`RiskBatchEvaluateResponse`):**
```json
{
  "total": 2,
  "approve_count": 1,
  "review_count": 0,
  "block_count": 1,
  "avg_risk_score": 57.0,
  "max_risk_score": 96,
  "model_version": "v1.0.0",
  "results": [
    {
      "risk_score": 18,
      "decision": "APPROVE",
      "reason_codes": [],
      "model_version": "v1.0.0"
    },
    {
      "risk_score": 96,
      "decision": "BLOCK",
      "reason_codes": [
        "VELOCITY_SPIKE",
        "HIGH_TICKET_NEW_ACCOUNT",
        "NIGHT_ANOMALY",
        "FOREIGN_IP_HIGH_AMOUNT",
        "ML_ANOMALY_DETECTED"
      ],
      "model_version": "v1.0.0"
    }
  ]
}
```

### 5.4 Explicabilidade Antifraude (`v1.3` · `POST /v1/risk/explain` em `snake_case`)

- **Request (`RiskEvaluateRequest`):** idêntico ao payload de `POST /v1/risk/evaluate` (`X-Correlation-Id` opcional).
- Incrementa contador Prometheus **`risk_explain_total`** em `/metrics`.
- Expõe exatamente a decomposição interna dos pontos de `RandomForestClassifier`, `IsolationForest`, regras determinísticas acionadas e vetor de features extraído (`payment_method_code`: `0=CARD`, `1=PIX`, `2=BOLETO`; `is_foreign_ip`: `0=BR`, `1=outro país`).

**Response `200 OK` (`RiskExplainResponse`):**
```json
{
  "risk_score": 58,
  "decision": "REVIEW",
  "reason_codes": [
    "NIGHT_ANOMALY",
    "ML_ANOMALY_DETECTED"
  ],
  "model_version": "v1.0.0",
  "review_threshold": 45,
  "block_threshold": 75,
  "random_forest_fraud_probability": 0.47,
  "random_forest_points": 21,
  "isolation_forest_anomaly": true,
  "isolation_forest_points": 15,
  "deterministic_rules_boost": 22,
  "triggered_rules": [
    {
      "code": "NIGHT_ANOMALY",
      "score_boost": 22,
      "description": "Transacao de valor elevado durante a madrugada"
    }
  ],
  "feature_values": {
    "amount_cents": 65000,
    "velocity_1h": 2,
    "hour_of_day": 3,
    "account_age_days": 45,
    "payment_method_code": 0,
    "is_foreign_ip": 0
  }
}
```

### 5.5 Simulação *What-If* de Thresholds (`v1.4` · `POST /v1/risk/simulate-thresholds` em `snake_case`)

- **Request (`RiskThresholdSimulationRequest`, `X-Correlation-Id` opcional):**
  - `items`: lista de `1` a `50` itens `RiskEvaluateRequest` (validação estrita de centavos inteiros `amount_cents > 0`).
  - `review_threshold`: inteiro estrito `1..98` (rejeita `float`/`bool` com `422 Unprocessable Entity`).
  - `block_threshold`: inteiro estrito `2..99`, exigindo `block_threshold > review_threshold` (caso contrário `422 Unprocessable Entity`).
- Incrementa contador Prometheus **`risk_threshold_simulations_total`** em `/metrics`.

**Request (`RiskThresholdSimulationRequest`):**
```json
{
  "review_threshold": 35,
  "block_threshold": 65,
  "items": [
    {
      "payment_id": "e1d2c3b4-5a6b-4c7d-8e9f-001122334455",
      "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payer_id": "payer-98765",
      "amount_cents": 15000,
      "payment_method": "CARD",
      "ip_country": "BR",
      "velocity_1h": 1,
      "hour_of_day": 14,
      "account_age_days": 180
    },
    {
      "payment_id": "f2e3d4c5-6b7c-4d8e-9f0a-112233445566",
      "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "payer_id": "payer-risk-02",
      "amount_cents": 65000,
      "payment_method": "CARD",
      "ip_country": "BR",
      "velocity_1h": 2,
      "hour_of_day": 3,
      "account_age_days": 45
    }
  ]
}
```

**Response `200 OK` (`RiskThresholdSimulationResponse`):**
```json
{
  "total": 2,
  "model_version": "v1.0.0",
  "current_policy": {
    "review_threshold": 45,
    "block_threshold": 75,
    "approve_count": 1,
    "review_count": 1,
    "block_count": 0
  },
  "candidate_policy": {
    "review_threshold": 35,
    "block_threshold": 65,
    "approve_count": 1,
    "review_count": 0,
    "block_count": 1
  },
  "delta": {
    "approve_delta": 0,
    "review_delta": -1,
    "block_delta": 1
  },
  "changed_decisions_count": 1
}
```

### 5.6 Detecção de *Feature Drift* (`v1.5` · `POST /v1/risk/drift-check` em `snake_case`)

- **Request (`RiskDriftCheckRequest`, `X-Correlation-Id` opcional):**
  - `items`: lista de `5` a `100` transações no formato `RiskEvaluateRequest` (`amount_cents` inteiro estrito `> 0`).
- Compara médias observadas da amostra contra o *baseline* de treino nas 5 métricas (`amount_cents`, `velocity_1h`, `account_age_days`, `foreign_ip_rate`, `night_tx_rate`) e retorna `overall_severity` (`"LOW"` | `"MEDIUM"` | `"HIGH"`), incrementando **`risk_drift_checks_total{severity}`** em `GET /metrics`.

**Response `200 OK` (`RiskDriftCheckResponse`):**
```json
{
  "sample_size": 10,
  "model_version": "v1.0.0",
  "drift_detected": true,
  "overall_severity": "HIGH",
  "feature_metrics": [
    {
      "feature": "amount_cents",
      "baseline_mean": 48500.0,
      "observed_mean": 185000.0,
      "shift_score": 2.81,
      "drifted": true
    },
    {
      "feature": "velocity_1h",
      "baseline_mean": 1.6,
      "observed_mean": 6.4,
      "shift_score": 2.15,
      "drifted": true
    },
    {
      "feature": "account_age_days",
      "baseline_mean": 210.0,
      "observed_mean": 4.2,
      "shift_score": 1.98,
      "drifted": true
    },
    {
      "feature": "foreign_ip_rate",
      "baseline_mean": 0.03,
      "observed_mean": 0.80,
      "shift_score": 3.12,
      "drifted": true
    },
    {
      "feature": "night_tx_rate",
      "baseline_mean": 0.12,
      "observed_mean": 0.90,
      "shift_score": 2.40,
      "drifted": true
    }
  ]
}
```

---

## 6. Contratos JSON Congelados — `webhook-dispatcher` (`:8082`) — Semana 4, `v1.2`, `v1.3`, `v1.4` & `v1.5`

> **Especificação OpenAPI (`webhook-dispatcher`):** [openapi-webhook-dispatcher-v1.yaml](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/openapi-webhook-dispatcher-v1.yaml)  
> **Regra de Naming e Segurança:** todos os JSONs em **`camelCase`**, erros em RFC 7807 `ProblemDetail` (`application/problem+json`), parâmetro de rota oficial **`{deliveryId}`** para consulta/replay individual de DLQ (`{endpointId}` para lifecycle/rotação/`subscriptions`/`test-ping`/`stats`) e **proibição de expor o `secret` em texto puro** em `GET`/`POST /endpoints` (apenas `secretPreview`). **Exceção explícita (`one-time reveal`):** `POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret` exibe o novo `signingSecret` recém-gerado (`whsec_<64 hex>`) uma única vez na resposta da rotação administrativa.

### 6.1 Mapa de Endpoints — `webhook-dispatcher`

| Método & Rota | Auth / Role | Resumo |
| :--- | :--- | :--- |
| `GET /api/v1/health` | Público | Status operacional, versão e indicação de Virtual Threads habilitadas. |
| `POST /api/v1/webhooks/endpoints` | JWT (`ADMIN`) | Cadastra URL de destino, *secret* HMAC-SHA256 e `subscribedEvents` opcional de um merchant (`201 Created`). |
| `GET /api/v1/webhooks/endpoints` | JWT | Lista endpoints cadastrados paginados (`PageResponse`), com filtros opcionais `merchantId` e `status`. |
| `PATCH /api/v1/webhooks/endpoints/{endpointId}/status` | JWT (`ADMIN`) | Alterna status operacional de um endpoint entre `ACTIVE` e `PAUSED` (`v1.2`). |
| `POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret` | JWT (`ADMIN`) | Rotaciona o segredo HMAC via `SecureRandom` (`whsec_<64 hex>`) com *one-time reveal* do `signingSecret` (`v1.2`). |
| `PUT /api/v1/webhooks/endpoints/{endpointId}/subscriptions` | JWT (`ADMIN`) | Atualiza filtro `subscribedEvents` (`[]` = wildcard todos os eventos) (`404` se inexistente) (`v1.5`). |
| `POST /api/v1/webhooks/endpoints/{endpointId}/test-ping` | JWT (`ADMIN`/`ANALYST`) | Envia HTTP POST sintético assinado via HMAC (`eventType = "webhook.ping"`) em Virtual Thread sem gravar delivery/DLQ (`v1.3`). |
| `GET /api/v1/webhooks/endpoints/{endpointId}/stats` | JWT | Retorna métricas agregadas e latência média das entregas de um endpoint (`404` se inexistente) (`v1.4`). |
| `GET /api/v1/webhooks/deliveries` | JWT | Lista entregas paginadas (`PageResponse`) com histórico detalhado de `attempts`, latência, status HTTP e assinatura HMAC. |
| `GET /api/v1/webhooks/deliveries/export.csv` | JWT | Exporta histórico de entregas em `text/csv; charset=UTF-8` com filtros opcionais (`status`, `merchantId`, `eventType`) (`v1.4`). |
| `GET /api/v1/webhooks/deliveries/{deliveryId}` | JWT | Consulta detalhes completos de uma entrega por ID incluindo histórico de `attempts` (`404` se inexistente) (`v1.5`). |
| `GET /api/v1/webhooks/summary` | JWT | Retorna contadores consolidados de endpoints, entregas por status e latência média (`v1.3`). |
| `POST /api/v1/webhooks/dlq/{deliveryId}/replay` | JWT (`ADMIN`/`ANALYST`) | Reenfileira/executa replay imediato de uma entrega em estado `DLQ` (`409 invalid-delivery-state` caso não esteja em `DLQ`, `404` se inexistente). |
| `POST /api/v1/webhooks/dlq/replay-batch` | JWT (`ADMIN`/`ANALYST`) | Executa replay em lote (até `limit` `1..100`, default `25`) de entregas em estado `DLQ` (`v1.2`). |
| `GET /api/v1/sink/mode` | JWT | Consulta o modo atual do simulador **Merchant Webhook Sink**. |
| `PUT /api/v1/sink/mode` | JWT (`ADMIN`/`ANALYST`) | Alterna o comportamento do Webhook Sink (`OK_200`, `FAIL_500`, `TIMEOUT`). |
| `POST /api/v1/sink/test` | Público / Dev | Simulador local (**Merchant Webhook Sink**) que recebe webhooks assinados com `X-LedgerPulse-Signature`, `X-LedgerPulse-Event-Id` e `X-Correlation-Id`. |

### 6.2 `GET /api/v1/health` (Público)

**Response `200 OK`:**
```json
{
  "status": "UP",
  "service": "webhook-dispatcher",
  "version": "0.1.0",
  "virtualThreadsEnabled": true,
  "timestamp": "2026-11-23T12:00:00Z"
}
```

### 6.3 `POST /api/v1/webhooks/endpoints` (JWT `ADMIN`) e `GET /api/v1/webhooks/endpoints` (JWT)

- Token com role `ANALYST` ou `VIEWER` no `POST` → `403 Forbidden` (`forbidden`).
- **Nunca** retornar `secret` em texto puro na resposta (retornar apenas `secretPreview`, ex.: `"whsec_****2026"`).
- **`subscribedEvents` (`v1.5`, opcional):** lista de tipos de evento assinados (ex.: `["payment.settled", "dispute.opened"]`). Quando omitido, `null` ou `[]` (*wildcard*), o endpoint recebe **todos** os eventos publicados no RabbitMQ (`subscribed_events = NULL` na tabela `webhooks.webhook_endpoints`).

**Request (`POST /api/v1/webhooks/endpoints`):**
```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "secret": "whsec_ledgerpulse_dev_secret_2026",
  "description": "Merchant Webhook Sink Local",
  "subscribedEvents": ["payment.settled", "dispute.opened"]
}
```

**Response `201 Created` (`POST /api/v1/webhooks/endpoints`):**
```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "secretPreview": "whsec_****2026",
  "description": "Merchant Webhook Sink Local",
  "status": "ACTIVE",
  "subscribedEvents": ["payment.settled", "dispute.opened"],
  "createdAt": "2026-11-23T12:00:00Z",
  "updatedAt": "2026-11-23T12:00:00Z"
}
```

**Query params opcionais (`GET /api/v1/webhooks/endpoints`):** `page` (`0`), `size` (`20`), `merchantId` (`UUID`), `status` (`ACTIVE` | `PAUSED`).

**Response `200 OK` (`GET /api/v1/webhooks/endpoints`):**
```json
{
  "items": [
    {
      "id": "33333333-3333-4333-8333-333333333333",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "targetUrl": "http://localhost:8082/api/v1/sink/test",
      "secretPreview": "whsec_****2026",
      "description": "Merchant Webhook Sink Local",
      "status": "ACTIVE",
      "subscribedEvents": ["payment.settled", "dispute.opened"],
      "createdAt": "2026-11-23T12:00:00Z",
      "updatedAt": "2026-11-23T12:00:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### 6.4 `GET /api/v1/webhooks/deliveries` (JWT)

**Query params opcionais:** `page` (`0`), `size` (`20`), `status` (`PENDING` | `RETRYING` | `DELIVERED` | `DLQ`), `merchantId` (`UUID`), `eventType` (`string`), `eventId` (`UUID`).

**Response `200 OK`:**
```json
{
  "items": [
    {
      "id": "44444444-4444-4444-8444-444444444444",
      "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
      "eventType": "payment.settled",
      "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
      "endpointId": "33333333-3333-4333-8333-333333333333",
      "targetUrl": "http://localhost:8082/api/v1/sink/test",
      "correlationId": "4f3c9f62-8b9a-4f3b-9d1a-0192837465ab",
      "status": "DLQ",
      "attemptCount": 4,
      "maxAttempts": 4,
      "lastHttpStatus": 500,
      "lastLatencyMs": 18,
      "lastError": "HTTP 500 Internal Server Error from target endpoint",
      "signatureHeader": "t=1763900400,v1=3b8f6e1c2a9d4e7f0123456789abcdef0123456789abcdef0123456789abcdef",
      "createdAt": "2026-11-23T12:00:00Z",
      "updatedAt": "2026-11-23T12:02:35Z",
      "deliveredAt": null,
      "attempts": [
        {
          "attemptNumber": 1,
          "httpStatus": 500,
          "latencyMs": 14,
          "signatureHeader": "t=1763900245,v1=1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809",
          "errorMessage": "HTTP 500 Internal Server Error from target endpoint",
          "attemptedAt": "2026-11-23T12:00:00Z"
        }
      ]
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

### 6.5 `POST /api/v1/webhooks/dlq/{deliveryId}/replay` (JWT `ADMIN` ou `ANALYST`; `VIEWER` → `403 Forbidden`)

- Se `deliveryId` não existir → `404 Not Found` (`resource-not-found`).
- Se a entrega não estiver em `DLQ` → `409 Conflict` (`invalid-delivery-state`).

**Response `200 OK`:**
```json
{
  "deliveryId": "44444444-4444-4444-8444-444444444444",
  "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
  "status": "DELIVERED",
  "replayedAt": "2026-11-23T12:05:00Z",
  "httpStatus": 200,
  "latencyMs": 11,
  "errorMessage": null
}
```

### 6.6 `GET /api/v1/sink/mode`, `PUT /api/v1/sink/mode` e `POST /api/v1/sink/test`

#### `GET /api/v1/sink/mode` (JWT) e `PUT /api/v1/sink/mode` (JWT `ADMIN` ou `ANALYST`; `VIEWER` → `403 Forbidden`)

**Request (`PUT /api/v1/sink/mode`):**
```json
{
  "mode": "FAIL_500"
}
```

**Response `200 OK` (`GET` e `PUT /api/v1/sink/mode`):**
```json
{
  "mode": "FAIL_500",
  "timeoutDelayMs": 2500,
  "updatedAt": "2026-11-23T12:00:00Z"
}
```

#### `POST /api/v1/sink/test` (Público / Dev — Merchant Webhook Sink)
Recebe o payload JSON do evento assinado com os headers `X-LedgerPulse-Signature`, `X-LedgerPulse-Event-Id` e `X-Correlation-Id`:
- Quando `mode == "OK_200"` → responde **`200 OK`** imediatamente:
```json
{
  "received": true,
  "mode": "OK_200",
  "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
  "signaturePresent": true,
  "receivedAt": "2026-11-23T12:05:00Z"
}
```
- Quando `mode == "FAIL_500"` → responde **`500 Internal Server Error`**:
```json
{
  "received": false,
  "mode": "FAIL_500",
  "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
  "error": "Simulated merchant webhook sink failure (HTTP 500)"
}
```
- Quando `mode == "TIMEOUT"` → aguarda `timeoutDelayMs` (`2500` ms, acima do timeout HTTP padrão do dispatcher) e responde **`504 Gateway Timeout`**:
```json
{
  "received": false,
  "mode": "TIMEOUT",
  "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
  "error": "Simulated merchant webhook sink timeout (HTTP 504)"
}
```

### 6.7 Lifecycle de Endpoints, Rotação de Secret HMAC e Replay DLQ em Lote (`v1.2`)

> **Nota de Mapeamento `v1.2` (`webhook-dispatcher`):**
> - **Parâmetro de rota para endpoints:** `{endpointId}` (`UUID`), reservado para gestão de status e rotação de segredo (`ADMIN` exclusivo).
> - **Política `one-time reveal`:** `GET /api/v1/webhooks/endpoints` e `POST /api/v1/webhooks/endpoints` continuam mascarando o segredo apenas via `secretPreview`. Exclusivamente `POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret` gera um novo segredo `whsec_<64 hex>` via `SecureRandom` e o retorna uma única vez no campo `signingSecret`.
> - **Replay em Lote da DLQ:** `POST /api/v1/webhooks/dlq/replay-batch` (`ADMIN`/`ANALYST`) reprocessa apenas entregas atualmente em estado `DLQ`, filtráveis por `merchantId` e `eventType`, respeitando `limit` (`1..100`, default `25`).

#### `PATCH /api/v1/webhooks/endpoints/{endpointId}/status` (JWT `ADMIN`; `404 resource-not-found` se inexistente)

- Token `ANALYST` ou `VIEWER` → `403 Forbidden` (`forbidden`).
- Alterna o estado entre `"ACTIVE"` e `"PAUSED"` e incrementa `webhook_endpoint_status_changes_total{status="<status>"}`.

**Request (`UpdateWebhookEndpointStatusRequest`):**
```json
{
  "status": "PAUSED"
}
```

**Response `200 OK` (`WebhookEndpointResponse`):**
```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "secretPreview": "whsec_****2026",
  "description": "Merchant Webhook Sink Local",
  "status": "PAUSED",
  "createdAt": "2026-11-23T12:00:00Z",
  "updatedAt": "2026-11-30T10:40:00Z"
}
```

#### `POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret` (JWT `ADMIN`; `404 resource-not-found` se inexistente)

- Token `ANALYST` ou `VIEWER` → `403 Forbidden` (`forbidden`).
- Gera novo segredo no formato `whsec_<64 hex>` usando `SecureRandom`, persiste a substituição, atualiza `secretPreview` e incrementa `webhook_secret_rotations_total`.
- **Única rota (`one-time reveal`)** autorizada a devolver o `signingSecret` recém-gerado em texto puro na resposta HTTP; consultas subsequentes retornam apenas `secretPreview`.

**Response `200 OK` (`RotateWebhookSecretResponse`):**
```json
{
  "endpointId": "33333333-3333-4333-8333-333333333333",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "signingSecret": "whsec_9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c5b4a3210",
  "secretPreview": "whsec_****3210",
  "rotatedAt": "2026-11-30T10:45:00Z"
}
```

#### `POST /api/v1/webhooks/dlq/replay-batch` (JWT `ADMIN` ou `ANALYST`; `VIEWER` → `403 Forbidden`)

- Todos os campos do body são opcionais; se omitidos (ou body `{}`), utiliza `limit = 25` sem filtro restritivo (`merchantId = null`, `eventType = null`).
- `limit`: inteiro `1..100` (default `25`).

**Request (`BatchDlqReplayRequest`):**
```json
{
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "eventType": "payment.settled",
  "limit": 25
}
```

**Response `200 OK` (`BatchDlqReplayResponse`):**
```json
{
  "requestedLimit": 25,
  "replayedCount": 1,
  "deliveredCount": 1,
  "failedCount": 0,
  "results": [
    {
      "deliveryId": "44444444-4444-4444-8444-444444444444",
      "eventId": "c7a615f1-82b3-4e11-9c2a-5d2d1b63e701",
      "status": "DELIVERED",
      "replayedAt": "2026-11-30T10:50:00Z",
      "httpStatus": 200,
      "latencyMs": 11,
      "errorMessage": null
    }
  ]
}
```

### 6.8 Test Ping Assinado HMAC e Resumo Operacional (`v1.3`)

#### `POST /api/v1/webhooks/endpoints/{endpointId}/test-ping` (JWT `ADMIN` ou `ANALYST`; `VIEWER` → `403 Forbidden`; `404 resource-not-found` se inexistente)

- Envia requisição HTTP POST assinada com HMAC-SHA256 (`eventType = "webhook.ping"`, headers `X-LedgerPulse-Signature`, `X-LedgerPulse-Event-Id` e `X-Correlation-Id`) executada em **Virtual Thread**.
- **Regra de auditoria:** o ping sintético **não** cria registros em `webhook_deliveries` e **não** enfileira mensagens na DLQ mesmo quando o destino falha (`delivered = false`).
- Incrementa métrica `webhook_test_pings_total{outcome="success"|"failure"}`.

**Response `200 OK` (`WebhookTestPingResponse`):**
```json
{
  "endpointId": "33333333-3333-4333-8333-333333333333",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "delivered": true,
  "httpStatus": 200,
  "latencyMs": 14,
  "signatureHeader": "t=1764529200,v1=3b8f6e1c2a9d4e7f0123456789abcdef0123456789abcdef0123456789abcdef",
  "errorMessage": null,
  "testedAt": "2026-11-30T19:00:00Z"
}
```

#### `GET /api/v1/webhooks/summary` (JWT `ADMIN` / `ANALYST` / `VIEWER`)

- Consolida contadores atuais de endpoints (`ACTIVE`/`PAUSED`), entregas registradas em `webhook_deliveries` por estado e latência média observada em milissegundos (`averageLatencyMs`, métrica operacional não monetária).

**Response `200 OK` (`WebhookSummaryResponse`):**
```json
{
  "totalEndpoints": 3,
  "activeEndpoints": 2,
  "pausedEndpoints": 1,
  "totalDeliveries": 42,
  "deliveredCount": 38,
  "pendingCount": 0,
  "retryingCount": 1,
  "dlqCount": 3,
  "averageLatencyMs": 16.4
}
```

### 6.9 Exportação CSV de Entregas & Estatísticas por Endpoint (`v1.4`)

#### `GET /api/v1/webhooks/deliveries/export.csv` (JWT autenticado)
- **Query params opcionais:** `status` (`PENDING` | `RETRYING` | `DELIVERED` | `DLQ`), `merchantId` (`UUID`), `eventType` (`string`).
- **Response `200 OK`:**
  - `Content-Type: text/csv; charset=UTF-8`
  - `Content-Disposition: attachment; filename="ledgerpulse-webhook-deliveries.csv"`
  - **Cabeçalho CSV exato:**
```csv
deliveryId,eventId,eventType,merchantId,endpointId,status,attemptCount,maxAttempts,lastHttpStatus,lastLatencyMs,correlationId,createdAt,deliveredAt
```

#### `GET /api/v1/webhooks/endpoints/{endpointId}/stats` (JWT autenticado; `404 resource-not-found` se inexistente)
- Consolida entregas, taxa de sucesso (`successRatePercent`, `0.0..100.0`) e latência média (`averageLatencyMs`, métrica operacional em ms não monetária) de um endpoint específico.

**Response `200 OK` (`WebhookEndpointStatsResponse`):**
```json
{
  "endpointId": "33333333-3333-4333-8333-333333333333",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "status": "ACTIVE",
  "totalDeliveries": 20,
  "deliveredCount": 19,
  "pendingCount": 0,
  "retryingCount": 0,
  "dlqCount": 1,
  "successRatePercent": 95.0,
  "averageLatencyMs": 14.2,
  "lastDeliveredAt": "2026-12-01T11:30:00Z"
}
```

### 6.10 Filtros de Subscrição por Evento & Consulta Individual de Delivery (`v1.5`)

1. **`PUT /api/v1/webhooks/endpoints/{endpointId}/subscriptions` (JWT `ADMIN`):**
   - `401 Unauthorized` sem JWT; `403 Forbidden` para `ANALYST`, `VIEWER` ou `MERCHANT`; `404 Not Found` se `{endpointId}` não existir; `400 Bad Request` (`validation-error`) se `subscribedEvents` estiver ausente ou inválido.
   - **Semântica:** enviar `[]` reativa o modo *wildcard* (endpoint recebe **todos** os eventos; persistido como `subscribed_events = NULL` na tabela `webhooks.webhook_endpoints`). Quando não vazio, eventos não listados são filtrados antes do despacho HTTP e incrementam `webhook_subscription_filtered_total{eventType="<tipo>"}`.

**Request (`UpdateWebhookSubscriptionsRequest`):**
```json
{
  "subscribedEvents": ["payment.settled", "dispute.opened"]
}
```

**Response `200 OK` (`WebhookEndpointResponse`):**
```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "secretPreview": "whsec_****2026",
  "description": "Merchant Webhook Sink Local",
  "status": "ACTIVE",
  "subscribedEvents": ["payment.settled", "dispute.opened"],
  "createdAt": "2026-11-23T12:00:00Z",
  "updatedAt": "2026-12-02T09:00:00Z"
}
```

2. **`GET /api/v1/webhooks/deliveries/{deliveryId}` (JWT autenticado):**
   - `401 Unauthorized` sem JWT; `404 Not Found` (`delivery-not-found`) se `{deliveryId}` não existir.
   - Retorna o registro detalhado de entrega (`WebhookDeliveryResponse`), incluindo o array ordenado `attempts`.

**Response `200 OK` (`WebhookDeliveryResponse`):**
```json
{
  "id": "44444444-4444-4444-8444-444444444444",
  "eventId": "6f32c9d4-9b7a-44ea-bf8f-5b3a91e83f11",
  "eventType": "payment.settled",
  "merchantId": "7b92c3e0-1f42-4876-a1e2-901283471234",
  "endpointId": "33333333-3333-4333-8333-333333333333",
  "targetUrl": "http://localhost:8082/api/v1/sink/test",
  "correlationId": "corr-1732363200",
  "status": "DELIVERED",
  "attemptCount": 1,
  "maxAttempts": 3,
  "lastHttpStatus": 200,
  "lastLatencyMs": 14,
  "lastError": null,
  "signatureHeader": "t=1732363201,v1=0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a",
  "createdAt": "2026-11-23T12:00:01Z",
  "updatedAt": "2026-11-23T12:00:01Z",
  "deliveredAt": "2026-11-23T12:00:01Z",
  "attempts": [
    {
      "attemptNumber": 1,
      "httpStatus": 200,
      "latencyMs": 14,
      "signatureHeader": "t=1732363201,v1=0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a",
      "errorMessage": null,
      "attemptedAt": "2026-11-23T12:00:01Z"
    }
  ]
}
```
