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
