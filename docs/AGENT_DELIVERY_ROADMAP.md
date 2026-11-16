# NutritiScan agent: end-to-end delivery roadmap

Updated: 14 October 2026

Target journey: ask in chat → understand scope → read permitted context and evidence →
explain source-backed findings → review a proposed action → approve or reject →
execute once → verify the result → recover the task after interruption.

This plan starts from `nutritiscan-ai-git` on `codex/nutritiscan-product-strategy`.
The reports/backend worktree (`nutritiscan-platform`) is a separate integration
track. Its existing work must be reviewed before bringing it into this app.
Existing uncommitted Agent Studio and saved-job work is retained.

## Starting point

- `/chat`: educational conversation, bounded routing, local history/profile,
  deterministic urgency checks and output checks.
- `/agents`: permitted public-source reads, cited brief, review and approved export.
- In-progress saved jobs: encrypted server checkpoints, browser-cookie ownership,
  seven-day expiry, manual resume, version fencing and approval state.
- Missing: one chat task lifecycle spanning those pieces, account-authoritative
  history, approved persistent health actions and production recovery evidence.

These implementation states are not claims of clinical validation.

## Ordered milestones

| Milestone | Deliverable | Completion evidence |
| --- | --- | --- |
| 1. Recoverable runtime | Fix stop propagation to active tools; recover abandoned leases; retain checkpoints; fence duplicate execution; clear obsolete previews on resume | Synthetic tests for in-flight cancellation, lease recovery, owner isolation and one-time approval; type/lint checks |
| 2. Chat task lifecycle | Reuse the runtime in chat with explicit task kind, plan, tool activity, partial failures, cancellation and final outcome | A public-evidence question completes in chat; refresh restores the task; provider/tool failure never appears as success |
| 3. Context and evidence | Explicitly selected history, provenance, relevant public-source retrieval, source cards and clear missing/conflicting context | Synthetic history and public-source fixtures; cross-owner denial; unsupported citations rejected; unavailable evidence disclosed |
| 4. Approved actions | Start with a visit-preparation draft and confirmed follow-up task; preview exact payload; expiry, idempotency, permission recheck and verified receipt | Approve/reject/edit/retry scenarios; no duplicate writes; revoked access blocks execution; receipt matches persisted result |
| 5. Account and reports integration | Review the existing platform backend; sign-in/recovery, consent, report review, confirmed records, account deletion/export | Synthetic upload → review → confirmed record → agent answer; account isolation; deletion and recovery checked against a deployed staging service |
| 6. Release evaluation | Held-out task evaluations, Hinglish cases, prompt injection, failure recovery, accessibility, latency/cost metrics and deployment checks | Versioned evaluation report; staging end-to-end run; release gates and remaining limitations documented |
| 7. Pilot and expansion | Small supported-user pilot, then Android parity, reminders or additional authorized connectors | User task-completion feedback, operational ownership, provider/integration prerequisites and appropriate domain review |

## First implementation slice

Milestone 1 begins now. The existing Stop endpoint updates database state, but an
already-running read can continue until it returns or times out. Add an ownership
monitor to abort the active run when another request stops/deletes/replaces it.
Database version checks remain the authority for writes. Also align missing-lease
resume behavior with the UI and discard the prior approval preview when resuming.

Saved jobs remain manually resumed, request-driven jobs. This slice does not add
a scheduled worker or promise execution after a hosting process shuts down.
The cancellation monitor runs once per second while execution is active.

Local implementation checkpoint: stop propagation, missing-lease recovery and
obsolete-preview clearing are implemented. Chat can run the same public-evidence
task, restore a saved job, and keep a failed read from looking like success.

Milestone 3 has a first local slice: a synthetic health-record plugin. The agent
reads one selected fixture, keeps disagreeing values, lists missing fields, and
returns no facts when the access key does not match that fixture. Record text is
not used as the public search query. This is not account-owned history.

These checks use synthetic sources and local PGlite; live PostgreSQL, provider and
deployed hosting behavior remain release checks.

## Working order and release gate

Implement one vertical slice at a time, run the relevant synthetic tests, then
check TypeScript and lint. Update this plan with actual results. Before shipping,
run the full applicable suites and validate a staging journey using synthetic data.
Model-backed and live-source checks require configured providers; record those
separately from deterministic local tests. Do not label an untested provider path
as complete.

Account recovery, deployed storage/worker configuration, provider terms, access to
real records and domain review are tracked dependencies. They do not block local
runtime and chat implementation. Production publication is a separate step from
implementing and checking the code.
