# Emulator Console: AWS Emulator, the Rust API and the console UI.
#   make be         local: the emulator (if needed) and the Rust API on this machine
#   make fe         local: the console at http://localhost:3000, using make be
#   make web        start the emulator (if needed) and the console at http://localhost:3000
#   make web-rust   same, with the Rust API (backend/) serving /api/v1 instead of Next.js
#   make help       list every target

EMULATOR_PORT ?= 9297
WEB_PORT      ?= 3000
BACKEND_PORT  ?= 8080
# The emulator container holds BACKEND_PORT, so `make be` uses another port.
BE_PORT       ?= 8081
CONTAINER     := aws-emulator-$(EMULATOR_PORT)
API_CONTAINER := emulator-console-api
RUST_IMAGE    := emulator-console-rust-dev
# Cargo in Docker, for machines without Rust. Named volumes keep the registry and build cache.
CARGO         := docker run --rm -v $(CURDIR)/backend:/work -v emulator-console-cargo:/usr/local/cargo/registry -v emulator-console-target:/work/target $(RUST_IMAGE) cargo
# Rust on the host (rustup), for `make be`. The fallback covers terminals opened before the install.
CARGO_LOCAL   := $(shell command -v cargo 2>/dev/null || echo $(HOME)/.cargo/bin/cargo)
# For tests and checks: the host's Rust when it's installed, otherwise Docker.
CARGO_ANY     := $(if $(wildcard $(CARGO_LOCAL)),cd backend && "$(CARGO_LOCAL)",$(CARGO))
IMAGE        := aws-emulator
EMULATOR_DIR  := $(HOME)/.aws/emulator/$(EMULATOR_PORT)
# Apple silicon reports arm64; the emulator package calls it aarch64.
ARCH          := $(shell uname -m | sed -e 's/arm64/aarch64/')

# $(1) port, $(2) the variable that changes it. The console and the API must agree on WEB_PORT (CORS).
define require_free_port
if lsof -nP -iTCP:$(1) -sTCP:LISTEN >/dev/null 2>&1; then \
	echo "Port $(1) is in use. Stop that program, or run both with another port: make be $(2)=<port> and make fe $(2)=<port>"; exit 1; \
fi
endef

.DEFAULT_GOAL := help
.PHONY: help web web-rust emulator emulator-build emulator-stop emulator-restart emulator-logs emulator-status install check build \
	be fe docker-memory backend backend-image backend-build backend-stop backend-logs backend-test backend-check prices parity tf-aws-check tf-init tf-plan tf-apply tf-destroy \
	console-image console console-stop local-deploy local-deploy-test local-deploy-down

help: ## List the targets
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-18s %s\n", $$1, $$2}'

web: emulator install ## Start the emulator (if needed) and the console UI; Ctrl+C stops the UI only
	@echo "Console: http://localhost:$(WEB_PORT)  (the emulator keeps running; stop it with: make emulator-stop)"
	cd web && EMULATOR_PORT=$(EMULATOR_PORT) pnpm dev --port $(WEB_PORT)

web-rust: backend install ## Like web, but the console calls the Rust API on port 8080
	@echo "Console: http://localhost:$(WEB_PORT)  ->  Rust API http://127.0.0.1:$(BACKEND_PORT)/api/v1"
	cd web && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:$(BACKEND_PORT)/api/v1 pnpm dev --port $(WEB_PORT)

emulator: ## Start the emulator in the background if it isn't running, then wait until it's healthy
	@if docker ps --format '{{.Names}}' | grep -qx '$(CONTAINER)'; then \
		echo "Emulator already running ($(CONTAINER))"; \
	else \
		docker image inspect $(IMAGE) >/dev/null 2>&1 || $(MAKE) emulator-build; \
		echo "Starting $(CONTAINER) on 127.0.0.1:$(EMULATOR_PORT)"; \
		DETACH=1 ./infra/aws-emulator/run.sh $(EMULATOR_PORT) >/dev/null; \
	fi
	@printf "Waiting for the emulator"; \
	for i in $$(seq 60); do \
		if [ -f "$(EMULATOR_DIR)/ca.pem" ] && curl -sf --cacert "$(EMULATOR_DIR)/ca.pem" https://127.0.0.1:$(EMULATOR_PORT)/__admin/health >/dev/null; then \
			echo " ready."; exit 0; \
		fi; \
		printf "."; sleep 1; \
	done; \
	echo " not healthy after 60 s. Check: make emulator-logs"; exit 1

