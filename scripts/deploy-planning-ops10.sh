#!/usr/bin/env bash
set -euo pipefail

project_id="sru-erp-v38"
# Cloud Shell can expose `npx` and `firebase` shims that print a notice without
# running the CLI. Always install inside this temporary clone and invoke the
# real package binary directly. Nothing is installed globally.
npm install --no-save --no-audit --no-fund firebase-tools@15.38.1
cli=(./node_modules/.bin/firebase)

"${cli[@]}" database:get /.settings/rules --project "$project_id" > database.rules.json
node scripts/extend-operation-rules.cjs database.rules.json
"${cli[@]}" deploy --config firebase.json --only database,hosting --project "$project_id" --non-interactive

echo "SRU ERP V38 planning/running/10-operation deployment complete."
