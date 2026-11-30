const word = /[\p{L}\p{M}\p{N}]/u;
const whitespace = /\s/u;

export function findSourceRange(layer: HTMLElement, excerpt: string) {
  let needle = "";
  const excerptSpaces = new Set<number>();
  for (const character of excerpt.normalize("NFKC").trim()) {
    if (whitespace.test(character)) excerptSpaces.add(needle.length);
    else needle += character;
  }
  if (needle.length < 12) return null;

  let text = "";
  const spaces = new Set<number>();
  const spanBreaks = new Set<number>();
  const points: { node: Text; start: number; end: number }[] = [];
  const walker = layer.ownerDocument.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (text) spanBreaks.add(text.length);
    if (node.parentElement?.previousElementSibling?.tagName === "BR") spaces.add(text.length);
    for (const part of node.data.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
      const chunk = part[0].normalize("NFKC");
      for (let i = 0; i < chunk.length; i++) {
        if (whitespace.test(chunk[i])) spaces.add(text.length);
        else {
          text += chunk[i];
          points.push({ node, start: part.index, end: part.index + part[0].length });
        }
      }
    }
  }

  let match = -1;
  for (let start = text.indexOf(needle); start >= 0; start = text.indexOf(needle, start + 1)) {
    const end = start + needle.length;
    if ((start && word.test(text[start - 1]) && word.test(text[start]) && !spaces.has(start) && !spanBreaks.has(start))
      || (end < text.length && word.test(text[end - 1]) && word.test(text[end]) && !spaces.has(end) && !spanBreaks.has(end))) continue;
    // Extraction can infer a space between separate PDF text spans. Within a
    // span, require the exact word spacing as well as the original characters.
    let exact = true;
    for (let i = 1; i < needle.length; i++) {
      const gap = start + i;
      if (spaces.has(gap) ? !excerptSpaces.has(i) : excerptSpaces.has(i) && !spanBreaks.has(gap)) {
        exact = false;
        break;
      }
    }
    if (!exact) continue;
    if (match >= 0) return null;
    match = start;
  }

  if (match < 0) return null;
  const first = points[match];
  const last = points[match + needle.length - 1];
  const range = layer.ownerDocument.createRange();
  range.setStart(first.node, first.start);
  range.setEnd(last.node, last.end);
  return range;
}
