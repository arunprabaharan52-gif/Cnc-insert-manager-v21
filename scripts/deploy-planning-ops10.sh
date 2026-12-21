#!/usr/bin/env bash
set -euo pipefail

project_id="sru-erp-v38"
# Firebase CLI 15 supports Node 20–24. Cloud Shell currently starts Node 26,
# where package scripts are blocked. Use the already-supported Node 24 runtime.
for nvm_script in "${NVM_DIR:-}/nvm.sh" "/usr/local/nvm/nvm.sh" "$HOME/.nvm/nvm.sh"; do
  if [[ -n "$nvm_script" && -s "$nvm_script" ]]; then
    # shellcheck source=/dev/null
    source "$nvm_script"
    break
  fi
done
command -v nvm >/dev/null 2>&1 || { echo "Cloud Shell nvm is unavailable." >&2; exit 1; }
nvm install 24 >/dev/null
nvm use 24
cli=(npm exec --yes --package=firebase-tools@15.38.1 -- firebase)

echo "Firebase CLI version:"
"${cli[@]}" --version

"${cli[@]}" database:get /.settings/rules --project "$project_id" > database.rules.json
node scripts/extend-operation-rules.cjs database.rules.json
"${cli[@]}" deploy --config firebase.json --only database,hosting --project "$project_id" --non-interactive

echo "SRU ERP V38 planning/running/10-operation deployment complete."
