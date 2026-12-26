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
  "from .framer-motion" apps/web

fail_on_match "web must use one React Flow package" \
  "from .@xyflow/react" apps/web

if grep -Eq '"(framer-motion|@xyflow/react)"[[:space:]]*:' apps/web/package.json; then
  echo "Remove duplicate framer-motion/@xyflow/react dependencies from apps/web." >&2
  exit 1
fi

provider_count="$(grep -R -o -E --include='*.tsx' '<ReactFlowProvider([[:space:]>])' apps/web/app | wc -l | tr -d ' ')"
if [[ "$provider_count" != "1" ]]; then
  echo "Expected exactly one ReactFlowProvider owner in apps/web/app; found $provider_count" >&2
  exit 1
fi


# Validate module package identity, documentation, and public runtime entry points.
shopt -s nullglob
module_dirs=(modules/*)
for module_dir in "${module_dirs[@]}"; do
  [[ -d "$module_dir" ]] || continue
  module_name="${module_dir##*/}"
  package_json="$module_dir/package.json"
  if [[ ! -f "$package_json" || ! -f "$module_dir/README.md" ]]; then
    echo "Every module requires package.json and README.md: $module_dir" >&2
    exit 1
  fi

  package_name="$(node -p "require('./$package_json').name")"
  if [[ "$package_name" != "@repo/$module_name" ]]; then
    echo "Module package must be named @repo/$module_name; found $package_name" >&2
    exit 1
  fi
  node -e 'const p=require(process.argv[1]); if (!p.exports?.["./server"] || !p.exports?.["./client"]) process.exit(1)' "./$package_json" || {
    echo "Module must export both ./server and ./client: $module_dir" >&2
    exit 1
  }

  if [[ "$module_name" != "application" ]]; then
    for peer_dir in "${module_dirs[@]}"; do
      peer_name="${peer_dir##*/}"
      [[ "$peer_name" == "$module_name" || "$peer_name" == "core" || "$peer_name" == "application" ]] && continue
      peer_package="$(node -p "require('./$peer_dir/package.json').name")"
      fail_on_match "$module_name must not import sibling domain module $peer_package" \
        "from ['\"]${peer_package}(/|['\"])" "$module_dir/src"
    done
  fi
done

fail_on_match "modules must not use the legacy @clarity namespace" "@clarity/" modules
fail_on_match "packages must not import product modules" \
  "from ['\"]@repo/(core|application|authentication|projects)(/|['\"])" packages
fail_on_match "web must use only the application web facade" \
  "from ['\"]@repo/(core|authentication|projects|application/(api|server|client)|application['\"])" apps/web
fail_on_match "API must use only the application API facade" \
  "from ['\"]@repo/(core|authentication|projects|application/(web|client)|application['\"])" apps/api/src

# Only core adapters may depend on provider/technical workspace packages.
for module_dir in "${module_dirs[@]}"; do
  module_name="${module_dir##*/}"
  [[ "$module_name" == "core" ]] && continue
  fail_on_match "$module_name must depend on provider integrations through core" \
    "from ['\"](@neuron/|@repo/api-client/)" "$module_dir/src"
done

# Consumers must import module public exports, never private source/build paths.
fail_on_match "module consumers must use public export paths" \
  "from ['\"]@repo/(core|application|authentication|projects)/(src|dist|tests|internal)(/|['\"])" modules apps

# Negative fixtures prove each enforced dependency direction rejects an invalid edge.
fixture_dir="$(mktemp -d)"
trap 'rm -rf "$fixture_dir"' EXIT

assert_rejected_fixture() {
  local description="$1"
  local statement="$2"
  local pattern="$3"

  printf '%s\n' "$statement" > "$fixture_dir/forbidden.ts"
  if ( fail_on_match "$description" "$pattern" "$fixture_dir" ) >/dev/null 2>&1; then
    echo "Module boundary checker failed to reject: $description" >&2
    exit 1
  fi
}

assert_rejected_fixture "domain modules cannot import sibling modules" \
  "import { projectAccessPort } from '@repo/projects/client';" \
  "from ['\"]@repo/projects(/|['\"])"

assert_rejected_fixture "packages cannot import modules" \
  "import type { ActorContext } from '@repo/core/client';" \
  "from ['\"]@repo/(core|application|authentication|projects)(/|['\"])"

assert_rejected_fixture "web cannot import core or domain modules" \
  "import type { ActorContext } from '@repo/core/client';" \
  "from ['\"]@repo/(core|authentication|projects|application/(api|server|client)|application['\"])"

assert_rejected_fixture "API cannot import web or client facades" \
  "import type { WebApplicationFacade } from '@repo/application/web';" \
  "from ['\"]@repo/(core|authentication|projects|application/(web|client)|application['\"])"

assert_rejected_fixture "domain modules cannot import provider packages directly" \
  "import { supabase } from '@neuron/auth/server';" \
  "from ['\"](@neuron/|@repo/api-client/)"

assert_rejected_fixture "module consumers cannot import private module files" \
  "import type { ActorContext } from '@repo/core/src/contracts/context.js';" \
  "from ['\"]@repo/(core|application|authentication|projects)/(src|dist|tests|internal)(/|['\"])"

rm -rf "$fixture_dir"
trap - EXIT

echo "Module boundaries verified."
