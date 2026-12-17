// Legacy lead imports stored registry keys in a source label. Extract only
// those typed identifiers and leave the full notes in the private workspace.
export function researchKeys(lead: { ein?: unknown; evidence?: unknown; notes?: unknown }) {
  const notes = typeof lead.notes === 'string' ? lead.notes : '';
  const ein = typeof lead.ein === 'string' && lead.ein ? lead.ein : /(?:^| · )EIN (\d{2}-?\d{7})\b/.exec(notes)?.[1];
  const filing = Array.isArray(lead.evidence) ? lead.evidence.find(e => typeof e?.url === 'string' &&
    e.url.startsWith('https://data.colorado.gov/resource/7jm9-f28m.json?documentid=')) : undefined;
  const documentId: string | undefined = filing?.url.match(/documentid=(\d{11})\b/)?.[1] ??
    /(?:^| · )CO filing (\d{11})\b/.exec(notes)?.[1];
  return {ein, documentId};
}
