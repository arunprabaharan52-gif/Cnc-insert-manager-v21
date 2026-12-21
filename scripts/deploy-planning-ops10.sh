#!/usr/bin/env bash
set -euo pipefail

project_id="sru-erp-v38"
# New npm/npx releases no longer reliably infer the `firebase` binary from
# the `firebase-tools` package name. Select the package and binary explicitly.
cli=(npx --yes --package=firebase-tools@15.38.1 firebase)

"${cli[@]}" database:get /.settings/rules --project "$project_id" > database.rules.json
node scripts/extend-operation-rules.cjs database.rules.json
"${cli[@]}" deploy --config firebase.json --only database,hosting --project "$project_id" --non-interactive

echo "SRU ERP V38 planning/running/10-operation deployment complete."