emulator-build: ## Build the emulator image (AWS publishes none)
	docker build -t $(IMAGE) --build-arg ARCH=$(ARCH) infra/aws-emulator

emulator-stop: backend-stop ## Stop the emulator (all buckets, tables and data are lost)
	@docker stop $(CONTAINER) >/dev/null 2>&1 && echo "Stopped $(CONTAINER)" || echo "$(CONTAINER) is not running"

emulator-restart: emulator-stop emulator ## Restart the emulator with empty data

emulator-logs: ## Follow the emulator logs
	docker logs -f $(CONTAINER)

emulator-status: ## Show the emulator container and its health
	@docker ps --filter name=$(CONTAINER) --format '{{.Names}}  {{.Status}}  {{.Ports}}'
	@curl -sf --cacert "$(EMULATOR_DIR)/ca.pem" https://127.0.0.1:$(EMULATOR_PORT)/__admin/health >/dev/null && echo "healthy" || echo "not healthy"

install: web/node_modules/.modules.yaml ## Install web dependencies (only when package.json or the lockfile changed)

web/node_modules/.modules.yaml: web/package.json web/pnpm-lock.yaml
	cd web && pnpm install --frozen-lockfile
	@touch $@

check: install ## Typecheck and lint the console
	cd web && pnpm exec tsc --noEmit -p . && pnpm exec eslint src

build: install ## Production build of the console
	cd web && pnpm build

# --- Rust API (pdm/epic4_rust_backend) -------------------------------------------------------

backend-image:
	@docker image inspect $(RUST_IMAGE) >/dev/null 2>&1 || docker build -t $(RUST_IMAGE) -f backend/Dockerfile.dev backend

# Compiling aws-sdk-ec2 runs out of memory in an 8 GB Docker VM, and could take the emulator down with it.
docker-memory:
	@gb=$$(( $$(docker info --format '{{.MemTotal}}') / 1000000000 )); \
	if [ $$gb -lt 12 ] && [ -z "$(FORCE)" ]; then \
		echo "Docker has $$gb GB of memory, too little to compile the Rust API. Run it on this machine instead: make be"; \
		echo "(or give Docker 12 GB or more; FORCE=1 skips this check)"; exit 1; \
	fi

backend-build: docker-memory backend-image ## Build the Rust API in Docker (needs 12 GB of Docker memory)
	$(CARGO) build -p api

backend: emulator backend-build backend-stop ## Start the Rust API on 127.0.0.1:8080 with the latest build
	@if ! docker port $(CONTAINER) $(BACKEND_PORT) >/dev/null 2>&1; then \
		echo "The emulator was started without port $(BACKEND_PORT). Run: make emulator-restart (its data is lost)"; exit 1; \
	fi
	@docker run -d --rm --name $(API_CONTAINER) --network container:$(CONTAINER) \
		-e HOME=$(HOME) -v $(HOME)/.aws/emulator:$(HOME)/.aws/emulator:ro \
		-v emulator-console-target:/work/target \
		-e BACKEND_BIND=0.0.0.0 -e BACKEND_PORT=$(BACKEND_PORT) -e EMULATOR_PORT=$(EMULATOR_PORT) \
		-e CORS_ORIGIN=http://localhost:$(WEB_PORT) \
		-v $(CURDIR)/prices:/prices:ro -e PRICES_DIR=/prices \
		$(RUST_IMAGE) /work/target/debug/emulator-console-api >/dev/null
	@printf "Waiting for the Rust API"; \
	for i in $$(seq 30); do \
		if curl -sf http://127.0.0.1:$(BACKEND_PORT)/api/v1/health >/dev/null; then echo " ready on http://127.0.0.1:$(BACKEND_PORT)"; exit 0; fi; \
		printf "."; sleep 1; \
	done; echo " not ready. Check: make backend-logs"; exit 1

