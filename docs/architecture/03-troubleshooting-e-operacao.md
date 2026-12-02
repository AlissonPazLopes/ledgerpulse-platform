# 🛠️ 03 — Catálogo Oficial de Métricas Prometheus & Guia de Troubleshooting (`v1.5.0`)

> **Versão:** `v1.5.0` (Contrato de Observabilidade & Operação — Semana 6 + Payouts `v1.1` + Disputes/Risk Batch/Webhook Lifecycle `v1.2` + Transfers/Merchants/Explain/Ping `v1.3` + Audit/Account Freeze/Outbox Replay/Risk Simulate Thresholds/Webhook Stats `v1.4` + Payment Links/Admin Operators/Risk Drift Check/Webhook Subscriptions `v1.5`)  
> **Responsável:** Chat 01 (Arquiteto de Software & Contratos)  
> **Consumidores:** Chat 02 (instrumentação Micrometer/Prometheus nos 3 serviços) e Chat 04 (scrape `prometheus.yml`, `alerts.yml` e dashboards provisionados Grafana)

---

## 1. 📊 Catálogo Oficial de Métricas Prometheus (`v1.5.0`)

Todas as métricas customizadas abaixo são expostas em formato Prometheus/OpenMetrics sem uso de ponto flutuante monetário (valores em contadores de evento, segundos de latência ou códigos de estado).

### 1.1 `ledger-core-api` (`http://localhost:8080/actuator/prometheus`)

| Métrica | Tipo Micrometer / Prometheus | Labels / Tags | Semântica / Valores |
| :--- | :--- | :--- | :--- |
| `ledger_payments_total` | `Counter` | `status`, `method`, `decision` | Total de pagamentos processados por estado resultante (`SETTLED`, `MANUAL_REVIEW`, `DECLINED`), método (`CARD`, `PIX`, `BOLETO`) e decisão de risco (`APPROVE`, `REVIEW`, `BLOCK`). |
| `ledger_refunds_total` | `Counter` | `status` | Total de estornos compensatórios concluídos (`PARTIALLY_REFUNDED`, `REFUNDED`). |
| `ledger_payouts_total` | `Counter` | `method`, `status` | Total de payouts/saques processados por método (`PIX`, `BANK_TRANSFER`) e status (`SETTLED`) (`v1.1`). |
| `ledger_disputes_total` | `Counter` | `action`, `reason` | Total de eventos de ciclo de vida de disputas/chargebacks (`action`: `opened`, `won`, `lost`; `reason`: `FRAUDULENT`, `DUPLICATE`, `PRODUCT_NOT_RECEIVED`, `UNRECOGNIZED`, `CREDIT_NOT_PROCESSED`) (`v1.2`). |
| `ledger_transfers_total` | `Counter` | `sourceType`, `destinationType` | Total de transferências internas executadas (`INTERNAL_TRANSFER`) por tipo da conta origem e destino (`MERCHANT`, `RECIPIENT`) (`v1.3`). |
| `ledger_merchant_api_key_rotations_total` | `Counter` | — | Total de rotações administrativas de `X-API-Key` executadas em `POST /api/v1/admin/merchants/{merchantId}/rotate-api-key` (`v1.3`). |
| `ledger_account_status_changes_total` | `Counter` | `status` | Total de bloqueios/desbloqueios administrativos de contas executados em `PATCH /api/v1/accounts/{id}/status` por status resultante (`ACTIVE`, `BLOCKED`) (`v1.4`). |
| `ledger_outbox_requeues_total` | `Counter` | `mode` | Total de eventos do Transactional Outbox reenfileirados de `FAILED` para `PENDING` (`mode`: `single` via `/outbox/events/{eventId}/requeue` ou `batch` via `/outbox/requeue-failed`) (`v1.4`). |
| `ledger_payment_link_checkouts_total` | `Counter` | `method`, `status` | Total de checkouts executados via Hosted Payment Links (`POST /api/v1/payment-links/{code}/checkout`) por método (`CARD`, `PIX`, `BOLETO`) e status resultante do pagamento (`SETTLED`, `MANUAL_REVIEW`, `DECLINED`) (`v1.5`). |
| `risk_evaluation_latency_seconds` | `Timer` (Histograma) | — *(ou tags de outcome se configuradas)* | Latência da chamada Java → Python ao `risk-engine-ai` (publica `risk_evaluation_latency_seconds_bucket`, `risk_evaluation_latency_seconds_sum` e `risk_evaluation_latency_seconds_count`). |
| `circuit_breaker_state` | `Gauge` | `name="riskEngine"` | Estado do Circuit Breaker Resilience4j: **`0` = `CLOSED`**, **`1` = `OPEN`**, **`2` = `HALF_OPEN`**, **`3` = `OTHER`** (`DISABLED` / `FORCED_OPEN` / `METRICS_ONLY`). |
| `resilience4j_circuitbreaker_*` | Métricas nativas Resilience4j | `name="riskEngine"`, `state`, `kind` | Taxa de falhas, chamadas lentas, transições de estado e chamadas permitidas/recusadas nativas do `resilience4j-micrometer`. |

