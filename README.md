# 💳 LedgerPulse Platform (`v1.4.0`)

[![LedgerPulse CI](https://img.shields.io/badge/CI-LedgerPulse_CI_(5_Jobs)-2ea44f?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Java 21](https://img.shields.io/badge/Java-21_LTS-ED8B00?logo=openjdk&logoColor=white)](services/ledger-core-api/pom.xml)
[![Python 3.12/3.13](https://img.shields.io/badge/Python-3.12_%7C_3.13-3776AB?logo=python&logoColor=white)](services/risk-engine-ai/requirements.txt)
[![React 18 + TS](https://img.shields.io/badge/React-18_%2B_TypeScript-61DAFB?logo=react&logoColor=111)](apps/web-console/package.json)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-9_Containers-2496ED?logo=docker&logoColor=white)](docker-compose.yml)

> **Plataforma Fintech B2B Distribuída & Full-Stack** — Double-Entry Ledger imutável, Split de Marketplace, Payouts (`PIX` / `BANK_TRANSFER`), Disputes/Chargebacks (`V8`) e Transferências Internas (`V9`) em centavos inteiros, Auditoria Imutável de Operadores (`V10` + Export CSV), Bloqueio/Desbloqueio de Contas (`PATCH /api/v1/accounts/{id}/status` + SSE), Operação & Replay do Outbox (`/ops-audit`), Antifraude híbrido com IA + Explicabilidade & Simulador de Políticas de Threshold (`POST /v1/risk/simulate-thresholds`), Webhooks HMAC-SHA256 com Virtual Threads, Export CSV & Stats por Endpoint, Dashboard Real-Time via SSE e Observabilidade SLO com **7 alertas Prometheus (`alerts.yml`)** + **18 painéis Grafana**.

---

## 🎯 Diferenciais de Engenharia

- **Double-Entry Ledger Imutável (Partidas Dobradas):** Todo pagamento, estorno (`REFUND` / `PARTIALLY_REFUNDED`), payout (`POST/GET /api/v1/payouts`), disputa/chargeback (`V8`, `POST /api/v1/disputes` e `/resolve`) e transferência interna entre contas (`V9`, `POST/GET /api/v1/transfers`, `INTERNAL_TRANSFER`) gera lançamentos append-only garantindo $\sum \text{Débitos} = \sum \text{Créditos}$, sem `UPDATE` ou `DELETE` em `ledger_entries`, com extrato contábil CSV por conta (`GET /api/v1/accounts/{id}/statement.csv`).
- **Auditoria Imutável, Contas & Governança de Merchants:** Todos os valores trafegam em centavos inteiros (`BIGINT`/`long`/`int`), com gestão administrativa de merchants e rotação de `X-API-Key` (`/merchants`, `/api/v1/admin/merchants`), **bloqueio/desbloqueio administrativo de contas (`PATCH /api/v1/accounts/{id}/status` emitindo SSE `account.status_changed`)** e **trilha imutável de auditoria de operadores (`V10`, `/api/v1/admin/audit-logs` e Export CSV)**.
- **Concorrência, Idempotência & Operação do Outbox Transacional:** Saldos protegidos por `@Version` (*Optimistic Locking* retornando `HTTP 409` em corrida), `Idempotency-Key` no Redis + hash SHA-256 canônico (`X-Idempotent-Replay: true`) e **console operacional de inspeção/replay do Transactional Outbox (`/ops-audit`, `/api/v1/admin/outbox/*`)**.
- **Antifraude Poliglota com Resiliência (`Resilience4j`):** `ledger-core-api` (Java 21) consulta `risk-engine-ai` (Python FastAPI + `IsolationForest` + `RandomForestClassifier` + regras determinísticas) protegido por Timeout, Retry e Circuit Breaker com fallback seguro para `MANUAL_REVIEW` (`RISK_ENGINE_UNAVAILABLE`), além de Batch Scoring (`POST /v1/risk/evaluate/batch`), Rule Catalog (`GET /v1/risk/rules`), Explicabilidade (`POST /v1/risk/explain`) e **Simulador *what-if* de Políticas de Threshold (`POST /v1/risk/simulate-thresholds`)** (`v1.4`).
- **Transactional Outbox + Webhooks HMAC-SHA256 + DLQ:** Eventos persistidos na mesma transação SQL do Ledger antes de serem publicados no RabbitMQ (`ledger.events`). O `webhook-dispatcher` (Java 21 Virtual Threads) assina payloads (`X-LedgerPulse-Signature: t=...,v1=...`), executa retries com TTL exponencial (`5s → 30s → 120s`), suporta lifecycle `ACTIVE`/`PAUSED`, rotação de segredo HMAC com *one-time reveal* (`/rotate-secret`), Test Ping sintético (`test-ping`), Summary (`/summary`), **Endpoint Stats (`GET /api/v1/webhooks/endpoints/{endpointId}/stats`)**, **Export CSV de Entregas (`GET /api/v1/webhooks/deliveries/export.csv`)** e replay DLQ individual ou em lote (`/dlq/replay-batch`).
- **Tempo Real & Observabilidade SLO Zero-Click:** Stream SSE via `fetch()` + `ReadableStream` autenticado com JWT, Central de Disputas (`/disputes`), Pagamentos & Estornos (`/payments`), Merchants (`/merchants`) e **Operação & Auditoria (`/ops-audit`)** no Console Web, conciliação contábil `@Scheduled` + CSV, Rate Limiting Token Bucket em Redis (`HTTP 429`), **7 alertas operacionais/SLO (`infra/prometheus/alerts.yml`)** e **18 painéis Grafana** pré-provisionados consumindo Prometheus.

---

## 🏗️ Arquitetura dos 9 Containers

```mermaid
flowchart LR
    WEB["web-console<br/>React + TS + Nginx<br/>(:5173 -> :80)"] -->|"REST + SSE + JWT"| CORE["ledger-core-api<br/>Java 21 + Spring Boot 3<br/>(:8080)"]
    MERCHANT["Merchant SDK / Postman"] -->|"X-API-Key + Idempotency-Key"| CORE

    CORE -->|"JPA + Flyway (ledger_core) + Outbox"| PG["PostgreSQL 16<br/>(:5432)"]
    CORE -->|"Idempotency + Token Bucket"| REDIS["Redis 7<br/>(:6379)"]
    CORE -->|"Resilience4j Circuit Breaker HTTP"| RISK["risk-engine-ai<br/>Python FastAPI + Scikit-Learn<br/>(:8001)"]

    CORE -->|"Outbox Relay AMQP"| RMQ["RabbitMQ 3 Management<br/>(:5672 / :15672)"]
    RMQ -->|"Events + Retry TTL (5s/30s/120s) + DLQ"| HOOK["webhook-dispatcher<br/>Java 21 Virtual Threads<br/>(:8082)"]
    HOOK -->|"JPA + Flyway (webhooks)"| PG
    HOOK -->|"HMAC-SHA256 POST"| SINK["Merchant Webhook Sink<br/>(/api/v1/sink/test)"]

    CORE -.->|"/actuator/prometheus"| PROM["Prometheus v2.55.1<br/>(:9090)"]
    RISK -.->|"/metrics"| PROM
    HOOK -.->|"/actuator/prometheus"| PROM
    PROM -->|"Datasource Provisionado"| GRAF["Grafana 11.3.0<br/>(:3000)"]
```

---

## 📦 Matriz de Módulos, Containers & Portas

| Serviço / Container | Caminho / Imagem | Stack Principal | Porta Host → Container | Health / Acesso | Responsabilidade |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **`ledger-core-api`** | `services/ledger-core-api` | Java 21, Spring Boot 3.3+, Security JWT/API Key, JPA/Flyway, Resilience4j, Micrometer | `8080` → `8080` | `http://localhost:8080/api/v1/health` | Contas (+ extrato CSV e freeze `PATCH /status`), Ledger Partidas Dobradas, Pagamentos, Split, Estornos, Payouts, Disputes (`V8`), Transferências (`V9`), **Admin Audit Logs (`V10` + CSV)**, **Outbox Replay (`/api/v1/admin/outbox/*`)**, Admin Merchants, Conciliação e SSE. |
| **`risk-engine-ai`** | `services/risk-engine-ai` | Python 3.12 (`3.13` local), FastAPI, Pydantic v2, Scikit-Learn, Ruff, Pytest | `8001` → `8001` | `http://localhost:8001/health` | Inferência antifraude ML (`IsolationForest` + `RandomForest`), regras determinísticas, Batch Scoring, Rule Catalog, Explain e **Simulate Thresholds (`/v1/risk/simulate-thresholds`)**. |
| **`webhook-dispatcher`** | `services/webhook-dispatcher` | Java 21 (Virtual Threads), Spring AMQP, HMAC-SHA256, Flyway, Micrometer | `8082` → `8082` | `http://localhost:8082/api/v1/health` | Consumo RabbitMQ, assinatura HMAC-SHA256, retries exponenciais, DLQ, lifecycle `ACTIVE`/`PAUSED`, rotação HMAC, Test Ping, Summary, **Endpoint Stats (`/stats`)** e **Deliveries CSV Export**. |
| **`web-console`** | `apps/web-console` | React 18, TypeScript strict, Vite, Tailwind CSS, Recharts, Vitest + RTL | `5173` → `80` | `http://localhost:5173` | Dashboard SSE, Pagamentos & Estornos (`/payments`), Disputas (`/disputes`), Merchants (`/merchants`), **Operação & Auditoria (`/ops-audit`)**, Auditoria do Ledger, Antifraude, DLQ, Conciliação e Simulador Checkout. |
| **`postgres`** | `postgres:16-alpine` | PostgreSQL 16 (database `ledgerpulse`, schemas `ledger_core` & `webhooks`) | `5432` → `5432` | `pg_isready` (`infra/postgres/init/`) | Persistência transacional append-only do Ledger, Outbox, Auditoria (`V10`) e entregas Webhook. |
| **`redis`** | `redis:7-alpine` | Redis 7 (AOF ativo) | `6379` → `6379` | `redis-cli ping` | Lock/cache de `Idempotency-Key` e Rate Limiting Token Bucket. |
| **`rabbitmq`** | `rabbitmq:3-management-alpine` | RabbitMQ 3 + Management UI (`ledger.events`, `ledger.retry.*`, `ledger.webhooks.dlq`) | `5672` / `15672` | `http://localhost:15672` | Backbone assíncrono de eventos com filas de retry TTL e DLQ. |
| **`prometheus`** | `prom/prometheus:v2.55.1` | Scrape de métricas (`10s`) + **7 alertas SLO** (`infra/prometheus/prometheus.yml`, `alerts.yml`) | `9090` → `9090` | `http://localhost:9090/targets` | Coleta de séries temporais e avaliação de alertas operacionais (`ledgerpulse.operational.alerts`). |
| **`grafana`** | `grafana/grafana:11.3.0` | Dashboards & datasource Prometheus provisionados automaticamente | `3000` → `3000` | `http://localhost:3000` | Visualização zero-click (**18 painéis**: throughput, latência p95, Circuit Breaker, DLQ, Disputas, Transferências, Outbox Requeues, Account Freeze e Threshold Simulations). |

---

## 🚀 Quickstart (1 Comando)

> **Pré-requisito:** Docker Desktop / Docker Engine com Docker Compose v2 ativo.  
> Caso a porta `5432` já esteja ocupada por um PostgreSQL local no Windows, copie `.env.example` para `.env` e defina `POSTGRES_PORT=5433` (a comunicação interna entre containers permanece na `5432`).

```bash
# 1. (Opcional) Copiar template de variáveis locais
cp .env.example .env

# 2. Subir todos os 9 containers com build e healthchecks
docker compose up -d --build

# 3. Acompanhar status até todos ficarem healthy
docker compose ps
```

Atalhos disponíveis no [Makefile](Makefile) (`make help`):

```bash
make validate        # Valida sintaxe e interpolação do docker-compose.yml
make up              # Sobe a stack em background
make clean-boot      # Executa down -v e sobe do zero com --build
make health          # Tabela compacta com status de saúde dos containers
make e2e             # Executa fluxo E2E completo (Pagamento -> Ledger -> DLQ -> Replay)
make chaos           # Executa suite Load & Chaos (50 threads idempotentes, failover, DLQ, métricas)
make audit           # Executa validações offline (Compose, self-tests E2E/Chaos e JSON Grafana)
make verify-core     # Executa mvn -B verify no ledger-core-api
make verify-webhooks # Executa mvn -B test no webhook-dispatcher
make verify-risk     # Executa ruff check . e pytest -v no risk-engine-ai
make verify-web      # Executa tsc --noEmit, npm test e npm run build no web-console
make verify-infra    # Executa todas as checagens offline de infra/scripts/JSONs
make verify-all      # Executa todas as verificações locais/CI em sequência
```

### 🌐 URLs Locais & Credenciais Dev

| Interface / Serviço | URL | Credenciais Padrão (`dev`/`local`) |
| :--- | :--- | :--- |
| **Web Console (UI)** | `http://localhost:5173` | Admin: `admin@ledgerpulse.dev` / `LedgerPulse@2026` · Analista: `analyst@ledgerpulse.dev` · Viewer: `viewer@ledgerpulse.dev` |
| **Grafana Dashboards** | `http://localhost:3000` | `admin` / `ledgerpulse_grafana` (configurável via `.env`) |
| **Prometheus Targets & UI** | `http://localhost:9090` | — |
| **RabbitMQ Management** | `http://localhost:15672` | `ledgerpulse` / `ledgerpulse_dev` |
| **Merchant API Key (Demo)** | Header `X-API-Key` | `lp_test_merchant_key_v1` (Merchant `7b92c3e0-1f42-4876-a1e2-901283471234`) |

---

## 🧪 Suítes de Teste, E2E & Chaos Engineering

Todas as suítes rodam automaticamente no pipeline [LedgerPulse CI](.github/workflows/ci.yml) e podem ser executadas localmente:

| Camada / Escopo | Comando de Execução | O que Valida |
| :--- | :--- | :--- |
| **`ledger-core-api` (Java 21)** | `cd services/ledger-core-api && mvn -B verify` | Invariantes de partidas dobradas, concorrência multi-thread `@Version` (`409`), idempotência Redis, Split, Outbox, Estornos, Conciliação, SSE, Rate Limit (`429`), Resilience4j MockWebServer e **Testcontainers** (`PostgreSQL 16` + `Redis 7`). |
| **`risk-engine-ai` (Python)** | `cd services/risk-engine-ai && ruff check . && pytest -v` | Lint Ruff, treino e serialização `.joblib` (`IsolationForest` + `RandomForestClassifier`), regras determinísticas, endpoints FastAPI e validação de contrato cruzado com DTOs Java. |
| **`webhook-dispatcher` (Java 21)** | `cd services/webhook-dispatcher && mvn -B test` | Topologia RabbitMQ Retry/DLQ, assinatura `HMAC-SHA256`, disparos em Virtual Threads, Webhook Sink (`OK_200`/`FAIL_500`/`TIMEOUT`) e Replay DLQ. |
| **`web-console` (React + TS)** | `cd apps/web-console && npx tsc --noEmit && npm test && npm run build` | Typecheck estrito, suíte **Vitest + React Testing Library** (formatação em centavos, Checkout Simulator, Fraud Modal, DLQ Console, Dashboard SSE, Conciliação) e bundle Vite. |
| **Fluxo E2E Completo** | `python3 infra/scripts/e2e_payment_dlq_flow.py` | Checkout com Split + replay `X-Idempotent-Replay: true` → Ledger balanceado → Sink `FAIL_500` → `DLQ` → Sink `OK_200` → Replay `DELIVERED` (`--self-test` offline incluso). |
| **Suite Load & Chaos** | `python3 infra/scripts/chaos_load_test.py` | (1) Burst de **50 requisições concorrentes** com mesma `Idempotency-Key` (= 1 única transação contábil), (2) derrubada de `risk-engine-ai` provando fallback `MANUAL_REVIEW` + Circuit Breaker, (3) falha/DLQ/replay de webhook e (4) scrape Prometheus nos 3 serviços — gera relatório em `infra/reports/chaos-load-report.md` (`--self-test` offline incluso). |

---

## 🏛️ Decisões Arquiteturais (ADRs) & Documentação Técnica

| Documento / ADR | Descrição | Link |
| :--- | :--- | :--- |
| **ADR-001** | Monorepo Poliglota (Java 21 + Python FastAPI + React/TS) e RabbitMQ | [ADR-001](docs/architecture/adr/ADR-001-monorepo-poliglota-e-rabbitmq.md) |
| **ADR-002** | Double-Entry Ledger Imutável, Precisão em Centavos (`BIGINT`) e Transactional Outbox | [ADR-002](docs/architecture/adr/ADR-002-double-entry-ledger-e-outbox.md) |
| **00 · Visão Arquitetural** | Componentes, sequência completa, máquina de estados `PaymentStatus` e pilares de resiliência | [00-visao-arquitetural.md](docs/architecture/00-visao-arquitetural.md) |
| **01 · Modelo de Dados Core** | Modelagem SQL & Migrations Flyway `V1`–`V10` (`ledger_core`, incluindo `payouts` `V7`, `disputes` `V8`, `internal_transfers` `V9` e `operator_audit_logs` `V10`) | [01-modelo-dados-v1.md](docs/architecture/01-modelo-dados-v1.md) |
| **02 · Modelo de Dados Webhooks** | Modelagem SQL & Migration `V1` (`webhooks`: endpoints, deliveries e attempts) | [02-modelo-dados-webhooks-v1.md](docs/architecture/02-modelo-dados-webhooks-v1.md) |
| **03 · Métricas, Alertas & Troubleshooting** | Catálogo oficial de métricas Prometheus `v1.4.0`, 7 regras `alerts.yml`, queries PromQL e runbooks operacionais | [03-troubleshooting-e-operacao.md](docs/architecture/03-troubleshooting-e-operacao.md) |

---

## 🔌 Contratos API, Mensageria & Coleção Postman

- **Visão Geral & Payloads v1:** [docs/contracts/api-v1-overview.md](docs/contracts/api-v1-overview.md)
- **OpenAPI 3.1 (`ledger-core-api`):** [docs/contracts/openapi-ledger-core-v1.yaml](docs/contracts/openapi-ledger-core-v1.yaml)
- **OpenAPI 3.1 (`risk-engine-ai`):** [docs/contracts/openapi-risk-engine-v1.yaml](docs/contracts/openapi-risk-engine-v1.yaml)
- **OpenAPI 3.1 (`webhook-dispatcher`):** [docs/contracts/openapi-webhook-dispatcher-v1.yaml](docs/contracts/openapi-webhook-dispatcher-v1.yaml)
- **Topologia & Envelope RabbitMQ:** [docs/contracts/events-rabbitmq.md](docs/contracts/events-rabbitmq.md)
- **Coleção Postman v2.1 (pronta para importação):** [docs/contracts/ledgerpulse.postman_collection.json](docs/contracts/ledgerpulse.postman_collection.json)

---

## 📸 Screenshots & Evidências Visuais (Console Web & Grafana)

> *Espaços reservados para captura após subida local dos 9 containers (`docker compose up -d --build`) em `docs/assets/` (sem alterar código de aplicação):*

| Visão | Endpoint / Tela | Placeholder de Evidência |
| :--- | :--- | :--- |
| **Dashboard Executivo Real-Time (SSE)** | `http://localhost:5173/` | `<!-- ![Dashboard Executivo Real-Time](docs/assets/web-dashboard-sse.png) -->` *(Capturar KPIs, gráficos Recharts e feed SSE ao vivo)* |
| **Pagamentos & Estornos (`v1.1`)** | `http://localhost:5173/payments` | `<!-- ![Pagamentos e Estornos](docs/assets/web-payments-refunds.png) -->` *(Capturar listagem de pagamentos e modal de estorno total/parcial)* |
| **Central de Disputas (`v1.2`)** | `http://localhost:5173/disputes` | `<!-- ![Central de Disputas](docs/assets/web-disputes-center.png) -->` *(Capturar abertura/resolução `WON`/`LOST` de chargebacks)* |
| **Merchants & API Keys (`v1.3`)** | `http://localhost:5173/merchants` | `<!-- ![Merchants e API Keys](docs/assets/web-merchants-admin.png) -->` *(Capturar gestão de merchants, status e rotação `X-API-Key`)* |
| **Operação & Auditoria Imutável (`v1.4`)** | `http://localhost:5173/ops-audit` | `<!-- ![Operação e Auditoria Imutável](docs/assets/web-ops-audit.png) -->` *(Capturar trilha de auditoria `V10`, export CSV e replay do Outbox)* |
| **Auditoria Double-Entry Ledger** | `http://localhost:5173/ledger` | `<!-- ![Auditoria Double-Entry Ledger](docs/assets/web-ledger-audit.png) -->` *(Capturar drawer exibindo lançamentos DEBIT/CREDIT balanceados)* |
| **Central Antifraude & Revisão Manual** | `http://localhost:5173/fraud-review` | `<!-- ![Central Antifraude](docs/assets/web-fraud-review.png) -->` *(Capturar medidor de risco ML e chips de reasonCodes)* |
| **Console Webhooks & Replay DLQ** | `http://localhost:5173/webhooks` | `<!-- ![Console Webhooks e DLQ](docs/assets/web-webhooks-dlq.png) -->` *(Capturar histórico HMAC-SHA256, modo Sink e replay DLQ)* |
| **Grafana — LedgerPulse Overview** | `http://localhost:3000/d/ledgerpulse-overview` | `<!-- ![Grafana Overview](docs/assets/grafana-ledgerpulse-overview.png) -->` *(Capturar painéis de throughput, latência p95, Circuit Breaker e DLQ)* |

---

## 🤝 Governança, Workflow Git & Release

- **Governança Multi-Chat:** [AGENTS.md](AGENTS.md)
- **Roadmap de 42 Dias:** [docs/ROADMAP-6-SEMANAS.md](docs/ROADMAP-6-SEMANAS.md)
- **Padrão Git (Issues, Branches, Micro-Commits, PRs):** [docs/workflow/git-commits-prs-padrao.md](docs/workflow/git-commits-prs-padrao.md)
- **Checklist Final `v1.0.0` & Posts LinkedIn:** [docs/workflow/release-v1.0.0-checklist-and-linkedin.md](docs/workflow/release-v1.0.0-checklist-and-linkedin.md)
