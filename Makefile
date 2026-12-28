.PHONY: help install dev check lint typecheck test example bench build docker-build docker-run

IMAGE ?= certiflow-ai:local
PORT ?= 3000

help: ## Show available commands
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

install: ## Install locked npm dependencies
	npm ci

dev: ## Start Next.js development server
	npm run dev

typecheck: ## Run TypeScript type checks
	npx tsc --noEmit

lint: ## Run ESLint
	npm run lint

test: ## Run Jest unit and integration test suite
	npm run test -- --passWithNoTests

example: ## Run quickstart compliance example
	npm run example

bench: ## Run Merkle ledger and cost-governance benchmark suite
	npx --yes tsx -e "import { runFullBenchmarkSuite, formatReportMarkdown } from './bench/eval'; console.log(formatReportMarkdown(runFullBenchmarkSuite()));"

build: ## Build production Next.js standalone bundle
	npm run build

check: typecheck lint test example build ## Run full CI validation locally

docker-build: ## Build standalone production container image
	docker build -t $(IMAGE) .

docker-run: ## Run container image on localhost:$(PORT)
	docker run --rm -p $(PORT):3000 \
	  -e NEXTAUTH_SECRET=$${NEXTAUTH_SECRET:-local-dev-secret} \
	  -e NEXTAUTH_URL=http://localhost:$(PORT) \
	  -e GEMINI_API_KEY=$${GEMINI_API_KEY:-placeholder} \
	  $(IMAGE)
