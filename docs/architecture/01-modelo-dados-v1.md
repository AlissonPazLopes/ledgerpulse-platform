# 🗄️ 01 — Modelagem Conceitual de Dados v1 (`ledger_core`)

> **Versão:** `v1.8-frozen` (Semanas 1–6 + Payouts `v1.1` + Disputes `v1.2` + Internal Transfers `v1.3` + Operator Audit Logs `v1.4` + Payment Links `v1.5` · Inclui Outbox V3, Risk Review V4, Refunds/Reconciliation V5, Indexes V6, Payouts V7, Disputes V8, Internal Transfers V9, Operator Audit Logs V10 e Payment Links V11)  
> **Responsável:** Chat 01 (Arquiteto de Software & Contratos)  
> **Banco Alvo:** PostgreSQL 16 · Database `ledgerpulse` · Schema `ledger_core` (conforme decisão fechada em [STATUS.md](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/STATUS.md) e [01-create-schemas.sql](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/infra/postgres/init/01-create-schemas.sql))

---

## 1. Visão Geral & Diagrama Entidade-Relacionamento

O schema `ledger_core` isola todas as entidades transacionais do `ledger-core-api` (enquanto o schema `webhooks` fica reservado para o `webhook-dispatcher` na Semana 4).

```mermaid
erDiagram
    USERS {
        uuid id PK
        varchar email UK
        varchar role
        varchar status
    }
    MERCHANTS {
        uuid id PK
        varchar name
        varchar api_key_hash UK
        int default_fee_bps
        varchar status
    }
    ACCOUNTS {
        uuid id PK
        uuid merchant_id FK
        varchar account_type
        varchar currency
        bigint available_balance_cents
        bigint pending_balance_cents
        bigint version
    }
    PAYMENTS {
        uuid id PK
        uuid merchant_id FK
        uuid ledger_transaction_id FK
        bigint amount_cents
        bigint platform_fee_cents
        bigint net_merchant_cents
        varchar status
        varchar idempotency_key
        bigint version
    }
    PAYMENT_SPLITS {
        uuid id PK
        uuid payment_id FK
        uuid recipient_account_id FK
        varchar split_type
        int percentage_bps
        bigint amount_cents
    }
    LEDGER_TRANSACTIONS {
        uuid id PK
        varchar reference_type
        uuid reference_id
        varchar correlation_id
        timestamp created_at
    }
    LEDGER_ENTRIES {
        uuid id PK
        uuid ledger_transaction_id FK
        uuid account_id FK
        varchar direction
        bigint amount_cents
        bigint balance_after_cents
        timestamp created_at
    }
    OUTBOX_EVENTS {
        uuid id PK
        varchar aggregate_type
        uuid aggregate_id
        uuid merchant_id FK
        varchar event_type
        varchar status
        int attempts
        timestamp created_at
    }
    RISK_REVIEW_DECISIONS {
        uuid id PK
        uuid payment_id FK
        uuid reviewer_user_id FK
        varchar decision
        varchar previous_status
        varchar resulting_status
        timestamp created_at
    }
    PAYMENT_REFUNDS {
        uuid id PK
        uuid payment_id FK
        uuid merchant_id FK
        uuid ledger_transaction_id FK
        bigint amount_cents
        varchar idempotency_key
        timestamp created_at
    }
    RECONCILIATION_REPORTS {
        uuid id PK
        varchar status
        varchar trigger_source
        bigint discrepancy_cents
        timestamp created_at
    }
    PAYOUTS {
        uuid id PK
        uuid merchant_id FK
        uuid account_id FK
        uuid ledger_transaction_id FK
        bigint amount_cents
        bigint payout_fee_cents
        bigint net_payout_cents
        varchar payout_method
        varchar status
        varchar idempotency_key
        timestamp created_at
    }
    DISPUTES {
        uuid id PK
        uuid merchant_id FK
        uuid payment_id FK
        uuid account_id FK
        uuid hold_ledger_transaction_id FK
        uuid resolution_ledger_transaction_id FK
        bigint amount_cents
        bigint dispute_fee_cents
        varchar reason_code
        varchar status
        uuid resolved_by FK
        varchar idempotency_key
        bigint version
        timestamp created_at
    }
    INTERNAL_TRANSFERS {
        uuid id PK
        uuid source_account_id FK
        uuid destination_account_id FK
        uuid ledger_transaction_id FK
        bigint amount_cents
        varchar currency
        uuid initiated_by FK
        varchar idempotency_key
        bigint version
        timestamp created_at
    }
    OPERATOR_AUDIT_LOGS {
        uuid id PK
        uuid actor_user_id FK
        varchar actor_email
        varchar actor_role
        varchar action
        varchar resource_type
        uuid resource_id
        text details_json
        varchar correlation_id
        timestamp created_at
    }
    PAYMENT_LINKS {
        uuid id PK
        uuid merchant_id FK
        varchar code UK
        varchar title
        bigint amount_cents
        varchar currency
        varchar allowed_methods
        int max_uses
        int current_uses
        varchar status
        timestamp expires_at
        bigint version
        timestamp created_at
    }

    MERCHANTS ||--o{ ACCOUNTS : possui
    MERCHANTS ||--o{ PAYMENTS : origina
    MERCHANTS ||--o{ PAYMENT_REFUNDS : estorna
    MERCHANTS ||--o{ PAYOUTS : solicita
    MERCHANTS ||--o{ DISPUTES : registra
    MERCHANTS ||--o{ PAYMENT_LINKS : publica
    MERCHANTS ||--o{ OUTBOX_EVENTS : referencia
    PAYMENTS ||--o{ PAYMENT_SPLITS : divide
    PAYMENTS ||--o{ PAYMENT_REFUNDS : reverte
    PAYMENTS ||--o{ DISPUTES : contesta
    PAYMENTS ||--o| RISK_REVIEW_DECISIONS : revisado_por
    USERS ||--o{ RISK_REVIEW_DECISIONS : decide
    USERS ||--o{ DISPUTES : resolve
    USERS ||--o{ INTERNAL_TRANSFERS : inicia
    USERS ||--o{ OPERATOR_AUDIT_LOGS : audita
    ACCOUNTS ||--o{ PAYMENT_SPLITS : recebe
    ACCOUNTS ||--o{ PAYOUTS : origina_saque
    ACCOUNTS ||--o{ DISPUTES : retem
    ACCOUNTS ||--o{ INTERNAL_TRANSFERS : envia
    ACCOUNTS ||--o{ INTERNAL_TRANSFERS : recebe_transf
    LEDGER_TRANSACTIONS ||--o| PAYMENTS : liquida
    LEDGER_TRANSACTIONS ||--o| PAYMENT_REFUNDS : compensa
    LEDGER_TRANSACTIONS ||--o| PAYOUTS : contabiliza
    LEDGER_TRANSACTIONS ||--o{ DISPUTES : movimenta_disputa
    LEDGER_TRANSACTIONS ||--o| INTERNAL_TRANSFERS : registra_transferencia
    LEDGER_TRANSACTIONS ||--|{ LEDGER_ENTRIES : compoe
    ACCOUNTS ||--o{ LEDGER_ENTRIES : movimenta
```