### 1.2 `risk-engine-ai` (`http://localhost:8001/metrics`)

| Métrica | Tipo Prometheus | Labels / Tags | Semântica / Buckets |
| :--- | :--- | :--- | :--- |
| `risk_model_loaded` | `Gauge` | — | `1` quando o artefato `.joblib` (`IsolationForest` + `RandomForestClassifier`) está carregado e pronto; `0` caso contrário. |
| `risk_evaluation_total` | `Counter` | `decision` | Total de avaliações executadas no endpoint `POST /v1/risk/evaluate` (e por item no lote) por desfecho (`APPROVE`, `REVIEW`, `BLOCK`). |
| `risk_batch_evaluation_total` | `Counter` | — | Total de requisições de avaliação em lote processadas em `POST /v1/risk/evaluate/batch` (`v1.2`). |
| `risk_explain_total` | `Counter` | — | Total de análises de explicabilidade executadas em `POST /v1/risk/explain` (`v1.3`). |
| `risk_threshold_simulations_total` | `Counter` | — | Total de simulações *what-if* de thresholds executadas em `POST /v1/risk/simulate-thresholds` (`v1.4`). |
| `risk_drift_checks_total` | `Counter` | `severity` | Total de verificações de drift de features executadas em `POST /v1/risk/drift-check` por severidade (`LOW`, `MEDIUM`, `HIGH`) (`v1.5`). |
| `risk_evaluation_latency_seconds` | `Histogram` | — | Tempo de inferência ML + regras determinísticas com buckets cumulativos oficiais: **`0.005`, `0.01`, `0.025`, `0.05`, `0.1`, `0.25`, `0.5`, `1.0`, `+Inf`** (além de `_sum` e `_count`). |

### 1.3 `webhook-dispatcher` (`http://localhost:8082/actuator/prometheus`)

| Métrica | Tipo Micrometer / Prometheus | Labels / Tags | Semântica |
| :--- | :--- | :--- | :--- |
| `webhook_dlq_total` | `Counter` | `eventType` | Total de entregas que esgotaram os retries e estacionaram em `ledger.webhooks.dlq` por `eventType`. |
| `webhook_deliveries_total` | `Counter` | `status`, `eventType` | Total de resultados de tentativa/entrega por estado (`DELIVERED`, `RETRYING`, `DLQ`) e `eventType`. |
| `webhook_dlq_replays_total` | `Counter` | `status` | Total de replays manuais executados via `POST /api/v1/webhooks/dlq/{deliveryId}/replay` (e em lote via `/dlq/replay-batch`) por resultado (`DELIVERED`, `DLQ`, etc.). |
| `webhook_secret_rotations_total` | `Counter` | — | Total de rotações administrativas de segredo HMAC executadas em `POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret` (`v1.2`). |
| `webhook_endpoint_status_changes_total` | `Counter` | `status` | Total de alterações de lifecycle de endpoints em `PATCH /api/v1/webhooks/endpoints/{endpointId}/status` por status resultante (`ACTIVE`, `PAUSED`) (`v1.2`). |
| `webhook_test_pings_total` | `Counter` | `outcome` | Total de pings sintéticos assinados via HMAC executados em `POST /api/v1/webhooks/endpoints/{endpointId}/test-ping` por resultado (`success`, `failure`) (`v1.3`). |
| `webhook_subscription_filtered_total` | `Counter` | `eventType` | Total de entregas suprimidas porque o filtro não-vazio `subscribedEvents` do endpoint não contém `eventType` (`v1.5`). |
| `webhook_delivery_latency_seconds` | `Timer` (Histograma) | — | Latência das chamadas HTTP de disparo HMAC em Virtual Threads (publica `webhook_delivery_latency_seconds_bucket`, `webhook_delivery_latency_seconds_sum` e `webhook_delivery_latency_seconds_count`). |

