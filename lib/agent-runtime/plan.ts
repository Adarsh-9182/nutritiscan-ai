import { PLUGINS, type RunRequest } from "./contracts";

export function planResearch(request: RunRequest) {
  const allowed = request.agent.plugins.filter((id) => id !== "artifact" && id !== "history");
  const primary = /\b(trials?|registered|recruiting|nct\d*|registry)\b/i.test(request.task) ? "trials"
    : /\b(papers?|literature|reviews?|evidence|publications?)\b/i.test(request.task) ? "pubmed" : "library";
  const readers = [...allowed].sort((a, b) => Number(b === primary) - Number(a === primary));
  const history = request.agent.plugins.includes("history");
  return {
    readers,
    stages: [
      ...(history ? ["Read the selected synthetic health record"] : []),
      ...readers.map((id) => `Read ${PLUGINS.find((plugin) => plugin.id === id)!.name}`),
      "Retry one empty or unavailable public source if time permits",
      "Prepare a source-linked research brief", "Check claim support against retrieved excerpts", "Validate references and prepare the approval preview", "Wait for your approval to download",
    ],
  };
}