---

## 2. Migration `V1__create_merchants_and_accounts.sql` (Dia 04)

### 2.1 `ledger_core.users`
Operadores internos autenticados via JWT no `web-console`.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único gerado na aplicação (`UUID`). |
| `name` | `VARCHAR(120)` | `NOT NULL` | Nome de exibição do operador. |
| `email` | `VARCHAR(160)` | `NOT NULL UNIQUE` | Login único (case-insensitive / normalizado em lowercase). |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Hash BCrypt da senha (nunca texto puro). |
| `role` | `VARCHAR(20)` | `NOT NULL CHECK (role IN ('ADMIN', 'ANALYST', 'VIEWER'))` | Papel RBAC do operador. |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'))` | Estado da conta do operador. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

**Índices:** `UNIQUE (email)` já cria índice único implícito para autenticação.

---

### 2.2 `ledger_core.merchants`
Estabelecimentos integradores autenticados via `X-API-Key`.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do merchant. |
| `name` | `VARCHAR(160)` | `NOT NULL` | Nome comercial do merchant. |
| `api_key_hash` | `VARCHAR(64)` | `NOT NULL UNIQUE` | Hash **SHA-256 hex** da `X-API-Key` (64 chars). |
| `default_fee_bps` | `INTEGER` | `NOT NULL DEFAULT 250 CHECK (default_fee_bps >= 0 AND default_fee_bps <= 10000)` | Taxa padrão da plataforma em basis points (`250` = `2.50%`). |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED'))` | Estado operacional do merchant. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

**Índices:** `UNIQUE (api_key_hash)` acelera a resolução do filtro `X-API-Key`.

---

### 2.3 `ledger_core.accounts`
Contas contábeis/financeiras com controle de concorrência otimista (`@Version`).

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único da conta. |
| `merchant_id` | `UUID` | `NULL REFERENCES ledger_core.merchants(id)` | Vinculado para `MERCHANT`/`RECIPIENT`; `NULL` permitido para contas sistêmicas (`ESCROW`, `PLATFORM_FEE`). |
| `account_type` | `VARCHAR(30)` | `NOT NULL CHECK (account_type IN ('MERCHANT', 'PLATFORM_FEE', 'ESCROW', 'RECIPIENT'))` | Natureza contábil da conta. |
| `holder_name` | `VARCHAR(160)` | `NOT NULL` | Titular da conta. |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `available_balance_cents` | `BIGINT` | `NOT NULL DEFAULT 0` | Saldo disponível em centavos inteiros. |
| `pending_balance_cents` | `BIGINT` | `NOT NULL DEFAULT 0 CHECK (pending_balance_cents >= 0)` | Saldo pendente/bloqueado em centavos inteiros. |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'BLOCKED'))` | Estado da conta. |
| `version` | `BIGINT` | `NOT NULL DEFAULT 0` | Versão JPA (`@Version`) contra *lost updates*. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

> **Regra Contábil de Saldo (Congelada para Semana 2):**
> - **`CREDIT`** **soma** `amountCents` em `available_balance_cents`; **`DEBIT`** **subtrai** `amountCents` de `available_balance_cents`.
> - A conta sistêmica **`ESCROW`** recebe `DEBIT` na liquidação (`PAYMENT_SETTLEMENT`) e **pode assumir saldo negativo** (representando recursos capturados do adquirente); por isso não há `CHECK (available_balance_cents >= 0)` genérico na tabela `accounts`.
> - A proteção contra saldo insuficiente em contas de recebedores ou estornos é validada na camada de domínio (`LedgerService`).

**Índices V1 (`accounts`):**
- `idx_accounts_merchant_id` ON `ledger_core.accounts (merchant_id)`
- `idx_accounts_type` ON `ledger_core.accounts (account_type)`

---

## 3. Migration `V2__create_ledger_and_payments.sql` (Dia 04)

> **Ordem de criação na V2:** criar `ledger_transactions` antes de `payments` e `ledger_entries` para permitir chave estrangeira direta de `payments.ledger_transaction_id -> ledger_transactions(id)`.

### 3.1 `ledger_core.ledger_transactions` (Imutável — Append-Only)
Cabeçalho de uma movimentação contábil de partidas dobradas.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único da transação contábil. |
| `reference_type` | `VARCHAR(40)` | `NOT NULL CHECK (reference_type IN ('PAYMENT_SETTLEMENT', 'PAYMENT_REFUND', 'MANUAL_ADJUSTMENT', 'MERCHANT_PAYOUT', 'DISPUTE_HOLD', 'DISPUTE_RELEASE', 'DISPUTE_FEE', 'INTERNAL_TRANSFER'))` | Origem da movimentação (`'MERCHANT_PAYOUT'` na `V7`; `'DISPUTE_HOLD'`, `'DISPUTE_RELEASE'`, `'DISPUTE_FEE'` na `V8`; `'INTERNAL_TRANSFER'` na `V9`). |
| `reference_id` | `UUID` | `NOT NULL` | ID da entidade de negócio associada (ex.: `payment.id`). |
| `description` | `VARCHAR(255)` | `NOT NULL` | Descrição auditável do lançamento. |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação (**sem `updated_at`**). |

---

### 3.2 `ledger_core.ledger_entries` (Estritamente Append-Only — Sem `UPDATE`/`DELETE`)
Linhas individuais de débito e crédito. **Invariantes obrigatórios:**
1. Todo lançamento exige **`amountCents > 0`** (nunca zero ou negativo).
2. Toda `ledger_transaction` exige **no mínimo 2 pernas** (`entries.size() >= 2`) e equilíbrio contábil estrito:
   $$\sum \text{amount\_cents (DEBIT)} = \sum \text{amount\_cents (CREDIT)}$$
3. Lançamentos contábeis seguem estritamente a regra `CREDIT` soma e `DEBIT` subtrai `amountCents` do saldo da conta correspondente (`balance_after_cents` registra o snapshot resultante após a movimentação).

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do lançamento. |
| `ledger_transaction_id` | `UUID` | `NOT NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação contábil pai. |
| `account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta movimentada. |
| `direction` | `VARCHAR(10)` | `NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT'))` | Direção do lançamento contábil. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor estritamente positivo em centavos inteiros. |
| `balance_after_cents` | `BIGINT` | `NOT NULL` | Snapshot do saldo da conta imediatamente após este lançamento. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação (**sem `updated_at`**). |

---

