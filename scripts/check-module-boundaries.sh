#!/usr/bin/env bash
set -euo pipefail

fail_on_match() {
  local description="$1"
  local pattern="$2"
  shift 2

  local matches
  matches="$(grep -R -n -E --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next --include='*.ts' --include='*.tsx' "$pattern" "$@" || true)"
  if [[ -n "$matches" ]]; then
    printf '%s\n' "$matches" >&2
    echo "Module boundary violation: $description" >&2
    exit 1
  fi
}

# Prove the matcher rejects a forbidden import before trusting it on the tree.
fixture_dir="$(mktemp -d)"
fixture="$fixture_dir/forbidden.ts"
trap 'rm -rf "$fixture_dir"' EXIT
printf "import { db } from '@neuron/db';\\n" > "$fixture"
if ( fail_on_match "negative-fixture self-test" "from ['\\\"]@neuron/db" "$fixture_dir" ) >/dev/null 2>&1; then
  echo "Boundary checker failed to reject a deliberately forbidden import." >&2
  exit 1
fi
rm -rf "$fixture_dir"
trap - EXIT

fail_on_match "web must not depend on the database package" \
  "from ['\"]@neuron/db|import\\(['\"]@neuron/db" apps/web

fail_on_match "runtime must not depend on the database package" \
  "from ['\"]@neuron/db|import\\(['\"]@neuron/db" packages/runtime

fail_on_match "runtime must receive executors rather than importing the node package" \
  "from ['\"]@neuron/nodes|import\\(['\"]@neuron/nodes" packages/runtime

fail_on_match "API must not retain legacy engine imports" \
  "node\\.registry|resolveTemplate|resolveNextNodes|executeNodeRuntime|@/engine/execution" \
  apps/api/src apps/api/tests

for legacy_path in \
  apps/api/src/engine/node.registry.ts \
  apps/api/src/engine/node-registrys/decision.node.ts \
  apps/api/src/engine/node-registrys/llm.node.ts \
  apps/api/src/engine/resolveTemplate.ts \
  apps/api/src/engine/runtime/node.runtime.ts \
  apps/api/src/engine/runtime/branching.ts \
  apps/api/src/engine/execution.ts; do
  if [[ -e "$legacy_path" ]]; then
    echo "Legacy API engine file must be removed: $legacy_path" >&2
    exit 1
  fi
done

if grep -q '"@neuron/nodes"' packages/runtime/package.json; then
  echo "@neuron/runtime must not declare @neuron/nodes as a dependency." >&2
  exit 1
fi

fail_on_match "legacy workflow editor context must not return" \
  "useWorkflowEditor|WorkflowEditorContext|WorkflowEditorProvider|WorkflowSessionContext" \
  apps/web/app apps/web/components apps/web/hooks apps/web/providers apps/web/stores

fail_on_match "web must use motion/react rather than framer-motion" \
  "from ['\"]framer-motion['\"]" apps/web

fail_on_match "web must use one React Flow package" \
  "from ['\"]@xyflow/react['\"]" apps/web

if grep -Eq '"(framer-motion|@xyflow/react)"[[:space:]]*:' apps/web/package.json; then
  echo "Remove duplicate framer-motion/@xyflow/react dependencies from apps/web." >&2
  exit 1
fi

provider_count="$(grep -R -o -E --include='*.tsx' '<ReactFlowProvider([[:space:]>])' apps/web/app | wc -l | tr -d ' ')"
if [[ "$provider_count" != "1" ]]; then
  echo "Expected exactly one ReactFlowProvider owner in apps/web/app; found $provider_count" >&2
  exit 1
fi

echo "Module boundaries verified."