be: emulator ## Local: run the Rust API on this machine (needs Rust); Ctrl+C stops it
	@test -x "$(CARGO_LOCAL)" || { echo "Rust isn't installed: see https://rustup.rs. Or use: make backend (Docker)"; exit 1; }
	@$(call require_free_port,$(BE_PORT),BE_PORT)
	@echo "API: http://127.0.0.1:$(BE_PORT)/api/v1  (now run in another terminal: make fe)"
	cd backend && BACKEND_PORT=$(BE_PORT) EMULATOR_PORT=$(EMULATOR_PORT) \
		CORS_ORIGIN=http://localhost:$(WEB_PORT) "$(CARGO_LOCAL)" run -p api

fe: install ## Local: run the console UI on this machine, using the API from make be
	@$(call require_free_port,$(WEB_PORT),WEB_PORT)
	@curl -sf -m 3 http://127.0.0.1:$(BE_PORT)/api/v1/health >/dev/null || echo "Note: the API isn't answering yet. Start it in another terminal: make be"
	@echo "Console: http://localhost:$(WEB_PORT)  ->  Rust API http://127.0.0.1:$(BE_PORT)/api/v1"
	cd web && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:$(BE_PORT)/api/v1 EMULATOR_PORT=$(EMULATOR_PORT) pnpm dev --port $(WEB_PORT)

backend-stop: ## Stop the Rust API
	@if docker ps -q --filter name=^$(API_CONTAINER)$$ | grep -q .; then docker stop $(API_CONTAINER) >/dev/null && echo "Stopped $(API_CONTAINER)"; fi

backend-logs: ## Follow the Rust API logs
	docker logs -f $(API_CONTAINER)

# Two jobs: linking many AWS SDK test binaries at once needs a lot of memory.
backend-test: ## Run the Rust unit tests
	$(CARGO_ANY) test --workspace -j 2

backend-check: ## cargo fmt --check and clippy -D warnings
	$(CARGO_ANY) fmt --all --check
	$(CARGO_ANY) clippy --workspace --all-targets -- -D warnings

prices: ## Save AWS's public on-demand prices in prices/ (no AWS credentials; downloads several GB, keeps a few MB). REGIONS="us-east-1 ..." for some
	python3 -I scripts/prices.py $(if $(REGIONS),--regions $(REGIONS))

parity: ## Compare the Next.js and Rust APIs step by step (needs both running, e.g. make web-rust)
	python3 scripts/api-parity.py

# --- Terraform: infra/terraform-example, TF_DIR=terraform-my-app, or TF_DIR=design-<name> --------
# (design-<name>: a design's Terraform, downloaded from the console's architecture designer).
# TARGET=emulator (default): Terraform runs in Docker on the emulator container's network, so
# 127.0.0.1:9297 is the emulator, and applies without asking.
# TARGET=aws (terraform-example and design-*): your AWS account, with your own credentials (~/.aws read-only,
# AWS_PROFILE, AWS_REGION or the AWS_* keys), never the emulator's. Its state is the workspace `aws`,
# apart from the emulator's, and Terraform asks before it changes anything: it costs money.
TF_DIR ?= terraform-example
TARGET ?= emulator
TF_IMAGE  := hashicorp/terraform:latest
TF_COMMON := -e HOME=$(HOME) -e TF_PLUGIN_CACHE_DIR=/plugins -v tf-plugin-cache:/plugins \
	-v $(CURDIR)/infra/$(TF_DIR):/work -w /work
ifeq ($(TARGET),aws)
TF := docker run --rm $(shell [ -t 0 ] && echo -it || echo -i) $(TF_COMMON) -e TF_WORKSPACE=aws -e TF_VAR_target=aws \
	-e AWS_PROFILE -e AWS_REGION -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN \
	-v $(HOME)/.aws:$(HOME)/.aws:ro $(TF_IMAGE)
