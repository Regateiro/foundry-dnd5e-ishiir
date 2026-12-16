-include PrivateRules.mak

AUTH_TOKEN ?=

# Fail fast on any error (including HTTP errors surfaced by curl and broken pipes)
SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c

# Destination of `make install`; override with `make install FOUNDRY_SYSTEM=/path/to/system`
FOUNDRY_SYSTEM ?= /home/regateiro/.local/share/FoundryVTT/Data/systems/dnd5e

# Release tag derived from the manifest. The release workflow triggers on release-* and
# validates that the tag matches system.json.
SYSTEM_VERSION := $(shell python3 -c "import json; print(json.load(open('system.json'))['version'])")
RELEASE_TAG := release-$(SYSTEM_VERSION)


.PHONY: install lint-py check configure-env build-db regenerate-packs-ishiir release

configure-env:
	@pipx install nodeenv
	@nodeenv .venv
	@npm install

build-db:
	@npm run build:db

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
	@echo "Deployment complete."

release:
	@echo "Releasing Sieg5e $(SYSTEM_VERSION) as $(RELEASE_TAG)"
	@test -z "$$(git status --porcelain)" || { echo "Working tree is dirty; commit before releasing."; exit 1; }
	@if git rev-parse -q --verify "refs/tags/$(RELEASE_TAG)" >/dev/null; then echo "Tag $(RELEASE_TAG) already exists."; exit 1; fi
	@git tag -a "$(RELEASE_TAG)" -m "Sieg5e $(SYSTEM_VERSION)"
	@git push origin "$(RELEASE_TAG)"
	@echo "Pushed $(RELEASE_TAG); CI will create the release and upload the artefacts."

regenerate-packs-ishiir:
	@set -euo pipefail; curl -fsSL --retry 3 --retry-delay 2 -H "Authorization: Bearer $(AUTH_TOKEN)" "https://regateiro.pt/sieg5e/api?source=Ishiir" > sieg5e-ishiir.json
	@set -euo pipefail; curl -fsSL --retry 3 --retry-delay 2 -H "Authorization: Bearer $(AUTH_TOKEN)" "https://regateiro.pt/sieg5e/api?source=Arkaeos" > sieg5e-arkaeos.json
	@set -euo pipefail; python3 generate_ishiir_packs.py ishiir
	@set -euo pipefail; .venv/bin/npm run build:clean
	@set -euo pipefail; .venv/bin/npm run build
	@echo "Done."
	@rm sieg5e-*.json

check:
	@npm run lint
	@npm run build

lint-py:
	@isort --profile black ./generate_ishiir_packs.py
	@flake8 ./generate_ishiir_packs.py
	@black ./generate_ishiir_packs.py
	@pylint ./generate_ishiir_packs.py
