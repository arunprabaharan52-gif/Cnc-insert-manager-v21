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
