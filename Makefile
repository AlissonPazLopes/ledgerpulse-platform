.DEFAULT_GOAL := help

COMPOSE := docker compose
PYTHON ?= python3

.PHONY: help up down down-v ps logs restart validate health e2e chaos clean-boot audit verify-core verify-webhooks verify-risk verify-web verify-infra verify-all

help:
	@echo "LedgerPulse Platform - Comandos de Infraestrutura & QA"
	@echo "  make validate        - Valida sintaxe e interpolacao do docker-compose.yml"
	@echo "  make up              - Sobe toda a stack (9 containers) em background"
	@echo "  make clean-boot      - Reset completo de volumes (down -v) + rebuild e subida"
	@echo "  make down            - Para e remove os containers mantendo volumes"
	@echo "  make down-v          - Para containers e remove volumes locais (reset limpo)"
	@echo "  make ps              - Lista status dos containers"
	@echo "  make health          - Exibe estado de saude (healthcheck) dos containers"
	@echo "  make logs            - Acompanha logs em tempo real (--tail=100)"
	@echo "  make restart         - Reinicia os containers da stack"
	@echo "  make e2e             - Executa fluxo E2E (Pagamento -> Ledger -> DLQ -> Replay)"
	@echo "  make chaos           - Executa suite Load & Chaos (idempotencia, fallback, DLQ, metricas)"
	@echo "  make audit           - Executa validacoes offline (Compose, self-tests E2E/Chaos e JSON Grafana)"
	@echo "  make verify-core     - Executa mvn -B verify no ledger-core-api (Java 21)"
	@echo "  make verify-webhooks - Executa mvn -B test no webhook-dispatcher (Java 21)"
	@echo "  make verify-risk     - Executa ruff check . e pytest -v no risk-engine-ai (Python)"
	@echo "  make verify-web      - Executa tsc --noEmit, npm test e npm run build no web-console"
	@echo "  make verify-infra    - Executa todas as checagens offline de Compose, scripts e JSONs"
	@echo "  make verify-all      - Executa verify-infra, verify-core, verify-webhooks, verify-risk e verify-web"

validate:
	$(COMPOSE) config --quiet

up:
	$(COMPOSE) up -d

clean-boot:
	$(COMPOSE) down -v
	$(COMPOSE) up -d --build

down:
	$(COMPOSE) down

down-v:
	$(COMPOSE) down -v

ps:
	$(COMPOSE) ps

health:
	$(COMPOSE) ps --format "table {{.Name}}\t{{.State}}\t{{.Status}}"

logs:
	$(COMPOSE) logs -f --tail=100

restart:
	$(COMPOSE) restart

e2e:
	$(PYTHON) infra/scripts/e2e_payment_dlq_flow.py

chaos:
	$(PYTHON) infra/scripts/chaos_load_test.py

audit:
	$(COMPOSE) config --quiet
	$(PYTHON) infra/scripts/e2e_payment_dlq_flow.py --self-test
	$(PYTHON) infra/scripts/chaos_load_test.py --self-test
	$(PYTHON) -c "import json; json.load(open('infra/grafana/dashboards/ledgerpulse-overview.json', encoding='utf-8'))"

verify-core:
	cd services/ledger-core-api && mvn -B verify

verify-webhooks:
	cd services/webhook-dispatcher && mvn -B test

verify-risk:
	cd services/risk-engine-ai && if [ -x .venv/Scripts/python.exe ]; then .venv/Scripts/python.exe -m ruff check . && .venv/Scripts/python.exe -m pytest -v; elif [ -x .venv/bin/python ]; then .venv/bin/python -m ruff check . && .venv/bin/python -m pytest -v; else ruff check . && pytest -v; fi

verify-web:
	cd apps/web-console && npx tsc --noEmit && npm test && npm run build

verify-infra:
	$(COMPOSE) config --quiet
	$(PYTHON) infra/scripts/e2e_payment_dlq_flow.py --self-test
	$(PYTHON) infra/scripts/chaos_load_test.py --self-test
	$(PYTHON) -c "import json; json.load(open('infra/grafana/dashboards/ledgerpulse-overview.json', encoding='utf-8')); json.load(open('docs/contracts/ledgerpulse.postman_collection.json', encoding='utf-8'))"

verify-all: verify-infra verify-core verify-webhooks verify-risk verify-web