---

## 2. 🔍 Consultas PromQL Úteis (Prometheus `:9090` & Grafana `:3000`)

```promql
# 1. Vazão de pagamentos por status (req/min)
sum by (status) (rate(ledger_payments_total[5m])) * 60

# 2. Latência p95 da avaliação de risco no ledger-core-api (segundos)
histogram_quantile(0.95, sum by (le) (rate(risk_evaluation_latency_seconds_bucket{job="ledger-core-api"}[5m])))

# 3. Latência p95 da inferência ML dentro do risk-engine-ai (segundos)
histogram_quantile(0.95, sum by (le) (rate(risk_evaluation_latency_seconds_bucket{job="risk-engine-ai"}[5m])))

# 4. Estado atual do Circuit Breaker riskEngine (0=CLOSED, 1=OPEN, 2=HALF_OPEN)
max(circuit_breaker_state{name="riskEngine"})

# 5. Entregas de webhook enviadas para DLQ por tipo de evento (últimos 15m)
sum by (eventType) (increase(webhook_dlq_total[15m]))

# 6. Latência p95 das entregas HTTP de webhook (segundos)
histogram_quantile(0.95, sum by (le) (rate(webhook_delivery_latency_seconds_bucket[5m])))

# 7. Saúde do modelo ML carregado no risk-engine-ai
min(risk_model_loaded)

# 8. Vazão de payouts por método e status (req/min, v1.1)
sum by (method, status) (rate(ledger_payouts_total[5m])) * 60

# 9. Disputas/chargebacks por ação e motivo (última 1h, v1.2)
sum by (action, reason) (increase(ledger_disputes_total[1h]))

# 10. Avaliações em lote no risk-engine-ai (req/min, v1.2)
rate(risk_batch_evaluation_total[5m]) * 60

# 11. Rotações de segredo HMAC e mudanças de status de endpoints (últimas 24h, v1.2)
sum(increase(webhook_secret_rotations_total[24h]))
sum by (status) (increase(webhook_endpoint_status_changes_total[24h]))

# 12. Vazão de transferências internas por combinação de contas (req/min, v1.3)
sum by (sourceType, destinationType) (rate(ledger_transfers_total[5m])) * 60

# 13. Rotações de API Key de merchants e explicações de risco (última 1h, v1.3)
sum(increase(ledger_merchant_api_key_rotations_total[1h]))
sum(increase(risk_explain_total[1h]))

# 14. Taxa de sucesso nos test-pings de webhook (última 1h, v1.3)
sum by (outcome) (increase(webhook_test_pings_total[1h]))

# 15. Mudanças de status de contas (ACTIVE/BLOCKED) nas últimas 24h (v1.4)
sum by (status) (increase(ledger_account_status_changes_total[24h]))

# 16. Eventos de Outbox reenfileirados por modo nos últimos 15m (v1.4)
sum by (mode) (increase(ledger_outbox_requeues_total[15m]))

# 17. Simulações de thresholds antifraude executadas na última 1h (v1.4)
sum(increase(risk_threshold_simulations_total[1h]))

# 18. Checkouts via Hosted Payment Links por método e status (req/min, v1.5)
sum by (method, status) (rate(ledger_payment_link_checkouts_total[5m])) * 60

# 19. Verificações de feature drift por severidade na última 1h (v1.5)
sum by (severity) (increase(risk_drift_checks_total[1h]))

# 20. Entregas de webhook suprimidas por filtro subscribedEvents (última 1h, v1.5)
sum by (eventType) (increase(webhook_subscription_filtered_total[1h]))
```

---

## 3. 🔔 Regras de Alerta Prometheus (`infra/prometheus/alerts.yml`)

