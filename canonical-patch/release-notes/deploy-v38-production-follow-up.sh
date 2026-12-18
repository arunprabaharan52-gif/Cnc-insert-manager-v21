#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
project=sru-erp-v38

state=$(mktemp -d "$HOME/sru-v38-production-follow-up-check.XXXXXX")
get_version(){
  firebase hosting:channel:list --site "$project" --project "$project" --json |
    python3 -c 'import json,sys,re; d=json.load(sys.stdin); assert d["status"]=="success"; rows=[c for c in d["result"]["channels"] if c["name"].endswith("/channels/live")]; assert len(rows)==1; v=rows[0]["release"]["version"]["name"].split("/")[-1]; assert re.fullmatch("[a-f0-9]{12,32}",v); print(v)'
}
verify_assets(){
  python3 - "$1" "$2" <<'PY'
import sys, urllib.request, hashlib, concurrent.futures, time
url, manifest=sys.argv[1:]; entries=[x.split() for x in open(manifest) if x.strip()]
def check(row):
    wanted,path=row
    assert path.startswith('public/') and '..' not in path
    for _ in range(3):
        try:
            req=urllib.request.Request(url+'/'+path[7:]+'?release_verify='+str(time.time_ns()),headers={'Cache-Control':'no-cache'})
            with urllib.request.urlopen(req,timeout=15) as response:
                if hashlib.sha256(response.read()).hexdigest()==wanted:return
        except OSError: pass
        time.sleep(1)
    raise SystemExit('STOP: hosted asset did not match: '+path)
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    list(pool.map(check,entries))
PY
}
ensure_follow_up_rules(){
db='https://sru-erp-v38-default-rtdb.asia-southeast1.firebasedatabase.app/.settings/rules.json'
api_rules(){
  printf 'Authorization: Bearer %s\n' "$TOKEN" |
    curl -fsS --max-time 35 -H @- "$@" "$db"
}
api_rules > "$state/v38-rules-before.json"
python3 release-notes/prepare-production-follow-up-rules.py "$state/v38-rules-before.json" "$state/v38-rules-candidate.json"
api_rules > "$state/v38-rules-current.json"
same_rules(){
  python3 - "$1" "$2" <<'PYRULES'
import json,sys
raise SystemExit(0 if json.load(open(sys.argv[1])) == json.load(open(sys.argv[2])) else 1)
PYRULES
}
same_rules "$state/v38-rules-before.json" "$state/v38-rules-current.json" ||
  { echo 'STOP: Live rules changed while staging. Nothing was published.'; exit 2; }
if ! same_rules "$state/v38-rules-before.json" "$state/v38-rules-candidate.json"; then
  api_rules -X PUT -H 'Content-Type: application/json' --data-binary "@$state/v38-rules-candidate.json" > "$state/rules-put.json"
fi
api_rules > "$state/v38-rules-after.json"
same_rules "$state/v38-rules-candidate.json" "$state/v38-rules-after.json" ||
  { echo 'STOP: Firebase rules could not be verified. Hosting was not changed.'; exit 2; }
echo "RULES VERIFIED · backup retained in $state"
}
baseline="$(get_version)"
if ! verify_assets "https://$project.web.app" release-notes/V38_LIVE_REQUIRED.sha256 >"$state/baseline-check.log" 2>&1; then
  if verify_assets "https://$project.web.app" release-notes/V38_CANDIDATE.sha256 >"$state/current-check.log" 2>&1 &&
     [ "$(get_version)" = "$baseline" ]; then
    TOKEN="$(gcloud auth print-access-token)"
    trap 'unset TOKEN' EXIT
    ensure_follow_up_rules
    echo "LIVE VERIFIED · $baseline · https://$project.web.app (already published)"
    exit 0
  fi
  echo 'Live does not match the tested base or the intended update. Nothing was published.'
  cat "$state/baseline-check.log"
  exit 2
fi
branch=after
firebase hosting:channel:deploy production-follow-up-check --expires 1d --no-authorized-domains --project "$project" --json > "$state/preview.json"
mapfile -t values < <(python3 - "$state/preview.json" <<'PY'
import json,sys,re
d=json.load(open(sys.argv[1]));assert d['status']=='success'
x=d['result']['sru-erp-v38']; version=x['version']; url=x['url'].rstrip('/')
assert re.fullmatch('[a-f0-9]{12,32}',version)
assert re.fullmatch(r'https://sru-erp-v38--production-follow-up-check-[a-z0-9]+\.web\.app',url)
print(version);print(url)
PY
)
[ "${#values[@]}" = 2 ] || { echo 'STOP: Preview version could not be verified.'; exit 2; }
candidate="${values[0]}"
verify_assets "${values[1]}" release-notes/V38_CANDIDATE.sha256
# Compare the complete Firebase file list and serving config for the
# version read before staging, not just the Production Follow-up assets this patch changes.
TOKEN="$(gcloud auth print-access-token)"
trap 'unset TOKEN' EXIT
read_hosting(){
  printf 'Authorization: Bearer %s\n' "$TOKEN" |
    curl -fsS --max-time 35 -H @- "https://firebasehosting.googleapis.com/v1beta1/sites/$project/versions/$1$2"
}
for version in "$baseline" "$candidate"; do
  read_hosting "$version" '' > "$state/$version.config.json"
  read_hosting "$version" '/files?pageSize=1000' > "$state/$version.files.json"
done
python3 release-notes/verify-hosting-diff.py "$state" "$baseline" "$candidate" "$branch"
[ "$(get_version)" = "$baseline" ] || { echo 'STOP: Live Hosting changed while staging. Nothing was published.'; exit 2; }
ensure_follow_up_rules
[ "$(get_version)" = "$baseline" ] || { echo 'STOP: Hosting changed after rule verification. No Hosting publish.'; exit 2; }
firebase hosting:clone "$project@$candidate" "$project:live" --project "$project"
[ "$(get_version)" = "$candidate" ] || { echo 'STOP: Live Hosting version not confirmed; save this screen.'; exit 2; }
verify_assets "https://$project.web.app" release-notes/V38_CANDIDATE.sha256
echo "LIVE VERIFIED · $candidate · https://$project.web.app"