TF_NEEDS := tf-aws-check
TF_YES   :=
else
TF := docker run --rm $(TF_COMMON) -e TF_WORKSPACE=default --network container:$(CONTAINER) \
	-e TF_VAR_emulator_port=$(EMULATOR_PORT) -e AWS_CA_BUNDLE=$(EMULATOR_DIR)/ca.pem \
	-v $(HOME)/.aws/emulator:$(HOME)/.aws/emulator:ro $(TF_IMAGE)
TF_NEEDS := emulator
TF_YES   := -auto-approve -input=false
endif

tf-aws-check:
	@case "$(TF_DIR)" in terraform-example|design-*) ;; *) echo "TARGET=aws is for infra/terraform-example and infra/design-* only"; exit 1;; esac
	@echo "TARGET=aws: your AWS account ($${AWS_PROFILE:-default profile}). What it makes is billed: RDS, ElastiCache, load balancers and EC2 by the hour."

tf-init: $(TF_NEEDS)
	$(TF) init -input=false

tf-plan: tf-init ## Terraform plan of the example stack (TARGET=aws: your AWS account; TF_DIR=terraform-my-app: my-app)
	$(TF) plan -input=false

tf-apply: tf-init ## Apply the example stack to the emulator (TARGET=aws: to your AWS account, asks first)
	$(TF) apply $(TF_YES)

tf-destroy: tf-init ## Destroy the example stack (TARGET=aws: your AWS account, asks first; refused for my-app)
	$(TF) destroy $(TF_YES)

# --- The console in a container (Next.js: the pages and /api/v1) --------------------------------
# It joins the emulator's network, like the Rust API container, and answers on BACKEND_PORT, which
# the emulator container publishes. Its files are mounted at the same path, so what it shows for
# your shell is right.
CONSOLE_IMAGE := emulator-console-web
CONSOLE       := emulator-console-web

console-image: ## Build the console's image (Next.js; about 2 GB of Docker memory while it builds)
	docker build -t $(CONSOLE_IMAGE) web

console: emulator ## Run the console in a container on http://127.0.0.1:$(BACKEND_PORT)
	@if ! docker port $(CONTAINER) $(BACKEND_PORT) >/dev/null 2>&1; then \
		echo "The emulator was started without port $(BACKEND_PORT). Run: make emulator-restart (its data is lost)"; exit 1; fi
	@if docker ps -q --filter name=^$(API_CONTAINER)$$ | grep -q .; then \
		echo "The Rust API container holds port $(BACKEND_PORT): stop it with make backend-stop"; exit 1; fi
	@docker image inspect $(CONSOLE_IMAGE) >/dev/null 2>&1 || $(MAKE) console-image
	@docker stop $(CONSOLE) >/dev/null 2>&1 || true
	@docker run -d --rm --name $(CONSOLE) --network container:$(CONTAINER) --memory=1g \
		-e PORT=$(BACKEND_PORT) -e EMULATOR_PORT=$(EMULATOR_PORT) -e EMULATOR_FILES_DIR=$(EMULATOR_DIR) \
		-v $(EMULATOR_DIR):$(EMULATOR_DIR):ro -v $(CURDIR)/prices:/prices:ro -e PRICES_DIR=/prices $(CONSOLE_IMAGE) >/dev/null
	@for i in $$(seq 60); do \
		if curl -sf http://127.0.0.1:$(BACKEND_PORT)/api/v1/health >/dev/null; then echo "Console: http://127.0.0.1:$(BACKEND_PORT)"; exit 0; fi; \
		sleep 1; done; echo "The console didn't start: docker logs $(CONSOLE)"; exit 1

console-stop: ## Stop the console container
	@docker stop $(CONSOLE) >/dev/null 2>&1 && echo "Stopped $(CONSOLE)" || true