O contrato de observabilidade `v1.2.0`+ padroniza o grupo `ledgerpulse.operational.alerts` (a ser materializado pelo Chat 04 em `infra/prometheus/alerts.yml` e referenciado via `rule_files` em `infra/prometheus/prometheus.yml`):

```yaml
groups:
  - name: ledgerpulse.operational.alerts
    rules:
      - alert: LedgerPulseTargetDown
        expr: up == 0
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "Alvo {{ $labels.job }} indisponível"
          description: "O scrape Prometheus para {{ $labels.job }} ({{ $labels.instance }}) está falhando há mais de 1 minuto."

      - alert: RiskEngineCircuitBreakerOpen
        expr: max(circuit_breaker_state{name="riskEngine"}) == 1
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "Circuit Breaker riskEngine OPEN"
          description: "O ledger-core-api abriu o circuito para o risk-engine-ai e está roteando pagamentos elegíveis para MANUAL_REVIEW."

      - alert: RiskModelUnloaded
        expr: min(risk_model_loaded) < 1
        for: 30s
        labels:
          severity: critical
        annotations:
          summary: "Modelo ML não carregado no risk-engine-ai"
          description: "A métrica risk_model_loaded está igual a 0; verificar artefato risk_model_v1.joblib e logs de startup."

      - alert: HighRiskEvaluationLatency
        expr: histogram_quantile(0.95, sum by (le) (rate(risk_evaluation_latency_seconds_bucket{job="ledger-core-api"}[5m]))) > 0.5
        for: 3m
        labels:
          severity: warning
        annotations:
          summary: "Latência p95 de avaliação antifraude acima de 500ms"
          description: "O p95 de risk_evaluation_latency_seconds no ledger-core-api excedeu 0.5s nos últimos 5 minutos."

      - alert: WebhookDlqSpike
        expr: sum(increase(webhook_dlq_total[15m])) > 5
        for: 2m
        labels:
          severity: warning
        annotations:
          summary: "Aumento de entregas estacionadas na DLQ de Webhooks"
          description: "Mais de 5 entregas entraram em ledger.webhooks.dlq nos últimos 15 minutos; inspecionar console DLQ / POST /api/v1/webhooks/dlq/replay-batch."

      - alert: HighDisputeOpenVolume
        expr: sum(increase(ledger_disputes_total{action="opened"}[1h])) > 10
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "Volume elevado de disputas/chargebacks abertas"
          description: "Mais de 10 disputas foram abertas na última hora; revisar padrões antifraude e fila de chargebacks."

      - alert: OutboxRequeueSpike
        expr: sum(increase(ledger_outbox_requeues_total[15m])) > 5
        for: 2m
        labels:
          severity: warning
        annotations:
          summary: "Pico de reenfileiramento no Transactional Outbox"
          description: "Mais de 5 eventos do Outbox foram reenfileirados manualmente nos últimos 15 minutos; verificar conectividade RabbitMQ e logs do OutboxRelayWorker."

      - alert: RiskModelDriftHigh
        expr: sum(increase(risk_drift_checks_total{severity="HIGH"}[1h])) > 0
        for: 1m
        labels:
          severity: warning
        annotations:
          summary: "Drift severo detectado no risk-engine-ai"
          description: "Ao menos uma verificação em POST /v1/risk/drift-check reportou severidade HIGH na última hora; avaliar recalibração de thresholds ou retreino do modelo."
```

---

## 4. 🧯 Guia Prático de Troubleshooting & Operação

### 4.1 Porta `5432` ocupada no host Windows ao subir o Docker Compose
- **Sintoma:** `docker compose up -d` falha no container `ledgerpulse-postgres` com erro de bind na porta `0.0.0.0:5432`.
- **Causa:** Um serviço PostgreSQL local instalado no Windows já escuta na porta `5432`.
- **Solução:**
  1. Copie `.env.example` para `.env` na raiz do repositório e defina `POSTGRES_PORT=5433` (mantendo a comunicação interna entre containers na porta `5432` dentro da rede `ledgerpulse-net`); **ou**
  2. Pare o serviço PostgreSQL local do Windows antes de iniciar a stack.
  3. Ao conectar clientes externos no host (DBeaver/psql), use a porta configurada em `POSTGRES_PORT` (`5432` ou `5433`) no database `ledgerpulse` (schemas `ledger_core` e `webhooks`).

