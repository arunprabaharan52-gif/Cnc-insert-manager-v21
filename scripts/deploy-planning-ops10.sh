#!/usr/bin/env bash
set -euo pipefail

project_id="sru-erp-v38"
# Firebase CLI 15 supports Node 20–24. Cloud Shell currently starts Node 26,
# where package scripts are blocked. Use the already-supported Node 24 runtime.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck source=/dev/null
  source "$NVM_DIR/nvm.sh"
fi
command -v nvm >/dev/null 2>&1 || { echo "Cloud Shell nvm is unavailable." >&2; exit 1; }
nvm install 24 >/dev/null
nvm use 24
cli=(npx --yes firebase-tools@15.38.1)

"${cli[@]}" database:get /.settings/rules --project "$project_id" > database.rules.json
node scripts/extend-operation-rules.cjs database.rules.json
"${cli[@]}" deploy --config firebase.json --only database,hosting --project "$project_id" --non-interactive

echo "SRU ERP V38 planning/running/10-operation deployment complete."
