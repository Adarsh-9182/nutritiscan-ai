# NutritiScan disease research roadmap

**Product goal.** Give a medical-school investigator a reproducible way to move from a disease question to a source-checked comparison, a falsifiable hypothesis and an editable study protocol. The first software release covers the public-evidence workflow in the web Research workspace. A medical school's evaluation and studies in people are separate milestones.

## First research question

A gastrointestinal oncology team wants to understand what the DYNAMIC trial measured after resection of stage II colon cancer. The original publication and the later five-year follow-up refer to the same randomized trial. A researcher should be able to include both, ask what changed with longer follow-up, distinguish recurrence from overall survival, and identify what the abstracts leave unresolved. Counting the two papers as two independent trials would be a substantive error. [Original DYNAMIC study](https://pubmed.ncbi.nlm.nih.gov/35657320/) · [Five-year report](https://pubmed.ncbi.nlm.nih.gov/40055522/)

This is a test of evidence handling. A study team would need its own scientific question, population, intervention, comparator, outcome and follow-up before deciding whether a new study is warranted. [Cochrane Handbook, collecting data](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-05)

## Researcher workflow available in this build

1. Open **Research → Study context**. Enter public information about the disease or subtype, population, exposure, comparator and endpoint. Each submitted question saves its own copy. The editable fields belong to that conversation.
2. Ask an evidence question. Automatic planning receives the current scope and earlier questions. When a model is unavailable, a bounded keyword search can broaden to the specified disease and exposure. A manual search runs the investigator's terms. Inspect the executed queries, coverage and source records.
3. Include the relevant records. For a follow-up, select up to six earlier included records in Study context. Only their public identifiers are carried as source inputs. The server retrieves the records again, combines them with search results and reports unavailable IDs. Earlier model answers supply conversation context. A current source passage is required to support a new finding.
4. Build an evidence brief from included records. Compare population, design, sample size, intervention, comparator, endpoint, follow-up, reported results, harms and limitations. Cells can contain a checked quotation or a reason extraction was unavailable or withheld. Trial registry descriptions can supply planned endpoints. Observed results and harms require paper evidence. The researcher inspects the original study for omissions, bias and applicability.
5. Choose **Develop hypotheses** for a proposed explanation, a competing explanation, a prediction and a way to falsify it. Choose **Plan a study** for a proposed design. Source review applies to the starting findings. The investigator and statistician decide whether a proposal merits further work.
6. Create a protocol from the included records. Its initial population, exposure, comparator and outcomes come from the scope saved with the originating question. Specify missing methods, power assumptions, analysis and ethics details. Export the protocol and bibliography. Reload the project or restore a backup to continue.

Web retrieval covers bounded PubMed abstracts/metadata and ClinicalTrials.gov registry descriptions. Source counts describe what this run retrieved. They do not measure search recall. The separate Mac preview supports local paper reading, descriptive dataset analysis and saved analysis receipts. Shared team editing, trial execution and outcome tracking belong to later stages.

## Verification on 3 December 2026

The deployed follow-up benchmark kept the original topic of time-restricted eating when asked to focus on women. It retrieved six PubMed records and returned a cited answer. In one finding it attributed changes to the intervention. The cited study followed a single cohort through baseline and an intervention period, with 15 participants completing the study. That design supports reporting what changed over time. It leaves competing explanations for the change. The local release adds a regression for explicit causal attribution, checks for quoted comparative design evidence and gives the claim reviewer the requested study scope. Expert assessment of the release is pending. [Cited study](https://pubmed.ncbi.nlm.nih.gov/33849562/)

The local browser exercise retrieved the two DYNAMIC publications again during a follow-up, built a two-record brief, downloaded a protocol with both references, and verified project isolation after starting a new conversation. The local research model was unconfigured, so this exercise verified source retrieval, persistence, export and the unavailable-model behavior. A credentialed run of the changed model workflow is a separate release check.

## Milestones and evidence required

The sequence below proposes owners and acceptance criteria. The timing of a clinical study depends on the indication, institution, regulatory pathway and follow-up.

| Stage | Owner and work | Evidence to advance |
| --- | --- | --- |
| 1. Public-evidence software | Engineering builds scoped search, follow-ups, selected-record retrieval, paper/registry comparison, protocol and export. | From a clean browser, complete the worked case, reopen it, export its protocol and start a second investigation. Verify that the second investigation starts empty and a missing source is labelled. Run regression tests and distinguish source-only from model-assisted results. |
| 2. Scientific evaluation | An oncologist, a medical librarian and a biostatistician agree on questions and adjudication rules before viewing outputs. Include human/preclinical mismatches, contradictory results, duplicate reports, missing harms and negative retrieval cases. | Lock an independent reference set and its search dates. Score every factual claim against its cited passage. Evaluate automatic discovery separately from cases with an investigator-supplied PMID. Record misses, false positives, scope drift and disagreement. |
| 3. Supervised medical-school pilot | A principal investigator selects one research decision. Researchers prepare evidence briefs with and without the tool on comparable questions. Reviewers blinded to authorship adjudicate the work. | Compare time to a usable brief, manual corrections and investigator decisions. Publish denominators, disagreements and uncertainty. Resolve every material safety or interpretation error before expanding the pilot. |
| 4. Replication with public or approved data | A computational biologist and statistician select a suitable dataset and a separate replication cohort. Record licences, eligibility, assay, units, covariates and missingness. | Version inputs, analysis code and environment. Prespecify endpoints and sensitivity analyses. Produce a reproducible result with uncertainty and a record of null or contradictory findings. Record where data or permissions prevent replication. |
| 5. Multi-investigator workspace | Engineering and the institution design project roles, revision-level reviews, audit logs, conflict resolution, deletion/retention, data agreements and restore testing around the pilot workflow. | Verify reviewer identity and exact revision, permission isolation and recovery on an institutional test project. Re-run the scientific benchmark after retrieval or model changes. Obtain institutional agreement before bringing participant data into scope. |
| 6. Independent research and translation | The study team independently evaluates the candidate explanation, feasibility and alternatives. For a human study, the institution handles applicable review, consent, registration, monitoring and analysis. | A reproducible protocol and independent evidence justify the next study. The study reports benefits, harms and uncertainty. A therapeutic claim requires appropriate clinical evidence and follow-up. [NCI clinical-trial phases](https://www.cancer.gov/research/participate/clinical-trials/how-trials-work) |

## Proposed first pilot

Start with 20 held-out research questions and two independent reviewers per question, with a third reviewer resolving disagreements. This is a feasibility sample. The school should set clinical importance and stopping criteria before recruiting reviewers.

| Measure | How to score it |
| --- | --- |
| Retrieval | For a fixed source/time budget, count eligible reference studies found divided by eligible reference studies. Record timeouts, missed studies and duplicate publications. Report this only for automatic searches without supplied records. |
| Claim support | For every factual clause, inspect the cited passage and its context. Mark supported, overstated, contradicted or unverifiable. Count withheld claims and unavailable drafts separately. |
| Context continuity | Repeat a short follow-up after four or more turns, edit a cohort, retry, reload, and start a new project. Compare the actual request, sources and protocol against the investigator's intended population and endpoint. |
| Scientific judgment | Score inappropriate population transfer, surrogate-to-survival claims, causal overstatement, conflated study reports and unreported harms. Review both the draft and the underlying sources. |
| Practical value | Compare preparation and correction time, proportion of completed briefs, and whether the investigator changed a proposed population, comparison or endpoint. Record the decision and rationale. |

Proposed pilot gates are **zero invented references, zero material unsupported treatment or cure claims, and zero cross-project disclosure** across the adjudicated cases. A single such error pauses use while the team investigates and repeats the affected cases. Retrieval and time targets should be set with the medical librarian using the team's manual baseline. Passing a small pilot warrants a larger evaluation.

## Reproduce the software checks

Run from the repository root with the web dependencies installed. The browser checks also use the Playwright dependency from the desktop package and its Chromium browser.

```sh
npm run verify
npm run start -- -H 127.0.0.1 -p 3028
```

In a second terminal, run the two browser checks against that server.

```sh
RESEARCH_BROWSER_URL=http://127.0.0.1:3028 npm run test:study-browser
RESEARCH_BROWSER_URL=http://127.0.0.1:3028 npm run test:disease-browser
```

The study-planning check uses labelled fixtures to exercise browser state, exports and failure handling. The disease check uses real public records, exact IDs in its initial search and automatic planning on follow-up. It tests record continuity independently of search recall. It prints whether each run produced a model-assisted draft or sources only. When the local server has a configured research provider, require a model-assisted result explicitly.

```sh
RESEARCH_REQUIRE_MODEL=1 RESEARCH_BROWSER_URL=http://127.0.0.1:3028 npm run test:disease-browser
RESEARCH_CASE=colon-cancer-context RESEARCH_EVAL_URL=http://127.0.0.1:3028 npm run eval:research
```

The live evaluation saves the answer, reference URLs and questions for a domain reviewer. Human reviewers must still check whether each finding accurately describes its population, study design, endpoint and time horizon.
