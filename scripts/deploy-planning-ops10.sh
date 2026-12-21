#!/usr/bin/env bash
set -euo pipefail

project_id="sru-erp-v38"
# Cloud Shell can ship an `npx` wrapper that prints a notice without executing
# the selected package. Install inside this temporary clone and invoke the
# package binary directly. Nothing is installed globally.
if command -v firebase >/dev/null 2>&1; then
  cli=(firebase)
else
  npm install --no-save --no-audit --no-fund firebase-tools@15.38.1
  cli=(./node_modules/.bin/firebase)
fi

"${cli[@]}" database:get /.settings/rules --project "$project_id" > database.rules.json
node scripts/extend-operation-rules.cjs database.rules.json
"${cli[@]}" deploy --config firebase.json --only database,hosting --project "$project_id" --non-interactive

echo "SRU ERP V38 planning/running/10-operation deployment complete."
