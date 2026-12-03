#!/usr/bin/env bash
set -euo pipefail

fail_on_match() {
  local description="$1"
  local pattern="$2"
  shift 2

  if rg -n --glob '*.{ts,tsx}' "$pattern" "$@"; then
    echo "Module boundary violation: $description" >&2
    exit 1
  fi
}

fail_on_match "web must not depend on the database package" \
  "from ['\"]@neuron/db|import\\(['\"]@neuron/db" apps/web

fail_on_match "runtime must not depend on the database package" \
  "from ['\"]@neuron/db|import\\(['\"]@neuron/db" packages/runtime

fail_on_match "legacy workflow editor context must not return" \
  "useWorkflowEditor|WorkflowEditorContext|WorkflowEditorProvider|WorkflowSessionContext" \
  apps/web/app apps/web/components apps/web/hooks apps/web/providers apps/web/stores

provider_count="$(rg -o '<ReactFlowProvider\\b' apps/web/app --glob '*.tsx' | wc -l | tr -d ' ')"
if [[ "$provider_count" != "1" ]]; then
  echo "Expected exactly one ReactFlowProvider owner in apps/web/app; found $provider_count" >&2
  exit 1
fi

echo "Module boundaries verified."
