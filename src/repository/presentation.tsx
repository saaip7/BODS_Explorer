import { createContext, useContext } from 'react';
import type { CheckResult, Issue, Location } from './checks.ts';
import { verdicts } from './checks.ts';

export interface FocusRequest extends Location { sequence: number }
interface Presentation {
  result?: CheckResult;
  focus?: FocusRequest;
  openRecord: (key: string) => void;
}
export const ReferencePresentation = createContext<Presentation | null>(null);
export const useReference = () => useContext(ReferencePresentation);

export function priority(issues: readonly Issue[] | undefined) {
  return verdicts.find(status => issues?.some(issue => issue.status === status));
}
export function ReferenceIndicator({ id, field }: { id: string; field?: number }) {
  const issues = useReference()?.result?.byObject.get(id);
  const relevant = field === undefined ? issues : issues?.filter(issue => issue.location.field === field);
  const status = priority(relevant);
  return status ? <span className="reference-indicator" data-verdict={status} title={`Reference checks · ${status}`}>{status}</span> : null;
}
export function CatalogSchemaNote({ id }: { id: string }) {
  const presentation = useReference();
  const overlay = presentation?.result?.overlays.get(id);
  if (!presentation || !overlay) return null;
  return <p className="reference-provenance">
    <button className="inline-link" onClick={() => presentation.openRecord(overlay.record)}>Catalog reference</button>
    {' · '}{overlay.provenance} · Read-only
  </p>;
}

export function InspectRegisteredDefinition({ id }: { id: string }) {
  const presentation = useReference();
  const record = presentation?.result?.byObject.get(id)?.find(issue =>
    issue.location.child === id && issue.status === 'matched' && issue.record && /^(Table|File format) · /.test(issue.title))?.record;
  if (!presentation || !record) return null;
  return <button className="inline-link" onClick={() => presentation.openRecord(record)}>Inspect registered definition</button>;
}
