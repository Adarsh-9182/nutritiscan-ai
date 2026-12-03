// Check a local build or the public release using real public records and an isolated browser profile.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const require = createRequire(new URL("../desktop/package.json", import.meta.url));
const { chromium } = require("playwright-core");
const origin = new URL(process.env.RESEARCH_BROWSER_URL ?? "http://127.0.0.1:3028");
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname) || origin.origin === "https://www.nutritiscan.com");
const referenceIds = ["pubmed:35657320", "pubmed:40055522"];
const disease = "Stage II colon cancer";
const outcome = "Recurrence-free survival";
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 950 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(65_000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const studyDetails = page.locator("summary").filter({ hasText: /^Study context(?! used)/ }).first();
  async function ask(message) {
    const started = page.waitForRequest((r) => r.url().endsWith("/api/research/chat") && r.method() === "POST");
    await page.getByLabel("Research message", { exact: true }).fill(message);
    await button("Send research message").click();
    const sent = await started;
    // The UI consumes the NDJSON stream. Inspect its persisted terminal state, including failures.
    const completed = await page.waitForFunction((question) => {
      const saved = JSON.parse(localStorage.getItem("ns-research-chat-v1") ?? "null");
      const turn = saved?.threads.find((t) => t.id === saved.activeId)?.turns.at(-1);
      return turn?.request.message === question && turn.phase !== "working" ? turn : false;
    }, message);
    const turn = await completed.jsonValue();
    assert.equal(turn.phase, "done", turn.error);
    const reply = turn.reply;
    if (process.env.RESEARCH_REQUIRE_MODEL === "1") assert.equal(reply.status, "model-assisted", JSON.stringify(reply.diagnostics));
    return { request: sent.postDataJSON(), reply };
  }

  await page.goto(new URL("/research", origin).href);
  await studyDetails.click();
  await page.getByLabel("Disease or subtype").fill(disease);
  await page.getByLabel("Study population").fill("Adults after resection");
  await page.getByLabel("Outcome and follow-up").fill(outcome);
  await studyDetails.click();
  const settings = page.locator("summary").filter({ hasText: "Research settings" });
  await settings.click();
  // Exact records assess contextual reuse independently of search engine ranking.
  await page.getByLabel("Public search terms").fill("35657320[uid] OR 40055522[uid]");
  await page.getByLabel("ClinicalTrials.gov", { exact: true }).uncheck();
  await settings.click();
  const first = await ask("Which publications report outcomes from the randomized DYNAMIC trial?");
  const papers = referenceIds.map((id) => {
    const paper = first.reply.sources.find((source) => source.id === id);
    assert.ok(paper, `Missing public reference ${id}`);
    return paper;
  });
  await page.locator("summary").filter({ hasText: /^Review sources/ }).first().click();
  for (const paper of papers) {
    await page.getByRole("article", { name: `Source decision: ${paper.title}`, exact: true }).getByRole("button", { name: "Include", exact: true }).click();
  }

  await page.reload();
  await studyDetails.click();
  assert.equal(await page.getByLabel("Disease or subtype").inputValue(), disease);
  for (const paper of papers) await page.getByRole("checkbox", { name: `${paper.title} · ${paper.id}`, exact: true }).check();
  await studyDetails.click();
  await settings.click();
  await page.getByLabel("Public search terms").fill("");
  await settings.click();
  const follow = await ask("How long were the participants followed, and which outcome was measured?");
  assert.deepEqual(follow.request.selectedRecordIds.toSorted(), referenceIds.toSorted());
  assert.equal(follow.request.studyScope.outcome, outcome);
  assert.equal(follow.request.searchMode, "auto");
  assert.deepEqual(follow.reply.missingSelectedIds, []);
  for (const id of referenceIds) assert.ok(follow.reply.sources.some((record) => record.id === id));

  await page.locator("summary").filter({ hasText: /^Review sources/ }).last().click();
  const lastReview = page.getByRole("region", { name: "Researcher source review" }).last();
  for (const paper of papers) {
    await lastReview.getByRole("article", { name: `Source decision: ${paper.title}`, exact: true }).getByRole("button", { name: "Include", exact: true }).click();
  }
  const buildBrief = page.waitForResponse((r) => r.url().endsWith("/api/research/brief"));
  await button("Build evidence brief").last().click();
  const briefResponse = await buildBrief;
  assert.equal(briefResponse.status(), 200);
  const brief = await briefResponse.json();
  assert.equal(brief.studyScope.disease, disease);
  assert.deepEqual(brief.missingIds, []);
  assert.deepEqual(brief.selectedIds.toSorted(), referenceIds.toSorted());
  const protocol = page.getByRole("region", { name: "Study protocol workspace" }).last();
  await protocol.getByRole("button", { name: "Create protocol draft" }).click();
  assert.equal(await protocol.getByLabel("Outcomes and measurement timing", { exact: true }).inputValue(), outcome);
  assert.equal(await protocol.getByLabel("Sample size rationale", { exact: true }).inputValue(), "");
  const downloading = page.waitForEvent("download");
  await protocol.getByRole("button", { name: "Export protocol TXT" }).click();
  const exported = await readFile(await (await downloading).path(), "utf8");
  for (const paper of papers) assert.ok(exported.includes(paper.url));
  assert.ok(exported.includes(disease) && exported.includes(outcome) && exported.includes("NOT PROVIDED"));
  await button("New research conversation").click();
  await studyDetails.click();
  assert.equal(await page.getByLabel("Disease or subtype").inputValue(), "");
  assert.equal(await page.getByRole("checkbox", { name: /pubmed:/ }).count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ initial: first.reply.status, followUp: follow.reply.status, selected: referenceIds,
    briefModels: brief.models, briefRows: brief.rows.length, queries: follow.reply.searches, protocolExport: "verified", newConversation: "isolated" }, null, 2));
} finally {
  await browser.close();
}