### 3.3 `ledger_core.payments`
Registro do ciclo de vida do pagamento e vínculo idempotente.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do pagamento. |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant proprietário da cobrança. |
| `payer_id` | `VARCHAR(120)` | `NOT NULL` | Identificador do pagador no merchant. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor bruto em centavos inteiros (`> 0`). |
| `platform_fee_cents` | `BIGINT` | `NOT NULL DEFAULT 0 CHECK (platform_fee_cents >= 0)` | Taxa calculada da plataforma em centavos. |
| `net_merchant_cents` | `BIGINT` | `NOT NULL DEFAULT 0 CHECK (net_merchant_cents >= 0)` | Valor líquido destinado ao merchant após taxa e splits. |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `payment_method` | `VARCHAR(30)` | `NOT NULL CHECK (payment_method IN ('CARD', 'PIX', 'BOLETO'))` | Meio de pagamento. |
| `description` | `VARCHAR(255)` | `NULL` | Descrição opcional do pedido. |
| `status` | `VARCHAR(30)` | `NOT NULL CHECK (status IN ('CREATED', 'RISK_ANALYSIS', 'AUTHORIZED', 'MANUAL_REVIEW', 'SETTLED', 'DECLINED', 'PARTIALLY_REFUNDED', 'REFUNDED'))` | Estado atual da máquina de estados. |
| `risk_score` | `INTEGER` | `NULL CHECK (risk_score IS NULL OR (risk_score >= 0 AND risk_score <= 100))` | Score retornado pelo `risk-engine-ai` (`0..100`). |
| `risk_decision` | `VARCHAR(20)` | `NULL CHECK (risk_decision IS NULL OR risk_decision IN ('APPROVE', 'REVIEW', 'BLOCK'))` | Decisão antifraude. |
| `reason_codes_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | Lista JSON serializada de `reasonCodes`. |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL` | Chave enviada no header `Idempotency-Key`. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` da requisição. |
| `ledger_transaction_id` | `UUID` | `NULL REFERENCES ledger_core.ledger_transactions(id)` | Preenchida quando liquidado (`SETTLED`). |
| `version` | `BIGINT` | `NOT NULL DEFAULT 0` | Versão JPA (`@Version`). |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

**Constraint Única:** `CONSTRAINT uq_payments_merchant_idempotency UNIQUE (merchant_id, idempotency_key)`

---

### 3.4 `ledger_core.payment_splits`
Regras de repartição calculadas e persistidas para cada pagamento.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do item de split. |
| `payment_id` | `UUID` | `NOT NULL REFERENCES ledger_core.payments(id)` | Pagamento pai. |
| `recipient_account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta `RECIPIENT` beneficiada. |
| `split_type` | `VARCHAR(20)` | `NOT NULL CHECK (split_type IN ('PERCENTAGE', 'FIXED'))` | Tipo de regra de divisão. |
| `percentage_bps` | `INTEGER` | `NULL CHECK (percentage_bps IS NULL OR (percentage_bps > 0 AND percentage_bps <= 10000))` | Percentual em basis points quando `PERCENTAGE`. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor efetivo calculado em centavos inteiros (`> 0`). |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |

**Constraint Única:** `CONSTRAINT uq_payment_splits_payment_recipient UNIQUE (payment_id, recipient_account_id)`

**Índices V2:**
- `idx_payments_merchant_created` ON `ledger_core.payments (merchant_id, created_at DESC)`
- `idx_payments_status_created` ON `ledger_core.payments (status, created_at DESC)`
- `idx_payments_correlation` ON `ledger_core.payments (correlation_id)`
- `idx_payment_splits_payment` ON `ledger_core.payment_splits (payment_id)`
- `idx_ledger_tx_reference` ON `ledger_core.ledger_transactions (reference_type, reference_id)`
- `idx_ledger_tx_created` ON `ledger_core.ledger_transactions (created_at DESC)`
- `idx_ledger_entries_tx` ON `ledger_core.ledger_entries (ledger_transaction_id)`
- `idx_ledger_entries_account_created` ON `ledger_core.ledger_entries (account_id, created_at DESC)`

---

## 4. Migration `V3__create_outbox_events.sql` (Dia 12 — Transactional Outbox)

