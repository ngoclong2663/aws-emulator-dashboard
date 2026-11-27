# Emulator Console: one command to run AWS Emulator and the console UI.
#   make web     start the emulator (if needed) and the console at http://localhost:3000
#   make help    list every target

EMULATOR_PORT ?= 9297
WEB_PORT      ?= 3000
CONTAINER     := aws-emulator-$(EMULATOR_PORT)
IMAGE         := aws-emulator
EMULATOR_DIR  := $(HOME)/.aws/emulator/$(EMULATOR_PORT)
# Apple silicon reports arm64; the emulator package calls it aarch64.
ARCH          := $(shell uname -m | sed -e 's/arm64/aarch64/')

.DEFAULT_GOAL := help
.PHONY: help web emulator emulator-build emulator-stop emulator-restart emulator-logs emulator-status install check build

help: ## List the targets
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-18s %s\n", $$1, $$2}'

web: emulator install ## Start the emulator (if needed) and the console UI; Ctrl+C stops the UI only
	@echo "Console: http://localhost:$(WEB_PORT)  (the emulator keeps running; stop it with: make emulator-stop)"
	cd web && EMULATOR_PORT=$(EMULATOR_PORT) pnpm dev --port $(WEB_PORT)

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

emulator-stop: ## Stop the emulator (all buckets, tables and data are lost)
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
