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
	be fe docker-memory backend backend-image backend-build backend-stop backend-logs backend-test backend-check parity tf-init tf-plan tf-apply tf-destroy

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

parity: ## Compare the Next.js and Rust APIs step by step (needs both running, e.g. make web-rust)
	python3 scripts/api-parity.py

# --- Terraform against the emulator: infra/terraform-example, or TF_DIR=terraform-my-app -------
# Terraform runs in Docker on the emulator container's network, so 127.0.0.1:9297 is the emulator.
TF_DIR ?= terraform-example
TF := docker run --rm --network container:$(CONTAINER) -e HOME=$(HOME) \
	-e AWS_CA_BUNDLE=$(EMULATOR_DIR)/ca.pem -e TF_PLUGIN_CACHE_DIR=/plugins -v tf-plugin-cache:/plugins \
	-v $(HOME)/.aws/emulator:$(HOME)/.aws/emulator:ro -v $(CURDIR)/infra/$(TF_DIR):/work -w /work \
	hashicorp/terraform:latest

tf-init: emulator
	$(TF) init -input=false

tf-plan: tf-init ## Terraform plan of the example stack against the emulator (TF_DIR=terraform-my-app: of my-app)
	$(TF) plan -input=false

tf-apply: tf-init ## Apply the example stack (VPC, subnets, EC2, S3, SQS, DynamoDB, SSM, IAM) to the emulator
	$(TF) apply -auto-approve -input=false

tf-destroy: tf-init ## Destroy the example stack (refused for my-app: prevent_destroy)
	$(TF) destroy -auto-approve -input=false
