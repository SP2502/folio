import type { EvidenceReference } from "./planner";
import { terms } from "./search";

export function evidenceSource(sources: readonly EvidenceReference[], id: string, pages: number) {
  if (!/^S(?:[1-9]|1\d|2[0-4])$/.test(id)) return undefined;
  const matches = sources.filter(source => source?.id === id);
  if (matches.length !== 1) return undefined;
  const [source] = matches;
  if (!Number.isSafeInteger(source.page) || source.page < 1 || source.page > pages) return undefined;
  return source;
}

export function availableEvidence(sources: readonly EvidenceReference[], pages: number) {
  return sources.filter(source => source && evidenceSource(sources, source.id, pages) === source);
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

// Preview normalization is display-only. PDF matching and copying use the saved excerpt.
export function evidencePreview(text: string | undefined, limit = 240, question = "") {
  if (!text) return "";
  const compact = text.trim().replace(/\s+/gu, " ");
  if (compact.length <= limit) return compact;

  const query = new Set([...terms(question)].filter(term => term.length > 2 && !term.startsWith("~")));
  let start = 0;
  let best = 0;
  if (query.size) {
    for (const segment of compact.matchAll(/[^.!?。！？]+(?:[.!?。！？]+|$)/gu)) {
      const matches = new Set([...terms(segment[0])].filter(term => query.has(term))).size;
      if (matches <= best) continue;
      best = matches;
      start = segment.index;
    }
  }

  const excerpt = compact.slice(start).trimStart();
  const end = excerpt.lastIndexOf(" ", limit);
  const length = excerpt.length <= limit ? excerpt.length : end >= limit * .7 ? end : limit;
  return (start ? "…" : "") + excerpt.slice(0, length) + (length < excerpt.length ? "…" : "");
}
