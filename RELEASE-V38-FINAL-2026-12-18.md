# SRU ERP V38 — Final Canonical Patch (2026-12-18)

## Status

- Live cumulative V38 release observed on Firebase Hosting at 18 Dec 2026, 02:15 IST.
- Authenticated Admin acceptance completed for Dashboard, Job Control, machine planning, Production Follow-up, Weekly QC Plan, Insert, Gauge Master, Job File, Admin Tasks and Daily Report Review.
- One live data-quality issue was found: stale legacy PLUG-FLOW batches appeared as duplicate follow-up cards.
- The patch in `canonical-patch/` fixes that display safely without deleting historical Firebase records.

## Correct full package

Library file: `SRU_V38_FINAL_CANONICAL_JOB_FIX.zip`
Library ID: `libfile_fde3_f-89a9b95d3ed081919ffda1e49d1def95_ac96a4a331c08191af6fedd6ab7b6790`
SHA-256: `e3c7ee1bc34290cde6b8ffd7010a1dc7848e36fcbe163500ce6638e7bfad4b69`

The complete binary package is kept in the private ChatGPT Library. GitHub contains the reviewed text source patch, focused test, manifests and guarded deploy scripts. No truncated binary is retained.

## Verification

- Base cumulative evidence: 99 tests passed.
- Canonical work-order filter: 2/2 focused tests passed.
- 97 JavaScript/MJS syntax checks passed.
- 10 HTML parser checks passed.
- Candidate hash manifest passed.
- Hosting differential guard passed.
- ZIP integrity and reconstruction SHA-256 passed.