### 4.2 Docker Desktop parado vs `LedgerCoreTestcontainersIT`
- **Sintoma:** `mvn -B verify` no host Windows pula ou falha `LedgerCoreTestcontainersIT` com mensagem de daemon Docker indisponível (`//./pipe/dockerDesktopLinuxEngine`).
- **Explicação:** `mvn -B test` executa a suíte unitária/MockMvc em memória usando **H2 `2.2.224` `MODE=PostgreSQL`** com exatamente as mesmas migrations Flyway (`V1`–`V11` / `webhooks V1`–`V2`). Já `LedgerCoreTestcontainersIT` (sufixo `*IT` no Failsafe) exige Docker ativo para subir PostgreSQL 16 + Redis 7 reais.
- **Solução:** Inicie o **Docker Desktop** no Windows antes de rodar `mvn -B verify` localmente, ou valide a execução completa no GitHub Actions (`ubuntu-latest`).

### 4.3 Pagamentos caindo em `MANUAL_REVIEW` com `RISK_ENGINE_UNAVAILABLE`
- **Sintoma:** `POST /api/v1/payments` retorna `201 Created` com `status = "MANUAL_REVIEW"`, `reasonCodes = ["RISK_ENGINE_UNAVAILABLE"]` e `circuit_breaker_state{name="riskEngine"} == 1` (`OPEN`).
- **Causa:** O serviço `risk-engine-ai` (`:8001`) está parado, reiniciando ou excedendo o timeout Resilience4j de `1.5s`. Por design de segurança financeira, o pagamento **nunca é perdido nem aprovado às cegas**.
- **Solução:**
  1. Verifique `GET http://localhost:8001/health` (`modelLoaded: true`), `GET http://localhost:8001/v1/risk/rules` ou `docker compose logs -f risk-engine-ai`.
  2. Após restabelecer o `risk-engine-ai`, aguarde a janela `waitDurationInOpenState` para o Circuit Breaker transicionar `OPEN (1)` → `HALF_OPEN (2)` → `CLOSED (0)`.
  3. Os pagamentos retidos durante a janela de falha permanecem auditáveis em `GET /api/v1/risk/reviews` e podem ser aprovados/reprovados por `ANALYST`/`ADMIN` na **Central Antifraude** ou via `POST /api/v1/risk/reviews/{paymentId}/decision`.

### 4.4 Webhooks acumulando na DLQ (`ledger.webhooks.dlq`) e Replay Individual / em Lote
- **Sintoma:** Entregas ficam com `status = "DLQ"` após 4 tentativas (inicial + `5s` → `30s` → `120s`) e `webhook_dlq_total` incrementa.
- **Diagnóstico:**
  1. Inspecione o histórico de `attempts` em `GET /api/v1/webhooks/deliveries` ou no **Console de Webhooks & DLQ** do `web-console` (`lastHttpStatus`, `lastError`).
  2. Verifique a fila `ledger.webhooks.dlq` no RabbitMQ Management UI (`http://localhost:15672`).
  3. Se estiver testando com o **Merchant Webhook Sink** local em `FAIL_500` ou `TIMEOUT`, consulte `GET /api/v1/sink/mode`.
- **Recuperação:**
  1. Restaure o destino ou altere o Sink para `OK_200` via `PUT /api/v1/sink/mode` (`{ "mode": "OK_200" }`).
  2. Execute o replay individual via `POST /api/v1/webhooks/dlq/{deliveryId}/replay` ou em lote via `POST /api/v1/webhooks/dlq/replay-batch` (requer role `ADMIN` ou `ANALYST`).
  3. Confirme transição para `DELIVERED` e incremento em `webhook_dlq_replays_total{status="DELIVERED"}`.

