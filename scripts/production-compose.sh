#!/usr/bin/env bash
set -euo pipefail

workspace="${GITHUB_WORKSPACE:-$(pwd)}"
env_file="${PRODUCTION_ENV_FILE:-${HOME}/.local/share/itam/production/.env}"
compose_file="${workspace}/docker-compose.prod.yml"

if [[ ! -f "${env_file}" ]]; then
  echo "Production environment file is missing: ${env_file}" >&2
  exit 1
fi

if [[ ! -f "${compose_file}" ]]; then
  echo "Production Compose file is missing: ${compose_file}" >&2
  exit 1
fi

exec docker compose \
  --env-file "${env_file}" \
  --project-directory "${workspace}" \
  -f "${compose_file}" \
  "$@"