# --- Local deployment of tf-demo's backend ------------------------------------------------------
# Settings and the database password come from the emulator (SSM, the RDS managed secret), as on
# AWS; the data lives in real PostgreSQL and Redis, because the emulator's RDS and ElastiCache can't
# hold it. Run make tf-apply first. See docs/local-deployment.md.
APP          ?= fastapi
LOCAL_NET    := tf-demo-local
LOCAL_COMPOSE = EMULATOR_CONTAINER=$(CONTAINER) EMULATOR_DIR=$(EMULATOR_DIR) EMULATOR_PORT=$(EMULATOR_PORT) \
	APP_IMAGE=tf-demo-$(APP) docker compose -f infra/local-deploy/compose.yaml
AWS_CLI      := docker run --rm --network container:$(CONTAINER) -v $(EMULATOR_DIR):/e:ro -e AWS_CA_BUNDLE=/e/ca.pem \
	-e AWS_SHARED_CREDENTIALS_FILE=/e/emulator_credentials -e AWS_DEFAULT_REGION=us-east-1 \
	-e AWS_ENDPOINT_URL=https://127.0.0.1:$(EMULATOR_PORT) amazon/aws-cli
JSON_FIELD   := python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])'

local-deploy: emulator ## Deploy tf-demo's backend (APP=fastapi|nestjs|go) on http://127.0.0.1:18000
	@test -f examples/local-deploy/$(APP)/Dockerfile || { echo "APP must be fastapi, nestjs or go"; exit 1; }
	@arn=$$($(AWS_CLI) ssm get-parameter --name /tf-demo/db/secret-arn --query Parameter.Value --output text 2>/dev/null) \
		|| { echo "/tf-demo/db/secret-arn isn't in the emulator: run make tf-apply first"; exit 1; }; \
	secret=$$($(AWS_CLI) secretsmanager get-secret-value --secret-id "$$arn" --query SecretString --output text) || exit 1; \
	export DB_USER="$$(printf '%s' "$$secret" | $(JSON_FIELD) username)" DB_PASSWORD="$$(printf '%s' "$$secret" | $(JSON_FIELD) password)" \
		DB_NAME="$$($(AWS_CLI) ssm get-parameter --name /tf-demo/db/name --query Parameter.Value --output text)"; \
	docker network create $(LOCAL_NET) >/dev/null 2>&1; \
	docker network connect --alias emulator $(LOCAL_NET) $(CONTAINER) >/dev/null 2>&1; \
	echo "Building tf-demo-$(APP)..."; docker build -q -t tf-demo-$(APP) examples/local-deploy/$(APP) >/dev/null || exit 1; \
	$(LOCAL_COMPOSE) up -d --wait db cache || exit 1; \
	echo "The database takes the password of the RDS managed secret."; \
	printf "ALTER USER \"%s\" PASSWORD :'pw';\n" "$$DB_USER" | docker exec -i tf-demo-db psql -q -U "$$DB_USER" -d "$$DB_NAME" -v pw="$$DB_PASSWORD" >/dev/null || exit 1; \
	$(LOCAL_COMPOSE) up -d --force-recreate migrate app forwarder || { docker logs tf-demo-migrate 2>&1 | tail -20; exit 1; }; \
	for i in $$(seq 60); do \
		if curl -sf http://127.0.0.1:18000/health >/dev/null; then echo "Backend ($(APP)): http://127.0.0.1:18000"; exit 0; fi; \
		sleep 1; done; docker logs tf-demo-app 2>&1 | tail -20; exit 1

local-deploy-test: ## Check the local deployment through the backend: settings, secret, database, cache
	@python3 scripts/local-deploy-smoke.py http://127.0.0.1:18000

local-deploy-down: ## Stop the local deployment (its data stays in a Docker volume)
	@$(LOCAL_COMPOSE) down
	@docker network disconnect $(LOCAL_NET) $(CONTAINER) >/dev/null 2>&1 || true
	@docker network rm $(LOCAL_NET) >/dev/null 2>&1 || true