### 4.5 Stream Real-Time SSE (`GET /api/v1/stream/events`) com JWT
- **Sintoma:** Tentativa de conectar usando `new EventSource(...)` falha com `401 Unauthorized`.
- **Causa:** A API `EventSource` nativa dos navegadores não permite enviar o header `Authorization: Bearer <jwt>`.
- **Solução:** O `web-console` (e qualquer cliente) deve consumir `GET /api/v1/stream/events` via `fetch()` + `ReadableStream` com `Authorization: Bearer <jwt>` e `Accept: text/event-stream`. Em proxies reversos futuros, desabilitar buffering (`X-Accel-Buffering: no`) para não reter eventos `connected`, `heartbeat` e eventos de domínio.

### 4.6 Clean Boot Completo (`down -v` + Rebuild) e Verificação de Saúde
Quando precisar resetar completamente volumes de banco, Redis, RabbitMQ e métricas e subir os **9 containers** do zero:

```bash
docker compose down -v
docker compose up -d --build
docker compose ps
```

**Checklist rápido de verificação pós-boot:**
1. Todos os serviços executáveis e de infra com status `healthy` / `running` em `docker compose ps`.
2. `GET http://localhost:8080/api/v1/health` → `200 UP`.
3. `GET http://localhost:8001/health` → `200 { "status": "ok", "modelLoaded": true }`.
4. `GET http://localhost:8082/api/v1/health` → `200 { "status": "UP", "virtualThreadsEnabled": true }`.
5. `http://localhost:9090/targets` → targets `ledger-core-api`, `risk-engine-ai` e `webhook-dispatcher` como **`UP`**.
6. `http://localhost:3000` → Grafana abre com datasource Prometheus conectado e dashboards provisionados sem clique manual.
7. `http://localhost:5173` → `web-console` acessível (`admin@ledgerpulse.dev` / `LedgerPulse@2026`).

### 4.7 Disputas, Rotação de Segredo HMAC e Avaliação em Lote (`v1.2`)
- **Disputas (`POST /api/v1/disputes/{disputeId}/resolve`):** caso `outcome = "LOST"` com `applyDisputeFee = true` falhe com `400 validation-error`, verifique o saldo disponível da conta `MERCHANT` (deve ser `>= 1500` centavos para debitar `DISPUTE_FEE`).
- **Rotação de Segredo HMAC (`POST /api/v1/webhooks/endpoints/{endpointId}/rotate-secret`):** o novo `signingSecret` (`whsec_<64 hex>`) só é exibido **uma única vez** na resposta da rotação (*one-time reveal*). Caso o operador perca o segredo, realize nova rotação com JWT `ADMIN` em vez de tentar recuperá-lo via `GET /api/v1/webhooks/endpoints` (que sempre mascara em `secretPreview`).
- **Endpoint `PAUSED`:** caso webhooks de um merchant parem de ser entregues sem gerar DLQ, consulte `GET /api/v1/webhooks/endpoints` e valide `status == "ACTIVE"` (ajustável via `PATCH /api/v1/webhooks/endpoints/{endpointId}/status`).

### 4.8 Transferências Internas, Admin Merchants, Explain Antifraude e Test Ping (`v1.3`)
- **Transferência Interna rejeitada com `400 validation-error` (`POST /api/v1/transfers`):** verifique se `sourceAccountId != destinationAccountId`, se ambas possuem `status == "ACTIVE"` e `accountType IN ('MERCHANT', 'RECIPIENT')` (contas sistêmicas `ESCROW` e `PLATFORM_FEE` são protegidas contra movimentação via transferências) e se `sourceAccount.availableBalanceCents >= amountCents`.
- **Rotação ou Criação de `X-API-Key` (`POST /api/v1/admin/merchants` e `/rotate-api-key`):** o segredo `lp_live_<48 hex>` só é exibido uma única vez (*one-time reveal*) no momento da criação ou rotação. `GET /api/v1/admin/merchants` exibe exclusivamente `apiKeyFingerprint` (8 primeiros hex do SHA-256 seguidos de `"..."`). Se o merchant perder a chave, execute nova rotação (`POST /api/v1/admin/merchants/{merchantId}/rotate-api-key` com JWT `ADMIN`), incrementando `ledger_merchant_api_key_rotations_total`.
- **Test Ping sem persistir histórico (`POST /api/v1/webhooks/endpoints/{endpointId}/test-ping`):** o disparo HMAC `webhook.ping` ocorre em Virtual Thread e **não** grava linhas em `webhook_deliveries` nem envia mensagens para `ledger.webhooks.dlq` mesmo quando `delivered == false`; acompanhe o resultado via resposta JSON e métrica `webhook_test_pings_total{outcome="success"|"failure"}`.
- **Auditoria do score antifraude (`POST /v1/risk/explain`):** para investigar por que um pagamento recebeu `REVIEW`/`BLOCK`, envie os atributos originais para `/v1/risk/explain` e compare `random_forest_points`, `isolation_forest_points` e `deterministic_rules_boost` contra `review_threshold` (`45`) e `block_threshold` (`75`).

