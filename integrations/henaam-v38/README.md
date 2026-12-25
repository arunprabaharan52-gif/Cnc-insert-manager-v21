# HENAAM AI for SRU ERP V38

This patch is based on the public client assets served by Firebase Hosting site
`sru-erp-v38` on 25 December 2026. The four original blobs are recorded in the
patch. The branch holding this patch is a carrier and is not a verified full
copy of the current production release.

Apply it to the matching full V38 Hosting checkout from its project root.
Before applying, verify that `public/firebase-config.js` belongs to
`sru-erp-v38`, and check the patch against the exact assets:

```sh
git apply --check --index /absolute/path/to/v38-henaam.patch
git apply /absolute/path/to/v38-henaam.patch
node /absolute/path/to/verify.mjs "$PWD"
```

Verify in a V38 preview with a permitted Admin and sample production/insert
records. In the existing assistant panel, ask:

- `ஹலோ ஹேனாம் இன்று CNC2 A ஷிப்ட் ப்ரொடக்ஷன் எவ்வளவு?`
- `CNC2 Insert Edge Status`
- `இன்று Insert Stock எவ்வளவு?`

The patch reuses the authenticated Admin dashboard and its live projections. In
the three-state edge strip, gray means unused, green running, and red completed.
It leaves Firebase rules, hosting configuration, data writes and the standalone
HENAAM preview outside this change. Before production Hosting release, verify
the preview against the running V38 version under an authorized Firebase account.

## Owner view and general HENAAM AI

This extension adds three Hosting entry points. The Owner view uses a separate,
verified Firebase Auth login. An existing active ERP admin/operator login cannot
be enrolled as an owner. The Owner endpoint rechecks the grant on every request,
and serializes only the selected sections. It has no ERP write operation.
The list covers the current day's report, current month totals, up to 200 stock
items with their most recent 30 issues, and up to 300 recent Job History rows.

| Path | Access |
| --- | --- |
| `/owner.html` | Verified Owner granted access by an active Admin |
| `/owner-admin.html` | Active Admin. Grant or revoke each of five sections |
| `/henaam-ai.html` | Active Admin. Standalone general AI, also embedded in V38's assistant panel |

Preserve all three existing Firebase environments and roles. No RTDB rule
changes are required. Before release, verify that live rules deny browser
reads/writes to `cncManager/henaamOwnerAccess` and
`cncManager/henaamGeneralQuota`, and that the Owner test login cannot access
the Admin or Operator data. Grant a dedicated owner account from the
Admin-only page after creating that account in SRU V38 Firebase Authentication.

1. Prepare a full current SRU V38 Hosting checkout, verify the original patch
   blobs, apply the patch, and overlay the contents of `owner-hosting/` on its
   `public/` directory. Do not replace that directory. Confirm the Firebase
   project ID is `sru-erp-v38` (the branch's default `.firebaserc` is not the
   production V38 project).
2. In this directory run `node owner-functions/capture-v38.mjs` and
   `npm --prefix owner-functions test`. The capture step fetches only public
   assets from the existing V38 host and verifies their SHA-256 manifest. It
   refuses to use a changed V38 calculation without a reviewed new manifest.
3. Authenticate the Firebase CLI with authorized SRU V38 project access. Confirm
   Cloud Functions availability and deploy only `functions:henaamOwnerAccess,henaamOwnerView`
   with `firebase.owner.functions.json` and explicit project `sru-erp-v38`.
   The existing report workers are in a different codebase.
4. The general AI endpoint additionally requires the
   `HENAAM_OPENAI_API_KEY` Functions secret (set it in Firebase Secret Manager
   or a private authenticated CLI prompt) and an available
   `HENAAM_OPENAI_MODEL`. Deploy `functions:henaamGeneral` only after that
   credential is set. It is limited to 50 requests per Admin per IST day and
   receives only the text of the general question.
5. In a controlled V38 Hosting preview, create a verified test Owner and check
   each section, denied access without a grant, revoking a selected section in the
   middle of a session, no write controls, and Tamil questions against verified
   V38 records. Confirm the two HENAAM modes before releasing Hosting.
   Expected: all links reject unauthenticated or unauthorized data requests.

The current private ChatGPT Sites preview is a separate publication. The active
standalone page in this integration, once deployed, is `/henaam-ai.html` on
SRU V38; the same page is used inside its Admin ERP screen.

## Owner dashboard and Operator guidance

Apply `v38-henaam-operator.patch` against the exact current V38 Operator
assets in addition to the Admin patch. Include the helper in
`owner-hosting/live/`. Owner opens daily, configured weekly and monthly
targets, current verified runs, insert/issue/edge and today's report summaries.
Open an operator's approved history by operator code; open Job History on
demand. A weekly target is the sum of configured daily targets for Monday
through Sunday, with the number of configured days shown.

The Operator screen uses the existing V38 calculation and reason/action
fields. A known result below 90% prompts in Tamil at Job Close and is checked
again before report submission. The existing Tamil dictation remains
scope-bound and requires the operator to confirm transcribed text. Choosing a
resolution writes its text into the existing corrective action. The next-shift
button makes a draft in the existing machine/job-scoped composer for review and
explicit Send. It preserves existing drafts and does not upload photos. Tamil
audio is available when a Tamil system/browser voice is installed.

Run `node --test integrations/henaam-v38/operator-guidance.test.mjs` from the
repository root. Before production release test the Operator's microphone,
low-performance close/save and next-shift receipt on a real V38 preview.

## English B38 Owner Portal

The Owner link remains `/owner.html`. The logo reference
`/brand/sri-ram-uk-logo.jpg` is the existing V38 Hosting asset and must be
present in the full Hosting checkout. The separate portal uses the B38
company header, dashboard styles, and owner-authorized Dashboard and Job
History tabs. Admin forms and mutations are absent. Owner answers use the
same grant-filtered data as the dashboard. After the updated Owner Function
and Hosting are deployed, verify Owner login and revoke access during a session.

The Owner Dashboard opens by default after authorization. Its compact microphone
supports “Hello Henaam” after the visitor enables the browser microphone, and
speaks in Tamil when a Tamil device voice is installed. The owner history is
restricted to V38 batches in FINAL PROCESS COMPLETE or DISPATCH READY status.
The saved Job File and each file request independently verify the owner grant,
job completion, and file membership. The existing Admin archive still handles
writes. A legacy record without a completed V38 batch cannot appear here.
