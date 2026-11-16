import { cookies } from "next/headers";
import { z } from "zod";
import { database } from "@/lib/workspace/database";
import { digest, token } from "@/lib/workspace/crypto";
import { ApiError } from "@/lib/workspace/service";
import { checkRate, clientKey, readJsonCapped, tooManyRequests } from "@/lib/http/guard";
import { RunRequestSchema } from "@/lib/agent-runtime/contracts";
import { AgentJobs } from "@/lib/agent-runtime/jobs";
import { matchesOrigin } from "@/lib/agent-runtime/origin";

export const runtime = "nodejs";
export const maxDuration = 60;
const COOKIE = "ns_agent_owner";
const Actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), request: RunRequestSchema }).strict(),
  ...(["resume", "stop", "reject", "delete"] as const).map((action) => z.object({ action: z.literal(action), id: z.string().uuid() }).strict()),
  z.object({ action: z.literal("approve"), id: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);
async function service(create = false) {
  const jar = await cookies();
  let owner = jar.get(COOKIE)?.value;
  if (!owner || !/^[a-zA-Z0-9_-]{43}$/.test(owner)) {
    if (!create) return null;
    owner = token();
    jar.set(COOKIE, owner, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/agents/jobs", maxAge: 7 * 86400 });
  }
  if (create) jar.set(COOKIE, owner, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/agents/jobs", maxAge: 7 * 86400 });
  return new AgentJobs(await database(), digest(owner));
}
function failure(error: unknown) {
  return Response.json({ error: error instanceof ApiError ? error.message : "Saved job storage is unavailable. Your ordinary research runs remain available." }, { status: error instanceof ApiError ? error.status : 503, headers: { "Cache-Control": "no-store" } });
}
export async function GET() {
  try { return Response.json({ jobs: await (await service())?.list() ?? [] }, { headers: { "Cache-Control": "no-store" } }); } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  if (!matchesOrigin(request) || request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "Open Agent Studio on this site." }, { status: 403 });
  const rate = checkRate(`agent-jobs:${clientKey(request)}`, 30, 60_000);
  if (!rate.ok) return tooManyRequests(rate.retryAfter, "Please wait before another job action.");
  const body = await readJsonCapped(request, 8192);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });
  const parsed = Actions.safeParse(body.value);
  if (!parsed.success) return Response.json({ error: "Invalid saved job action." }, { status: 400 });
  if (["create", "resume"].includes(parsed.data.action)) {
    const execution = checkRate(`agent-run:${clientKey(request)}`, 6, 60_000);
    if (!execution.ok) return tooManyRequests(execution.retryAfter, "Agent run limit reached. Please wait before starting or resuming another job.");
  }
  try {
    const action = parsed.data;
    const jobs = await service(action.action === "create");
    if (!jobs) throw new ApiError(404, "This browser has no saved jobs.");
    if (action.action === "create") return Response.json({ job: await jobs.create(action.request) }, { status: 201, headers: { "Cache-Control": "no-store" } });
    if (action.action === "delete") { await jobs.remove(action.id); return Response.json({ deleted: true }); }
    const job = action.action === "resume" ? await jobs.execute(action.id) : action.action === "stop" ? await jobs.stop(action.id) : action.action === "approve" ? await jobs.approve(action.id, action.sha256) : await jobs.reject(action.id);
    return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}
