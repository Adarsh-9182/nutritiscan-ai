# NutritiScan

NutritiScan is a chat-first, agentic AI health agent for a person managing their health. The chat is the main interface; a bounded agent uses permissioned plugins/tools, source-linked history, and user-approved actions to help with supported health tasks. It verifies completed actions and hands off when a task exceeds its safe scope. History organization is a core capability, not the whole product. The proposed target design is in [PRODUCT_SYSTEM_DESIGN.md](docs/PRODUCT_SYSTEM_DESIGN.md).

The product is educational early access for adults 18+. It is not a diagnosis, prescription, emergency service or replacement for a clinician. Agent availability depends on the configured model and reference coverage is limited.

Build order and acceptance criteria: [agent end-to-end delivery roadmap](docs/AGENT_DELIVERY_ROADMAP.md).

The active web app is still an educational chat prototype; the agentic workflows, server-backed health history, and user-approved action loop in the system design are target capabilities, not shipped features. A supervised hospital discharge workflow is a possible later extension; its problem research is retained in [the hospital workflow research note](docs/ACTIVE_PRODUCT_STRATEGY.md).

## Start locally

```sh
npm ci
npm run dev
```

Open http://localhost:3000 for the marketing page and choose **Start a conversation**, or open http://localhost:3000/chat directly. Chat history, the optional health profile and meal notes are stored in this browser. Messages and that context are sent to `/api/chat` when you submit a turn.

To enable hosted agent responses, configure `GOOGLE_GENERATIVE_AI_API_KEY` or an AI Gateway credential in the ignored `.env.local`. Without a working model credential, the chat can fall back to its limited demonstration behavior. Review provider data terms before using sensitive information.

## Product surfaces

- `/` — marketing page
- `/chat` — supervisor and specialist-agent conversation
- `/agents` — create reusable research agents, select source plugins, run a bounded research task, review a source-linked brief and approve a verified Markdown download
- `/research` — a full-screen research conversation in the health chat's visual style: public evidence search, source inspection, testable hypothesis drafts, proposed study plans, device-local history, stop/retry and source-inclusive exports
- `/discharge-demo` — two synthetic pending-result cases, including a missed-deadline escalation; fictional event history is saved per case in this browser, with no real records or messages
- `/privacy` and `/terms` — current product notices

The former account workspace, report-management screens, and their APIs have been removed from the active app. Existing database files or hosted records are not erased by this code change. Historical implementation and deployment notes remain under `docs/` for reference.

## Checks

```sh
npm run lint
npx tsc --noEmit
```

Do not commit API keys or real health information.

## Research chat

Open `/research` for the chat-first human-biology research workspace. It reuses
the public-source plugin gateway while keeping research conversations separate
from health memory. Follow-ups carry a bounded selection of the current research
conversation, and the public search query is separately visible and editable.

Configure `GOOGLE_GENERATIVE_AI_API_KEY` on the server to enable model reasoning.
Research uses direct Gemini only: `gemini-3.8-flash`, then `gemini-3.6-flash`, then
`gemini-3.5-flash-lite`. These models have advertised free-tier access; eligibility,
availability and quota depend on your Google project. A paid Google project can
still be billed. Research never falls back to the paid AI Gateway. Free-tier
content may be used for product improvement; use public research data.

Each finding must cite retrieved sources and exact excerpts. A separate model
pass checks source support; unsupported findings are withheld. These checks do
not establish scientific truth, clinical efficacy or hypothesis novelty. Missing
credentials, failed checks and exhausted quotas produce a labelled source
collection rather than an invented AI answer. Local tests use synthetic sources;
a live provider call is not verified by those tests.

This release supports literature-based research, hypothesis drafting and study
planning. It does not execute code, analyze uploaded datasets, conduct lab
experiments, validate disease cures or establish human age reversal. Research
history is device-local (eight conversations, twelve turns each, 1 MB total), not
account-synced or a background execution service. Interrupted runs can be retried
as fresh searches. See [research chat implementation](docs/RESEARCH_CHAT.md).

## Agent Studio

The first complete agent workflow is public-evidence research. Agent definitions
are saved in the browser by an explicit Save action. The server owns a bounded
plan and plugin gateway: selected health-library, PubMed and ClinicalTrials.gov
reads, optional model-assisted synthesis, source-ID validation, artifact hashing,
and a review/approval handoff. Disabled plugins cannot execute. Runs have at most
six execution steps and a 45-second budget, and can be stopped from the UI.
Plans prioritize the source requested by the task. A failed read does not discard
other successful reads; one public source may be retried when time permits.
Synthesis tries up to three configured models within one shared deadline.

If hosted synthesis is unavailable or fails citation-ID or existing health-output checks, the result is
labelled as a source collection. Empty retrieval and interrupted streams do not
produce successful exports. Downloads require explicit approval, a matching
SHA-256 fingerprint, and an unexpired preview. The receipt confirms file
preparation and browser download initiation, not an operating-system save.
Results can be explicitly saved on this device and restored after refresh,
including their original task, tool activity and export receipt. Saved results
are not automatically sent into later runs. Storage is bounded to eight results
and 1 MB; remove older results when full. Approval expiry still applies.
Runs are request-scoped; they are not scheduled background jobs or durable,
resumable server runs. No arbitrary third-party plugin code is loaded.
