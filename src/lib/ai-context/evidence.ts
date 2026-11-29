import type { EvidenceReference } from "./planner";

export function evidenceSource(sources: readonly EvidenceReference[], id: string, pages: number) {
  if (!/^S(?:[1-9]|1\d|2[0-4])$/.test(id)) return undefined;
  return sources.find(source => source?.id === id && Number.isSafeInteger(source.page)
    && source.page > 0 && source.page <= pages);
}

export function sourcesByPage(sources: readonly EvidenceReference[]) {
  const groups = new Map<number, EvidenceReference[]>();
  for (const source of sources) {
    const group = groups.get(source.page);
    if (group) group.push(source);
    else groups.set(source.page, [source]);
  }
  return [...groups].sort(([first], [second]) => first - second);
}
