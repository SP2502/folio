export function findSourceRange(layer: HTMLElement, excerpt: string) {
  const normalize = (str: string) => str.normalize("NFKC").replace(/\s+/gu, " ").trim();
  const needle = normalize(excerpt);
  if (!needle || needle.length < 20) return null;

  const segments: { node: Text; offsets: number[]; start: number; end: number }[] = [];
  let text = "";
  const walker = layer.ownerDocument.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data.trim()) continue;
    if (text && !text.endsWith(" ") && (node.parentElement?.previousElementSibling?.tagName === "BR" || /^\s/u.test(node.data))) text += " ";
    const start = text.length;
    const offsets: number[] = [];
    let offset = 0;
    for (const character of node.data) {
      const part = character.normalize("NFKC");
      for (const item of part) {
        if (/\s/u.test(item)) {
          if (text && !text.endsWith(" ")) { offsets.push(offset); text += " "; }
        } else {
          for (let unit = 0; unit < item.length; unit++) offsets.push(offset);
          text += item;
        }
      }
      offset += character.length;
    }
    segments.push({ node, offsets, start, end: text.length });
  }
  const start = text.indexOf(needle);
  if (start < 0 || text.indexOf(needle, start + 1) >= 0) return null;
  const end = start + needle.length - 1;
  const first = segments.find(segment => start >= segment.start && start < segment.end);
  const last = segments.find(segment => end >= segment.start && end < segment.end);
  if (!first || !last) return null;
  const range = layer.ownerDocument.createRange();
  range.setStart(first.node, first.offsets[start - first.start]);
  const lastOffset = last.offsets[end - last.start];
  const nextOffset = last.offsets.slice(end - last.start + 1).find(offset => offset > lastOffset) ?? last.node.length;
  range.setEnd(last.node, nextOffset);
  return range;
}
