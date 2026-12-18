# SRU ERP V38 Final Release Candidate — 2026-12-18

Canonical artifact: `releases/SRU_V38_FINAL_CANONICAL_JOB_FIX.zip`

SHA-256: `e3c7ee1bc34290cde6b8ffd7010a1dc7848e36fcbe163500ce6638e7bfad4b69`

## Final acceptance fix

Production Follow-up now displays only batches linked to the current canonical Job Control work order. Stale/demo Firebase batches are preserved for audit but cannot appear as duplicate live Jobs or receive stage updates from this screen.

## Verification evidence

- Original cumulative release evidence: 99 tests passed.
- Canonical work-order filter: 2 focused tests passed.
- 97 JavaScript/MJS files passed syntax validation.
- 10 HTML files passed parser validation.
- Candidate asset SHA-256 manifest passed.
- Hosting differential guard passed for exactly three changed files.
- ZIP integrity passed.
- Authenticated live Admin acceptance confirmed Job Control, machine planning, Production Follow-up, Weekly QC Plan, Insert, Gauge Master, Job File, Admin Tasks and Daily Report Review.

## Deployment

Use the guarded script inside the ZIP. It accepts only the current Production Follow-up live baseline, verifies preview hashes, database rules, complete Hosting file differences, and final live hashes.
