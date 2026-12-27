-include PrivateRules.mak

AUTH_TOKEN ?=
FOUNDRY_GM_USER ?= Gamemaster
FOUNDRY_GM_PASSWORD ?=
FOUNDRY_PLAYER_USER ?= Player1
FOUNDRY_PLAYER_PASSWORD ?=

# Fail fast on any error (including HTTP errors surfaced by curl and broken pipes)
SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c

# Destination of `make install`; override with `make install FOUNDRY_SYSTEM=/path/to/system`
FOUNDRY_SYSTEM ?= /home/regateiro/.local/share/FoundryVTT/Data/systems/dnd5e

# Release tag derived from the manifest. The release workflow triggers on release-* and
# validates that the tag matches system.json.
SYSTEM_VERSION := $(shell python3 -c "import json; print(json.load(open('system.json'))['version'])")
RELEASE_TAG := release-$(SYSTEM_VERSION)

.PHONY: help build build-clean build-code build-css build-db build-json clean \
	configure-env format format-check lint lint-py check test test-manual watch \
	install regenerate-packs-ishiir release

help:
	@printf '%s\n' \
	  'Development targets:' \
	  '  build / build-code / build-css / build-db / build-json' \
	  '  build-clean          Clean and format compendium source JSON' \
	  '  clean                Remove generated build artifacts' \
	  '  lint / lint-py       Lint JavaScript and Python sources' \
	  '  format / format-check  Auto-fix or verify formatting' \
	  '  check                Lint, verify formatting, and build' \
	  '  test                 Run all tests (runtime suites + visual/socket smoke checks)' \
	  '  test-manual          Run individual/browser-driven smoke modes' \
	  '  watch                Watch LESS for hot reload' \
	  '  configure-env        Set up the local Node environment' \
	  '  install              Build and deploy system + personal modules' \
	  '  regenerate-packs-ishiir  Fetch source data and rebuild compendium packs' \
	  '  release              Tag and push a release'

build:
	@npm run build

build-clean:
	@npm run build:clean

build-code:
	@npm run build:code

build-css:
	@npm run build:css

build-db:
	@npm run build:db

build-json:
	@npm run build:json

clean:
	@rm -f dnd5e-compiled.mjs dnd5e-compiled.mjs.map
	@rm -rf __pycache__

configure-env:
	@pipx install nodeenv
	@nodeenv .venv
	@npm install

install:
	@echo "Rebuilding system..."
	@.venv/bin/npm run build:clean
	@.venv/bin/npm run build
	@echo "Deploying to development environment ($(FOUNDRY_SYSTEM))..."
	@rsync -avz \
	  --exclude 'node_modules' \
	  --exclude '.venv' \
	  --exclude '.git' \
	  --exclude 'docs' \
	  --exclude 'utils' \
	  --exclude '.github' \
	  --exclude 'packs/src' \
	  --exclude '__pycache__' \
	  --exclude '*.pyc' \
	  --exclude 'PrivateRules.mak' \
	  --exclude 'personal_modules' \
	  --exclude 'sieg5e-*.json' \
	  ./ $(FOUNDRY_SYSTEM)
	@echo "Deployment to development environment complete."
	@printf "\nDeploying BetterCombatDamage...\n"
	@cd personal_modules/BetterCombatDamage && make install
	@printf "\nDeploying MonsterBlocks...\n"
	@cd personal_modules/MonsterBlocks && make install
	@printf "\nDeploying MorbyActiveEffects...\n"
	@cd personal_modules/MorbyActiveEffects && make install
	@printf "\nDeploying DevBridge...\n"
	@cd personal_modules/DevBridge && make install
	@echo "Deployment complete."

format:
	@npm run lint:fix
	@isort --profile black ./generate_ishiir_packs.py
	@black ./generate_ishiir_packs.py

format-check:
	@npm run lint
	@isort --check-only --profile black ./generate_ishiir_packs.py
	@black --check ./generate_ishiir_packs.py

lint:
	@npm run lint
	@$(MAKE) --no-print-directory lint-py

lint-py:
	@isort --check-only --profile black ./generate_ishiir_packs.py
	@flake8 ./generate_ishiir_packs.py
	@black --check ./generate_ishiir_packs.py
	@pylint ./generate_ishiir_packs.py

check:
	@$(MAKE) --no-print-directory lint build

test:
	@npm test -- $(SUITES)
ifeq ($(strip $(SUITES)),)
	@npm run test:manual -- --mode visual
	@npm run test:manual -- --mode sockets
endif

test-manual:
	@npm run test:manual -- $(ARGS)

watch:
	@npm run watch

regenerate-packs-ishiir:
	@set -euo pipefail; curl -fsSL --retry 3 --retry-delay 2 -H "Authorization: Bearer $(AUTH_TOKEN)" "https://regateiro.pt/sieg5e/api?source=Ishiir" > sieg5e-ishiir.json
	@set -euo pipefail; curl -fsSL --retry 3 --retry-delay 2 -H "Authorization: Bearer $(AUTH_TOKEN)" "https://regateiro.pt/sieg5e/api?source=Arkaeos" > sieg5e-arkaeos.json
	@set -euo pipefail; python3 generate_ishiir_packs.py ishiir
	@set -euo pipefail; .venv/bin/npm run build:clean
	@set -euo pipefail; .venv/bin/npm run build
	@echo "Done."
	@rm sieg5e-*.json

release:
	@echo "Releasing Sieg5e $(SYSTEM_VERSION) as $(RELEASE_TAG)"
	@test -z "$$(git status --porcelain)" || { echo "Working tree is dirty; commit before releasing."; exit 1; }
	@if git rev-parse -q --verify "refs/tags/$(RELEASE_TAG)" >/dev/null; then echo "Tag $(RELEASE_TAG) already exists."; exit 1; fi
	@git tag -a "$(RELEASE_TAG)" -m "Sieg5e $(SYSTEM_VERSION)"
	@git push origin "$(RELEASE_TAG)"
	@echo "Pushed $(RELEASE_TAG); CI will create the release and upload the artefacts."