### 4.1 `ledger_core.outbox_events`
Tabela de eventos transacionais persistidos **na mesma `@Transactional`** que grava `payments` e `ledger_entries` (eliminando *dual-write*), lida pelo `OutboxRelayWorker` para publicação *at-least-once* na exchange `ledger.events` do RabbitMQ conforme [events-rabbitmq.md](file:///C:/Users/aliss/OneDrive/Documentos/AlissonDev/Estudo_Java/ProjetosGitHub/ledgerpulse-platform/docs/contracts/events-rabbitmq.md).

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do registro Outbox (utilizado como `eventId` no envelope RabbitMQ). |
| `aggregate_type` | `VARCHAR(40)` | `NOT NULL` | Tipo do agregado de origem (ex.: `'PAYMENT'`). |
| `aggregate_id` | `UUID` | `NOT NULL` | Identificador do agregado (ex.: `payment.id`). |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant proprietário do evento. |
| `event_type` | `VARCHAR(80)` | `NOT NULL` | Routing key oficial (`payment.created`, `payment.settled`, `payment.declined`, `payment.manual_review_required`, `payment.refunded`, `risk.feedback.recorded`). |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado para o header AMQP. |
| `payload_json` | `TEXT` | `NOT NULL` | Envelope JSON completo conforme `docs/contracts/events-rabbitmq.md`. |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED'))` | Estado de entrega ao broker RabbitMQ. |
| `attempts` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (attempts >= 0)` | Contador de tentativas de publicação pelo relay. |
| `last_error` | `TEXT` | `NULL` | Última mensagem de erro registrada em falha de envio. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação na transação SQL. |
| `published_at` | `TIMESTAMP WITH TIME ZONE` | `NULL` | Data/hora UTC da confirmação de publicação no RabbitMQ. |

**Índices V3 (`outbox_events`):**
- `idx_outbox_status_created` ON `ledger_core.outbox_events (status, created_at ASC)`
- `idx_outbox_aggregate` ON `ledger_core.outbox_events (aggregate_type, aggregate_id)`

---

## 5. Migration `V4__create_risk_review_decisions.sql` (Dia 19 — Revisão Manual Antifraude)

### 5.1 `ledger_core.risk_review_decisions`
Registro auditável da decisão humana (`APPROVE` / `DECLINE`) tomada por analista (`ANALYST` ou `ADMIN`) sobre pagamentos retidos em `MANUAL_REVIEW`.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único da decisão de revisão. |
| `payment_id` | `UUID` | `NOT NULL UNIQUE REFERENCES ledger_core.payments(id)` | Pagamento revisado (no máximo uma decisão final por pagamento). |
| `reviewer_user_id` | `UUID` | `NOT NULL REFERENCES ledger_core.users(id)` | Operador (`ANALYST`/`ADMIN`) que decidiu. |
| `reviewer_email` | `VARCHAR(160)` | `NOT NULL` | Snapshot do email do revisor para auditoria direta. |
| `decision` | `VARCHAR(20)` | `NOT NULL CHECK (decision IN ('APPROVE', 'DECLINE'))` | Decisão registrada na revisão manual. |
| `justification` | `VARCHAR(500)` | `NOT NULL` | Justificativa obrigatória registrada pelo analista (`5..500` chars). |
| `previous_status` | `VARCHAR(30)` | `NOT NULL` | Estado anterior do pagamento (esperado `'MANUAL_REVIEW'`). |
| `resulting_status` | `VARCHAR(30)` | `NOT NULL CHECK (resulting_status IN ('SETTLED', 'DECLINED'))` | Estado resultante após liquidar ou recusar. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` da requisição de revisão. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da decisão. |

**Índices V4 (`risk_review_decisions`):**
- `idx_risk_review_decisions_created` ON `ledger_core.risk_review_decisions (created_at DESC)`

---

## 6. Migration `V5__create_refunds_and_reconciliation.sql` (Dias 30–31 — Estornos Compensatórios & Conciliação)

### 6.1 `ledger_core.payment_refunds` (Append-Only)
Registra cada estorno total ou parcial de pagamento liquidado, sempre vinculado a uma transação contábil compensatória imutável (`PAYMENT_REFUND`) em `ledger_transactions`/`ledger_entries`.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do estorno (`refundId`). |
| `payment_id` | `UUID` | `NOT NULL REFERENCES ledger_core.payments(id)` | Pagamento original estornado. |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant proprietário. |
| `ledger_transaction_id` | `UUID` | `NOT NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação contábil compensatória (`PAYMENT_REFUND`). |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor estornado em centavos inteiros (`> 0`). |
| `platform_fee_reversed_cents` | `BIGINT` | `NOT NULL CHECK (platform_fee_reversed_cents >= 0)` | Parcela da taxa da plataforma revertida em centavos. |
| `net_merchant_reversed_cents` | `BIGINT` | `NOT NULL CHECK (net_merchant_reversed_cents >= 0)` | Parcela debitada da conta `MERCHANT` em centavos. |
| `recipient_reversals_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON serializado `[{ recipientAccountId, amountCents }]` dos splits revertidos. |
| `reason` | `VARCHAR(255)` | `NOT NULL` | Motivo do estorno (`3..255` chars). |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL` | Chave enviada no header `Idempotency-Key`. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação (**sem `updated_at`**). |

**Constraint Única:** `CONSTRAINT uq_payment_refunds_merchant_idempotency UNIQUE (merchant_id, idempotency_key)`

---

### 6.2 `ledger_core.reconciliation_reports`
Armazena relatórios periódicos (`@Scheduled`) e sob demanda (`MANUAL`) de auditoria contábil cruzando `accounts`, `ledger_entries`, `payments` e `payment_refunds`.

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do relatório. |
| `status` | `VARCHAR(20)` | `NOT NULL CHECK (status IN ('BALANCED', 'DIVERGENT'))` | Resultado da auditoria de integridade. |
| `checked_accounts_count` | `INTEGER` | `NOT NULL CHECK (checked_accounts_count >= 0)` | Total de contas auditadas. |
| `divergent_accounts_count` | `INTEGER` | `NOT NULL CHECK (divergent_accounts_count >= 0)` | Quantidade de contas onde saldo difere da soma dos `ledger_entries`. |
| `checked_transactions_count` | `INTEGER` | `NOT NULL CHECK (checked_transactions_count >= 0)` | Total de `ledger_transactions` auditadas. |
| `unbalanced_transactions_count` | `INTEGER` | `NOT NULL CHECK (unbalanced_transactions_count >= 0)` | Quantidade de transações com $\sum \text{DEBIT} \neq \sum \text{CREDIT}$. |
| `total_settled_payments_cents` | `BIGINT` | `NOT NULL CHECK (total_settled_payments_cents >= 0)` | Soma bruta de pagamentos liquidados (`SETTLED`, `PARTIALLY_REFUNDED`, `REFUNDED`). |
| `total_ledger_settlements_cents` | `BIGINT` | `NOT NULL CHECK (total_ledger_settlements_cents >= 0)` | Soma dos débitos de `ESCROW` em `PAYMENT_SETTLEMENT`. |
| `total_refunds_cents` | `BIGINT` | `NOT NULL CHECK (total_refunds_cents >= 0)` | Soma de `payment_refunds.amount_cents`. |
| `total_ledger_refunds_cents` | `BIGINT` | `NOT NULL CHECK (total_ledger_refunds_cents >= 0)` | Soma dos créditos de `ESCROW` em `PAYMENT_REFUND`. |
| `discrepancy_cents` | `BIGINT` | `NOT NULL` | Soma total de discrepâncias detectadas em centavos (`0` quando `BALANCED`). |
| `trigger_source` | `VARCHAR(20)` | `NOT NULL CHECK (trigger_source IN ('MANUAL', 'SCHEDULED'))` | Origem da execução. |
| `findings_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | Lista JSON serializada de inconsistências encontradas. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` da execução. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da auditoria. |

---

## 7. Migration `V6__add_performance_indexes.sql` (Dia 35 — Índices Compostos & Revisão)

> **Nota de Versionamento Flyway:** No rascunho inicial do Roadmap (Dia 35), a migration de índices estava prevista como `V4`. Como a Semana 3 criou `V4__create_risk_review_decisions.sql` e a Semana 5 cria `V5__create_refunds_and_reconciliation.sql`, a migration de performance da Semana 5 assume oficialmente a versão **`V6__add_performance_indexes.sql`**, sem duplicar nenhum índice já criado em `V1`–`V4`.

### 7.1 Novos Índices Compostos (`V6`)

| Índice | Tabela & Colunas | Consultas Otimizadas |
| :--- | :--- | :--- |
| `idx_payments_merchant_status_created` | `ledger_core.payments (merchant_id, status, created_at DESC)` | Listagem filtrada por merchant + status (`GET /api/v1/payments`), KPIs e conciliação. |
| `idx_payments_status_risk_created` | `ledger_core.payments (status, risk_score DESC, created_at DESC)` | Fila de revisão antifraude (`GET /api/v1/risk/reviews` com `status = 'MANUAL_REVIEW'` e `minRiskScore`). |
| `idx_payments_payer_created` | `ledger_core.payments (payer_id, created_at DESC)` | Cálculo de velocidade (`velocity_1h`) e auditoria por pagador. |
| `idx_payment_refunds_payment_created` | `ledger_core.payment_refunds (payment_id, created_at DESC)` | Listagem `GET /api/v1/payments/{id}/refunds` e cálculo de saldo já estornado. |
| `idx_reconciliation_reports_created` | `ledger_core.reconciliation_reports (created_at DESC)` | Paginação `GET /api/v1/reconciliation/reports` e exportação CSV ordenada. |

### 7.2 Análise `EXPLAIN ANALYZE` Esperada (PostgreSQL 16)
- **Filtro combinado de pagamentos (`WHERE merchant_id = ? AND status = ? ORDER BY created_at DESC LIMIT 20`):** substitui `Index Scan` em `idx_payments_merchant_created` + `Filter` em memória por **`Index Scan`** direto em `idx_payments_merchant_status_created`, já entregando as linhas na ordem `created_at DESC` sem etapa extra de `Sort`.
- **Fila de revisão manual (`WHERE status = 'MANUAL_REVIEW' AND risk_score >= ? ORDER BY risk_score DESC, created_at DESC`):** utiliza **`Index Scan`** em `idx_payments_status_risk_created` sem leitura de linhas `SETTLED`/`DECLINED`.
- **Velocidade 1h por pagador (`WHERE payer_id = ? AND created_at >= ?`):** utiliza **`Index Only Scan`** / **`Index Scan`** em `idx_payments_payer_created` em vez de `Seq Scan` na tabela `payments`.
- **Histórico de estornos (`WHERE payment_id = ? ORDER BY created_at DESC`):** utiliza **`Index Scan`** em `idx_payment_refunds_payment_created` em vez de `Seq Scan` + `Sort`.
- **Relatórios de conciliação (`ORDER BY created_at DESC LIMIT 20`):** utiliza **`Index Scan`** em `idx_reconciliation_reports_created`.

### 7.3 Checklist de Revisão de Segurança & Performance (Semana 5)
- [x] **Rate Limiting Token Bucket Redis por `X-API-Key`:** devolve `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` e `HTTP 429` (`rate-limit-exceeded`) + `Retry-After`.
- [x] **Idempotência em Pagamentos e Estornos:** `Idempotency-Key` + hash SHA-256 do payload no Redis + constraint única em SQL (`uq_payments_merchant_idempotency` e `uq_payment_refunds_merchant_idempotency`), retornando `409 Conflict` em divergência.
- [x] **Concorrência & Imutabilidade:** `@Version` em `accounts` e `payments`; `ledger_entries` e `payment_refunds` estritamente append-only (sem `UPDATE`/`DELETE`).
- [x] **Precisão Monetária:** 100% centavos inteiros (`BIGINT` / `long`), zero `float`/`double`.
- [x] **Segurança de API e Transporte:** SSE autenticado via header `Authorization: Bearer <jwt>` (`fetch` + `ReadableStream`), zero segredos em logs/respostas RFC 7807, `X-Correlation-Id` propagado ponta a ponta.

---

## 8. Migration `V7__create_payouts.sql` (`v1.1` — Payouts / Saques)

### 8.1 Atualização de Constraint em `ledger_core.ledger_transactions`
A `V7` amplia a constraint `chk_ledger_tx_reference_type` de forma portátil (PostgreSQL 16 e H2 `2.2.224` `MODE=PostgreSQL`):

```sql
ALTER TABLE ledger_core.ledger_transactions
    DROP CONSTRAINT chk_ledger_tx_reference_type;

ALTER TABLE ledger_core.ledger_transactions
    ADD CONSTRAINT chk_ledger_tx_reference_type
    CHECK (reference_type IN ('PAYMENT_SETTLEMENT', 'PAYMENT_REFUND', 'MANUAL_ADJUSTMENT', 'MERCHANT_PAYOUT'));
```

### 8.2 `ledger_core.payouts` (Append-Only)
Registra saques / liquidações bancárias solicitadas sobre contas `MERCHANT` ou `RECIPIENT` com partidas dobradas (`MERCHANT_PAYOUT`: `DEBIT` conta origem `amount_cents`, `CREDIT PLATFORM_FEE` `payout_fee_cents` quando `> 0`, `CREDIT ESCROW` `net_payout_cents`).

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do payout. |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant proprietário da conta sacada. |
| `account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta `MERCHANT` ou `RECIPIENT` debitada. |
| `ledger_transaction_id` | `UUID` | `NOT NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação contábil (`MERCHANT_PAYOUT`) no Ledger. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor bruto debitado da conta em centavos inteiros. |
| `payout_fee_cents` | `BIGINT` | `NOT NULL DEFAULT 0 CHECK (payout_fee_cents >= 0)` | Tarifa aplicada (`0` para `PIX`, `150` para `BANK_TRANSFER`). |
| `net_payout_cents` | `BIGINT` | `NOT NULL CHECK (net_payout_cents > 0)` | Valor líquido liquidado (`amount_cents - payout_fee_cents`). |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `payout_method` | `VARCHAR(30)` | `NOT NULL CHECK (payout_method IN ('PIX', 'BANK_TRANSFER'))` | Método de saque/transferência. |
| `destination_key` | `VARCHAR(160)` | `NOT NULL` | Chave PIX ou identificador de conta bancária destino (`3..160` chars). |
| `description` | `VARCHAR(255)` | `NULL` | Descrição opcional do saque. |
| `status` | `VARCHAR(30)` | `NOT NULL CHECK (status IN ('SETTLED'))` | Estado do payout. |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL` | Chave enviada no header `Idempotency-Key`. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação (**sem `updated_at`**). |

**Constraint Única:** `CONSTRAINT uq_payouts_merchant_idempotency UNIQUE (merchant_id, idempotency_key)`

**Índices V7 (`payouts`):**
- `idx_payouts_merchant_created` ON `ledger_core.payouts (merchant_id, created_at DESC)`
- `idx_payouts_account_created` ON `ledger_core.payouts (account_id, created_at DESC)`

---

## 9. Migration `V8__create_disputes.sql` (`v1.2` — Disputes / Chargebacks)

### 9.1 Atualização de Constraint em `ledger_core.ledger_transactions`
A `V8` amplia a constraint `chk_ledger_tx_reference_type` de forma portátil (PostgreSQL 16 e H2 `2.2.224` `MODE=PostgreSQL`):

```sql
ALTER TABLE ledger_core.ledger_transactions
    DROP CONSTRAINT chk_ledger_tx_reference_type;

ALTER TABLE ledger_core.ledger_transactions
    ADD CONSTRAINT chk_ledger_tx_reference_type
    CHECK (reference_type IN (
        'PAYMENT_SETTLEMENT',
        'PAYMENT_REFUND',
        'MANUAL_ADJUSTMENT',
        'MERCHANT_PAYOUT',
        'DISPUTE_HOLD',
        'DISPUTE_RELEASE',
        'DISPUTE_FEE'
    ));
```

### 9.2 `ledger_core.disputes`
Registra disputas e chargebacks sobre pagamentos liquidados (`SETTLED` ou `PARTIALLY_REFUNDED`), aplicando retenção imediata (`DISPUTE_HOLD`: `DEBIT` conta `MERCHANT` → `CREDIT` conta sistêmica `ESCROW` em `amount_cents`) e posterior resolução:
- **`outcome = 'WON'`:** executa `DISPUTE_RELEASE` (`DEBIT ESCROW` → `CREDIT MERCHANT` em `amount_cents`) e preenche `resolution_ledger_transaction_id`.
- **`outcome = 'LOST'`:** o principal permanece retido na `ESCROW`; quando `applyDisputeFee == true`, cobra tarifa fixa de **`1500` centavos (`R$ 15,00`)** via `DISPUTE_FEE` (`DEBIT MERCHANT` → `CREDIT PLATFORM_FEE`) gravando `dispute_fee_cents = 1500`.

```sql
CREATE TABLE ledger_core.disputes (
    id                                UUID         PRIMARY KEY,
    merchant_id                       UUID         NOT NULL REFERENCES ledger_core.merchants(id),
    payment_id                        UUID         NOT NULL REFERENCES ledger_core.payments(id),
    account_id                        UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    hold_ledger_transaction_id        UUID         NOT NULL REFERENCES ledger_core.ledger_transactions(id),
    resolution_ledger_transaction_id  UUID         NULL REFERENCES ledger_core.ledger_transactions(id),
    amount_cents                      BIGINT       NOT NULL CHECK (amount_cents > 0),
    dispute_fee_cents                 BIGINT       NOT NULL DEFAULT 0 CHECK (dispute_fee_cents >= 0),
    currency                          VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    reason_code                       VARCHAR(40)  NOT NULL CHECK (reason_code IN ('FRAUDULENT', 'DUPLICATE', 'PRODUCT_NOT_RECEIVED', 'UNRECOGNIZED', 'CREDIT_NOT_PROCESSED')),
    reason_description                VARCHAR(255) NULL,
    resolution_notes                  VARCHAR(500) NULL,
    status                            VARCHAR(20)  NOT NULL CHECK (status IN ('OPEN', 'WON', 'LOST')),
    resolved_by                       UUID         NULL REFERENCES ledger_core.users(id),
    resolved_at                       TIMESTAMP WITH TIME ZONE NULL,
    idempotency_key                   VARCHAR(128) NOT NULL,
    correlation_id                    VARCHAR(64)  NOT NULL,
    version                           BIGINT       NOT NULL DEFAULT 0,
    created_at                        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_disputes_merchant_idempotency UNIQUE (merchant_id, idempotency_key)
);

CREATE INDEX idx_disputes_merchant_status_created
    ON ledger_core.disputes (merchant_id, status, created_at DESC);

CREATE INDEX idx_disputes_payment_created
    ON ledger_core.disputes (payment_id, created_at DESC);
```

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único da disputa. |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant associado ao pagamento contestado. |
| `payment_id` | `UUID` | `NOT NULL REFERENCES ledger_core.payments(id)` | Pagamento alvo da disputa (`SETTLED` ou `PARTIALLY_REFUNDED`). |
| `account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta `MERCHANT` debitada na retenção `DISPUTE_HOLD`. |
| `hold_ledger_transaction_id` | `UUID` | `NOT NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação contábil (`DISPUTE_HOLD`) de abertura. |
| `resolution_ledger_transaction_id` | `UUID` | `NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação de resolução (`DISPUTE_RELEASE` em `WON` ou `DISPUTE_FEE` em `LOST` com tarifa). |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor disputado/retido em centavos inteiros. |
| `dispute_fee_cents` | `BIGINT` | `NOT NULL DEFAULT 0 CHECK (dispute_fee_cents >= 0)` | Tarifa aplicada na resolução `LOST` (`1500` quando `applyDisputeFee = true`, senão `0`). |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `reason_code` | `VARCHAR(40)` | `NOT NULL CHECK (reason_code IN ('FRAUDULENT', 'DUPLICATE', 'PRODUCT_NOT_RECEIVED', 'UNRECOGNIZED', 'CREDIT_NOT_PROCESSED'))` | Motivo oficial do chargeback/disputa. |
| `reason_description` | `VARCHAR(255)` | `NULL` | Detalhamento opcional na abertura da disputa. |
| `resolution_notes` | `VARCHAR(500)` | `NULL` | Parecer registrado pelo analista/admin na resolução (`3..500` chars). |
| `status` | `VARCHAR(20)` | `NOT NULL CHECK (status IN ('OPEN', 'WON', 'LOST'))` | Estado atual da disputa. |
| `resolved_by` | `UUID` | `NULL REFERENCES ledger_core.users(id)` | Operador (`ADMIN`/`ANALYST`) que concluiu a resolução. |
| `resolved_at` | `TIMESTAMP WITH TIME ZONE` | `NULL` | Data/hora UTC da resolução. |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL` | Chave enviada no header `Idempotency-Key` na abertura. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado. |
| `version` | `BIGINT` | `NOT NULL DEFAULT 0` | Versão JPA (`@Version`) contra resolução concorrente. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

**Constraint Única:** `CONSTRAINT uq_disputes_merchant_idempotency UNIQUE (merchant_id, idempotency_key)`

**Índices V8 (`disputes`):**
- `idx_disputes_merchant_status_created` ON `ledger_core.disputes (merchant_id, status, created_at DESC)`
- `idx_disputes_payment_created` ON `ledger_core.disputes (payment_id, created_at DESC)`

---

## 10. Migration `V9__create_internal_transfers.sql` (`v1.3` — Transferências Internas)

### 10.1 Atualização de Constraint em `ledger_core.ledger_transactions`
A `V9` amplia a constraint `chk_ledger_tx_reference_type` de forma portátil (PostgreSQL 16 e H2 `2.2.224` `MODE=PostgreSQL`) adicionando `'INTERNAL_TRANSFER'`:

```sql
ALTER TABLE ledger_core.ledger_transactions
    DROP CONSTRAINT chk_ledger_tx_reference_type;

ALTER TABLE ledger_core.ledger_transactions
    ADD CONSTRAINT chk_ledger_tx_reference_type
    CHECK (reference_type IN (
        'PAYMENT_SETTLEMENT',
        'PAYMENT_REFUND',
        'MANUAL_ADJUSTMENT',
        'MERCHANT_PAYOUT',
        'DISPUTE_HOLD',
        'DISPUTE_RELEASE',
        'DISPUTE_FEE',
        'INTERNAL_TRANSFER'
    ));
```

### 10.2 `ledger_core.internal_transfers` (Append-Only)
Registra transferências internas em partidas dobradas (`INTERNAL_TRANSFER`: `DEBIT` conta origem `amount_cents` → `CREDIT` conta destino `amount_cents`), restritas a contas `ACTIVE` do tipo `MERCHANT` ou `RECIPIENT` (protegendo contas sistêmicas `ESCROW` e `PLATFORM_FEE`).

```sql
CREATE TABLE ledger_core.internal_transfers (
    id                      UUID         PRIMARY KEY,
    source_account_id       UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    destination_account_id  UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    ledger_transaction_id   UUID         NOT NULL REFERENCES ledger_core.ledger_transactions(id),
    amount_cents            BIGINT       NOT NULL CHECK (amount_cents > 0),
    currency                VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    description             VARCHAR(255) NULL,
    initiated_by            UUID         NOT NULL REFERENCES ledger_core.users(id),
    idempotency_key         VARCHAR(128) NOT NULL,
    correlation_id          VARCHAR(64)  NOT NULL,
    version                 BIGINT       NOT NULL DEFAULT 0,
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_internal_transfers_distinct_accounts CHECK (source_account_id <> destination_account_id),
    CONSTRAINT uq_internal_transfers_scope_idempotency UNIQUE (source_account_id, idempotency_key)
);

CREATE INDEX idx_internal_transfers_source_created
    ON ledger_core.internal_transfers (source_account_id, created_at DESC);

CREATE INDEX idx_internal_transfers_dest_created
    ON ledger_core.internal_transfers (destination_account_id, created_at DESC);
```

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único da transferência interna. |
| `source_account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta `ACTIVE` (`MERCHANT` ou `RECIPIENT`) debitada. |
| `destination_account_id` | `UUID` | `NOT NULL REFERENCES ledger_core.accounts(id)` | Conta `ACTIVE` (`MERCHANT` ou `RECIPIENT`) creditada (`<> source_account_id`). |
| `ledger_transaction_id` | `UUID` | `NOT NULL REFERENCES ledger_core.ledger_transactions(id)` | Transação contábil (`INTERNAL_TRANSFER`) no Ledger. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor transferido em centavos inteiros. |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `description` | `VARCHAR(255)` | `NULL` | Descrição opcional da movimentação interna. |
| `initiated_by` | `UUID` | `NOT NULL REFERENCES ledger_core.users(id)` | Operador (`ADMIN`/`ANALYST`) autenticado via JWT que iniciou a transferência. |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL` | Chave enviada no header obrigatório `Idempotency-Key`. |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado. |
| `version` | `BIGINT` | `NOT NULL DEFAULT 0` | Versão JPA (`@Version`) para integridade otimista. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação (**sem `updated_at`**). |

**Constraints Única & Check:**
- `CONSTRAINT chk_internal_transfers_distinct_accounts CHECK (source_account_id <> destination_account_id)`
- `CONSTRAINT uq_internal_transfers_scope_idempotency UNIQUE (source_account_id, idempotency_key)`

**Índices V9 (`internal_transfers`):**
- `idx_internal_transfers_source_created` ON `ledger_core.internal_transfers (source_account_id, created_at DESC)`
- `idx_internal_transfers_dest_created` ON `ledger_core.internal_transfers (destination_account_id, created_at DESC)`

---

## 11. Migration `V10__create_operator_audit_logs.sql` (`v1.4` — Auditoria Imutável de Operadores)

### 11.1 `ledger_core.operator_audit_logs` (Estritamente Append-Only)
Registra ações administrativas e operacionais críticas (ex.: bloqueio/desbloqueio de contas `ACCOUNT_STATUS_CHANGED`, replay individual/em lote do Transactional Outbox `OUTBOX_EVENT_REQUEUED` / `OUTBOX_FAILED_REQUEUED`, etc.) sem `UPDATE` nem `DELETE`.

```sql
CREATE TABLE ledger_core.operator_audit_logs (
    id              UUID         PRIMARY KEY,
    actor_user_id   UUID         NULL REFERENCES ledger_core.users(id),
    actor_email     VARCHAR(160) NOT NULL,
    actor_role      VARCHAR(30)  NOT NULL,
    action          VARCHAR(60)  NOT NULL,
    resource_type   VARCHAR(40)  NOT NULL,
    resource_id     UUID         NULL,
    details_json    TEXT         NOT NULL,
    correlation_id  VARCHAR(64)  NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_logs_created
    ON ledger_core.operator_audit_logs (created_at DESC);

CREATE INDEX idx_audit_logs_action_created
    ON ledger_core.operator_audit_logs (action, created_at DESC);

CREATE INDEX idx_audit_logs_resource
    ON ledger_core.operator_audit_logs (resource_type, resource_id, created_at DESC);
```

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do registro de auditoria. |
| `actor_user_id` | `UUID` | `NULL REFERENCES ledger_core.users(id)` | ID do usuário interno autenticado (quando disponível). |
| `actor_email` | `VARCHAR(160)` | `NOT NULL` | Email/identidade do operador que executou a ação. |
| `actor_role` | `VARCHAR(30)` | `NOT NULL` | Role autenticada do ator (ex.: `ADMIN`, `ANALYST`). |
| `action` | `VARCHAR(60)` | `NOT NULL` | Nome canônico da ação auditada (ex.: `ACCOUNT_STATUS_CHANGED`, `OUTBOX_EVENT_REQUEUED`, `OUTBOX_FAILED_REQUEUED`). |
| `resource_type` | `VARCHAR(40)` | `NOT NULL` | Tipo do recurso afetado (ex.: `ACCOUNT`, `OUTBOX_EVENT`). |
| `resource_id` | `UUID` | `NULL` | Identificador do recurso afetado (opcional em ações em lote). |
| `details_json` | `TEXT` | `NOT NULL` | Metadados estruturados JSON serializados como `TEXT` (proibido `JSONB` por portabilidade H2). |
| `correlation_id` | `VARCHAR(64)` | `NOT NULL` | `X-Correlation-Id` propagado da requisição. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Timestamp UTC da ação (**sem `updated_at`**). |

**Índices V10 (`operator_audit_logs`):**
- `idx_audit_logs_created` ON `ledger_core.operator_audit_logs (created_at DESC)`
- `idx_audit_logs_action_created` ON `ledger_core.operator_audit_logs (action, created_at DESC)`
- `idx_audit_logs_resource` ON `ledger_core.operator_audit_logs (resource_type, resource_id, created_at DESC)`

---

## 12. Migration `V11__create_payment_links.sql` (`v1.5` — Hosted Payment Links)

### 12.1 `ledger_core.payment_links`
Armazena links reutilizáveis de pagamento configurados por merchants ou operadores (`ADMIN`/`ANALYST`), controlando validade (`expires_at`), limite de usos (`max_uses`, `current_uses`) e controle de concorrência otimista (`version`) durante o checkout idempotente (`POST /api/v1/payment-links/{code}/checkout`).

```sql
CREATE TABLE ledger_core.payment_links (
    id              UUID         PRIMARY KEY,
    merchant_id     UUID         NOT NULL REFERENCES ledger_core.merchants(id),
    code            VARCHAR(32)  NOT NULL UNIQUE,
    title           VARCHAR(120) NOT NULL,
    description     VARCHAR(255) NULL,
    amount_cents    BIGINT       NOT NULL CHECK (amount_cents > 0),
    currency        VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    allowed_methods VARCHAR(60)  NOT NULL,
    max_uses        INTEGER      NULL CHECK (max_uses IS NULL OR max_uses > 0),
    current_uses    INTEGER      NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
    status          VARCHAR(20)  NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED', 'EXHAUSTED', 'EXPIRED')),
    expires_at      TIMESTAMP WITH TIME ZONE NULL,
    version         BIGINT       NOT NULL DEFAULT 0,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_payment_links_merchant_created
    ON ledger_core.payment_links (merchant_id, created_at DESC);

CREATE INDEX idx_payment_links_code
    ON ledger_core.payment_links (code);
```

| Coluna | Tipo SQL | Restrições / Default | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PRIMARY KEY` | Identificador único do link de pagamento. |
| `merchant_id` | `UUID` | `NOT NULL REFERENCES ledger_core.merchants(id)` | Merchant proprietário do link. |
| `code` | `VARCHAR(32)` | `NOT NULL UNIQUE` | Código curto único usado nas rotas `/code/{code}` e `/{code}/checkout`. |
| `title` | `VARCHAR(120)` | `NOT NULL` | Título exibido no checkout hospedado (`3..120` chars). |
| `description` | `VARCHAR(255)` | `NULL` | Descrição opcional do item/serviço. |
| `amount_cents` | `BIGINT` | `NOT NULL CHECK (amount_cents > 0)` | Valor fixo cobrado no checkout em centavos inteiros. |
| `currency` | `VARCHAR(3)` | `NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')` | Moeda ISO-4217. |
| `allowed_methods` | `VARCHAR(60)` | `NOT NULL` | Subconjunto não-vazio serializado de `CARD`, `PIX`, `BOLETO`. |
| `max_uses` | `INTEGER` | `NULL CHECK (max_uses IS NULL OR max_uses > 0)` | Limite máximo opcional de checkouts efetivados. |
| `current_uses` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (current_uses >= 0)` | Contador de checkouts concluídos (incrementado apenas quando `!replayed`). |
| `status` | `VARCHAR(20)` | `NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED', 'EXHAUSTED', 'EXPIRED'))` | Estado atual do ciclo de vida do link. |
| `expires_at` | `TIMESTAMP WITH TIME ZONE` | `NULL` | Data/hora UTC de expiração (calculada por `expiresInHours` na criação). |
| `version` | `BIGINT` | `NOT NULL DEFAULT 0` | Versão JPA (`@Version`) contra race conditions de `max_uses`. |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC de criação. |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Data/hora UTC da última atualização. |

**Índices V11 (`payment_links`):**
- `idx_payment_links_merchant_created` ON `ledger_core.payment_links (merchant_id, created_at DESC)`
- `idx_payment_links_code` ON `ledger_core.payment_links (code)`

---

## 13. Nota de Portabilidade DDL (PostgreSQL 16 ↔ H2 `2.2.224` `MODE=PostgreSQL`)

Para que os testes automatizados (`mvn test` usando H2 em memória e `mvn verify` com Testcontainers) executem **exatamente as mesmas migrations Flyway `V1` a `V11`** sem falhas de sintaxe:

1. **JDBC URL recomendada para `application-test.yml` (H2):**
   `jdbc:h2:mem:ledgerpulse_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core`
2. **Qualificação explícita de schema:** todas as tabelas e FKs nas migrations usam o prefixo `ledger_core.` (com `spring.flyway.schemas=ledger_core` e `spring.jpa.properties.hibernate.default_schema=ledger_core`). Não usar comandos exclusivos como `SET search_path` dentro de `V1`–`V11`.
3. **Tipos de data e texto portáteis (Regra Obrigatória):**
   - Usar **sempre `TIMESTAMP WITH TIME ZONE`** e **nunca `TIMESTAMPTZ`** no DDL (garante compatibilidade estrita com H2 `2.2.224` `MODE=PostgreSQL` e PostgreSQL 16), sempre com `DEFAULT CURRENT_TIMESTAMP` (evitar `NOW()` ou casts `::jsonb`).
   - Usar `TEXT` para `reason_codes_json` (`V2`), `payload_json` (`V3`), `recipient_reversals_json`, `findings_json` (`V5`) e `details_json` (`V10`) em vez de `JSONB` (evita divergência de dialeto no H2).
   - Usar `VARCHAR(3)` em vez de `CHAR(3)` para `currency` (evita padding inconsistente entre JDBC drivers).
4. **Geração de UUID na aplicação:** não utilizar `CREATE EXTENSION pgcrypto/uuid-ossp` nem `DEFAULT gen_random_uuid()` no DDL; todos os UUIDs são atribuídos no Java (`UUID.randomUUID()`).
5. **Índices com ordenação:** índices simples e compostos (`ASC`/`DESC`) descritos em `V1`–`V11` funcionam tanto em PostgreSQL 16 quanto no H2 `2.2.224` em `MODE=PostgreSQL`.

---

## 14. Semente Dev Local Padronizada (`dev` / `test`)

Para viabilizar imediatamente os testes da Semana 1 (Dias 05 e 07 — login JWT, verificação RBAC e autenticação `X-API-Key`), Semana 2 (Split, Ledger e Outbox), Semana 3 (Antifraude e Revisão Manual), Semana 5 (Estornos, Conciliação, Dashboard e Rate Limit), `v1.1` (Payouts), `v1.2` (Disputes), `v1.3` (Internal Transfers & Admin Merchants), `v1.4` (Operator Audit Logs, Account Status & Outbox Replay) e `v1.5` (Hosted Payment Links & Admin Users RBAC), o ambiente local e de teste deve provisionar os registros determinísticos abaixo **somente fora de produção** (via `ApplicationRunner` com `@Profile({"local", "dev", "test"})` ou pasta Flyway `classpath:db/seed` carregada apenas em `dev`/`test`, nunca hardcoded para produção):

### 14.1 Operadores Internos (`ledger_core.users`)
Senha padrão de desenvolvimento para todos: **`LedgerPulse@2026`** (armazenada como hash **BCrypt**).

| ID (`UUID`) | Nome | Email | Role |
| :--- | :--- | :--- | :--- |
| `11111111-1111-4111-8111-111111111111` | `LedgerPulse Admin` | `admin@ledgerpulse.dev` | `ADMIN` |
| `11111111-1111-4111-8111-111111111112` | `LedgerPulse Analyst` | `analyst@ledgerpulse.dev` | `ANALYST` |
| `11111111-1111-4111-8111-111111111113` | `LedgerPulse Viewer` | `viewer@ledgerpulse.dev` | `VIEWER` |

### 14.2 Merchant Demo (`ledger_core.merchants`)
- **ID:** `7b92c3e0-1f42-4876-a1e2-901283471234`
- **Nome:** `Acme Fintech Store`
- **`default_fee_bps`:** `250` (`2.50%`)
- **`status`:** `ACTIVE`
- **`X-API-Key` de dev (texto puro enviado pelos clientes):** `lp_test_merchant_key_v1`
- **`api_key_hash` armazenado no banco (SHA-256 hex lowercase):**
  `c7c6a21450462cbc3ab9eba66cb46fc1fa55686c524415346dcc58b55d8ae319`

### 14.3 Contas Iniciais Padrão (`ledger_core.accounts`)
| ID (`UUID`) | `merchant_id` | `account_type` | `holder_name` | Saldo Inicial |
| :--- | :--- | :--- | :--- | :---: |
| `00000000-0000-4000-8000-000000000001` | `NULL` | `ESCROW` | `LedgerPulse Clearing Escrow` | `0` |
| `00000000-0000-4000-8000-000000000002` | `NULL` | `PLATFORM_FEE` | `LedgerPulse Platform Revenue` | `0` |
| `7b92c3e0-1f42-4876-a1e2-901283471234` | `7b92c3e0-1f42-4876-a1e2-901283471234` | `MERCHANT` | `Acme Fintech Store Main` | `0` |
| `22222222-2222-4222-8222-222222222222` | `7b92c3e0-1f42-4876-a1e2-901283471234` | `RECIPIENT` | `Partner Seller Alpha` | `0` |
