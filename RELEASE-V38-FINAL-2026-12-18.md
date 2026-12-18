# SRU ERP V38 Final Release Candidate — 2026-12-18

Canonical artifact: `releases/SRU_V38_Production_Follow_Up.zip`

SHA-256: `ebda136480f953824f87741388705ca1000a64ef306b55648a5c16a529574dcb`
Size: 4,623,707 bytes

## Included cumulative update

- Existing V38 Admin, Operator, Dashboard, Job Control, Planning, Insert/Edge, Gauge and Job File modules.
- Production Follow-up with Side/Machine stages.
- Optional VMC, Punching and Engraving route.
- Mandatory Cleaning, QC and Oiling sequence.
- Weekly QC Plan for Tuesday, Wednesday and Saturday.
- Guarded Firebase Hosting/Rules deployment script with baseline, preview, hash and rollback checks.

## Verification evidence

- Package release log: 99 tests, 99 pass, 0 fail.
- Candidate asset manifest: SHA-256 check passed.
- Local syntax validation: 97 JavaScript/MJS files passed `node --check`.
- HTML parser validation: 10 HTML files passed.
- Public files inspected: 136.
- Live public shell observed at https://sru-erp-v38.web.app/ with V38 navigation and Firebase Auth protection.

## Release rule

Do not edit the ZIP. Deploy the exact artifact using the included guarded script from an authorized Google Cloud Shell. Complete authenticated Owner/Admin/Operator acceptance after deployment.