### 4.9 Auditoria Imutável, Bloqueio de Contas, Replay do Outbox e Simulação de Thresholds (`v1.4`)
- **Conta bloqueada (`status == "BLOCKED"` via `PATCH /api/v1/accounts/{id}/status`):** retorna `400 validation-error` se houver tentativa de alterar contas sistêmicas (`ESCROW` ou `PLATFORM_FEE`). Toda alteração válida grava trilha em `ledger_core.operator_audit_logs` (`action = "ACCOUNT_STATUS_CHANGED"`), emite SSE `account.status_changed` e incrementa `ledger_account_status_changes_total{status}`.
- **Eventos em `FAILED` no Transactional Outbox:** após confirmar que o RabbitMQ voltou ao ar, liste eventos com `GET /api/v1/admin/outbox/events?status=FAILED` e execute `POST /api/v1/admin/outbox/events/{eventId}/requeue` ou `POST /api/v1/admin/outbox/requeue-failed` (JWT `ADMIN`). Caso o alerta **`OutboxRequeueSpike`** dispare, verifique possíveis desconexões intermitentes entre `ledger-core-api` e `rabbitmq:5672` ou payloads rejeitados pela exchange `ledger.events`.
- **Simulação *what-if* de thresholds (`POST /v1/risk/simulate-thresholds`):** retorna `422 Unprocessable Entity` caso `block_threshold <= review_threshold` ou qualquer parâmetro receba `float`/`bool` em vez de inteiro estrito.
- **Trilha de Auditoria (`GET /api/v1/admin/audit-logs` & `/export.csv`):** acessível para `ADMIN` e `ANALYST` (`VIEWER` e `X-API-Key` recebem `403 Forbidden`); exportações CSV utilizam `text/csv; charset=UTF-8` e refletem exatamente os mesmos filtros opcionais (`action`, `resourceType`, `actorEmail`).

### 4.10 Hosted Payment Links, Operadores RBAC, Drift Check e Subscrições de Webhook (`v1.5`)
- **Checkout em Payment Link rejeitado com `400 validation-error` (`POST /api/v1/payment-links/{code}/checkout`):** verifique se `status == "ACTIVE"`, se `expiresAt` não expirou, se `paymentMethod` pertence a `allowedMethods` e se `maxUses == null || currentUses < maxUses`. No replay idempotente (`X-Idempotent-Replay: true`), `currentUses` não é incrementado novamente.
- **Auto-proteção na Gestão de Operadores (`/api/v1/admin/users/*`):** um `ADMIN` autenticado não pode rebaixar a própria role (`PATCH /role`) nem inativar a própria conta (`PATCH /status`), recebendo `400 validation-error`. `passwordHash` nunca é retornado em `OperatorUserResponse`.
- **Feature Drift Severo (`RiskModelDriftHigh`):** quando `POST /v1/risk/drift-check` reportar `overall_severity == "HIGH"`, compare `feature_metrics` (`observed_mean` vs `baseline_mean` e `shift_score`) para identificar desvio de ticket médio (`amount_cents`), pico de velocidade (`velocity_1h`) ou origem estrangeira (`foreign_ip_rate`) e simule ajustes em `POST /v1/risk/simulate-thresholds`.
- **Webhooks aparentemente não entregues após configurar `subscribedEvents`:** confirme em `GET /api/v1/webhooks/endpoints` se `subscribedEvents` contém o `eventType` esperado (ou restaure wildcard `[]` via `PUT /api/v1/webhooks/endpoints/{endpointId}/subscriptions`) e confira a métrica `webhook_subscription_filtered_total{eventType}`.
