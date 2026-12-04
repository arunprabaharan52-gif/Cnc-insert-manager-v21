# V38 Firebase integration contract (development only)
Existing V37 reportRequests/{uid}/{date} accepts a single top-level machine and strict job fields. Do not replace that payload or weaken its rules.
Use canonical machine IDs CNC-1 through CNC-5, VMC-1, VTL-1. Read existing operatorAssignments and active user profile; never trust preview-selected machines as authorization.
Proposed supplemental path: cncManager/v38DailyActivityRequests/{uid}/{date}/{requestId}. Keep operator submission pending and immutable; approved records written only by trusted backend after checking assignment, timestamps, PO/side, insert issue references and existing report linkage. No direct stock or payroll mutation.
Before enabling writes, inspect assignment schema and backend report processing, implement server-side validation and idempotency, test Firebase emulator for cross-user access, inactive accounts, unauthorized machines, duplicate requests, overlap, PO limits and old V37 regression. Do not deploy rules or write production data until these pass.
Current preview remains local-only; this document does not enable Firebase access.

## Isolated Realtime Database rules check
Run from the repository root with Java 21 and a compatible Node.js version. This
uses sample accounts and a local emulator under a demo project ID, not factory data.

```sh
npm install --no-save --package-lock=false @firebase/rules-unit-testing
npx --yes firebase-tools@15.38.1 emulators:exec --config firebase.emulator.json --project demo-erp-v38 --only database "node --test tests/firebase-rules-emulator.cjs"
```

This checks the rules and accepting a valid Operator report request. It does
not test the Cloud Functions that process that request or certify the live rules.

## Operator Daily Report worker (development)
This restores the report-request path only. The worker checks the active
operator, assigned batch/side, quantity, and linked records. It writes Admin and
Operator views atomically and does not change inventory or production batches.
Do not use this code as a replacement for any existing production workers.

In an isolated demo project, prepare the Functions directory with
`npm --prefix functions ci && npm --prefix functions run build`. With the
Realtime Database emulator on 127.0.0.1:19092, the following command tests the
actual handler against sample accounts and the real security rules. Install the
rules test dependency as described above.

```sh
FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:19092 node --test tests/operator-report-emulator.cjs
```

Before any live release, verify actual instance/region and configure the
worker. Confirm Admin-created batches reach the Operator without test fixtures,
verify stock/issue, batch start/complete and OCR separately, test automatic
trigger dispatch and live-data compatibility in staging, and prepare rollback.

Admin Batch Create, Save assignment and Save final stage now update the private
Operator assignment in the same database write. Existing assignments missing the
private view can be refreshed using the existing Save assignment button without
changing the selected operator. Reassigning removes the old Operator's copy.
Use the isolated database to verify both assignment and report processing:

```sh
FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:19092 node --test --test-concurrency=1 tests/batch-assignment-emulator.cjs tests/operator-report-emulator.cjs
```
