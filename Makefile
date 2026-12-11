-include PrivateRules.mak

AUTH_TOKEN ?=

# Fail fast on any error (including HTTP errors surfaced by curl and broken pipes)
SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c

# Destination of `make install`; override with `make install FOUNDRY_SYSTEM=/path/to/system`
FOUNDRY_SYSTEM ?= /home/regateiro/.local/share/FoundryVTT/Data/systems/dnd5e


.PHONY: install lint-py check configure-env regenerate-packs-ishiir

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
	  --exclude 'tests' \
	  --exclude 'docs' \
	  --exclude 'utils' \
	  --exclude '.github' \
	  --exclude 'packs/src' \
	  --exclude '__pycache__' \
	  --exclude '*.pyc' \
	  --exclude 'PrivateRules.mak' \
	  --exclude 'sieg5e-*.json' \
	  ./ $(FOUNDRY_SYSTEM)
	@echo "Deployment to development environment complete."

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
