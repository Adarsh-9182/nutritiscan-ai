import type { AgentSource } from "@/lib/agent-runtime/contracts";
import { studyFields, studyLabels, studyScopeText, type StudyScope } from "@/lib/research/study-context";

type Props = {
  scope: StudyScope;
  onEdit: (scope: StudyScope) => void;
  records: AgentSource[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  disabled: boolean;
};

export function ResearchStudyContext({ scope, onEdit, records, selected, onSelect, disabled }: Props) {
  return <details className="mb-2 rounded-xl border border-[var(--border)] px-3 py-2 text-xs">
    <summary className="cursor-pointer font-medium">Study context{scope.disease?.trim() && <span className="ml-2 break-words text-[var(--text-muted)]">{scope.disease}</span>}{selected.length > 0 && <span className="ml-2">· {selected.length} selected</span>}</summary>
    <fieldset disabled={disabled} className="mt-2 max-h-[28svh] space-y-3 overflow-y-auto pb-2">
      <p className="leading-5 text-[var(--text-muted)]">Use public study details. These fields guide searches and go to the model with each question in this conversation. Edit them when the study changes.</p>
      <div className="grid gap-3 sm:grid-cols-2">{studyFields.map((key) => <label className="block" key={key}>{studyLabels[key]}
        <input className="mt-1 block w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-base" value={scope[key] ?? ""} maxLength={180} onChange={(event) => onEdit({ ...scope, [key]: event.target.value })} />
      </label>)}</div>
      {studyScopeText(scope) && <button type="button" className="underline" onClick={() => onEdit({})}>Clear study fields</button>}
      {records.length > 0 && <fieldset className="space-y-2"><legend className="mb-1 font-medium">Retrieve earlier included records for this question (up to six)</legend>
        {records.map((source) => <label key={source.id} className="flex items-start gap-2 break-words"><input type="checkbox"
          checked={selected.includes(source.id)} disabled={!selected.includes(source.id) && selected.length >= 6}
          onChange={(event) => onSelect(event.target.checked ? [...selected, source.id] : selected.filter((id) => id !== source.id))} />
          <span>{source.title} · {source.id}</span></label>)}
      </fieldset>}
    </fieldset>
  </details>;
}
