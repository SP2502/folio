import { createContext, memo, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import remarkMath from "remark-math";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { copyText } from "./clipboard";
import rehypeKatex from "rehype-katex";
import { normalizeMathDelimiters } from "./chatMath";
import { evidencePreview, evidenceSource, sourcesByPage } from "./lib/ai-context/evidence";
import type { EvidenceReference } from "./lib/ai-context/planner";
import { Icon } from "./icons";
import "katex/dist/katex.min.css";

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  url?: string;
  data?: { hProperties: { "data-folio-page": string; "data-folio-sources"?: string } };
}

const PageReferences = createContext<{ sources?: EvidenceReference[]; pages: number; onPage: (page: number) => void; onSource?: (source: EvidenceReference, origin: HTMLButtonElement) => void } | null>(null);

function Citation({ sources, onSource }: { sources: EvidenceReference[]; onSource: (source: EvidenceReference, origin: HTMLButtonElement) => void }) {
  const id = useId();
  const popover = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groups = sourcesByPage(sources);
  const first = groups[0][0];
  const last = groups[groups.length - 1][0];
  const source = sources[0];
  const label = groups.length === 1 ? "p. " + first : last - first + 1 === groups.length
    ? "pp. " + first + "–" + last : groups.length + " cited pages";
  if (sources.length === 1) return (
    <span className="ai-citation-group">
      <button type="button" className="page-ref ai-citation" onClick={event => onSource(source, event.currentTarget)}
        aria-label={"[" + source.id + " · p. " + first + "]"} aria-describedby={source.text ? id : undefined}>{label}</button>
      {source.text && (
        <span id={id} role="tooltip" className="ai-citation-preview">
          <strong>Page {first}</strong>
          <span>{evidencePreview(source.text, 170)}</span>
          <small>View supporting passage</small>
        </span>
      )}
    </span>
  );

  return (
    <span className="ai-citation-group">
      <button type="button" ref={trigger} className="page-ref ai-citation" popoverTarget={id}
        aria-label={groups.length > 1 ? "Citations on " + groups.length + " pages" : sources.length + " passages on page " + first}>
        {label}
      </button>
      <span id={id} ref={popover} className="ai-citation-pages" popover="auto" role="group" aria-label="Cited passages">
        {groups.map(([page, items]) => (
          <span key={page} className="ai-citation-page">
            <strong>Page {page}</strong>
            {items.map((item, index) => (
              <button type="button" key={item.id} onClick={() => { popover.current?.hidePopover(); if (trigger.current) onSource(item, trigger.current); }}>
                <span>{item.text ? evidencePreview(item.text, 105) : "View passage " + (index + 1)}</span>
                <Icon name="chevronRight" size={13} />
              </button>
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const code = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState("");
  return (
    <div className="ai-code-block">
      <div className="ai-code-actions">
        <button type="button" className="link small" aria-label="Copy code" title="Copy code"
          onClick={async () => setStatus(await copyText(code.current?.textContent ?? "") ? "Copied" : "Copy failed")}>
          <Icon name={status === "Copied" ? "check" : "copy"} size={13} /><span role="status">{status}</span>
        </button>
      </div>
      <pre ref={code} tabIndex={0}>{children}</pre>
    </div>
  );
}

function PageReference({ node, children }: ExtraProps & { children?: ReactNode }) {
  const references = useContext(PageReferences);
  if (!references) return <>{children}</>;
  const { sources, pages, onPage, onSource } = references;
  const page = Number(node?.properties["data-folio-page"]);
  if (sources === undefined && Number.isSafeInteger(page) && page > 0 && page <= pages) {
    return <button type="button" className="page-ref ai-citation" onClick={() => onPage(page)} title={`Go to page ${page} (unverified reference)`}>{children}</button>;
  }
  const ids = node?.properties["data-folio-sources"];
  if (sources && typeof ids === "string") {
    const cited = ids.split(" ").map(id => evidenceSource(sources, id, pages)).filter(source => source !== undefined);
    if (cited.length) return <Citation sources={cited} onSource={onSource ?? (source => onPage(source.page))} />;
  }
  return <>{children}</>;
}

// Transform only prose text, so page references never alter code, maths or links.
function remarkPageReferences({ sources, pages }: { sources?: EvidenceReference[]; pages: number }) {
  return (tree: MarkdownNode) => {
    const visit = (node: MarkdownNode) => {
      if (!node.children || ["link", "linkReference", "code", "inlineCode", "math", "inlineMath"].includes(node.type)) return;
      node.children = node.children.flatMap((child) => {
        if (child.type !== "text" || !child.value) { visit(child); return [child]; }
        const text = child.value;
        const parts: MarkdownNode[] = [];
        const pattern = sources === undefined ? /\((?:p|pp|page|pages)\.?\s*(\d+)(?:[–-]\d+)?\)/gi : /\[(S\d{1,3})\]/g;
        let last = 0;
        let group: { start: number; end: number; page: number; ids: Set<string> } | undefined;
        const flush = () => {
          if (!group) return;
          const { start, end, page, ids } = group;
          if (start > last) parts.push({ type: "text", value: text.slice(last, start) });
          parts.push({ type: "link", url: `#folio-page-${page}`, data: { hProperties: {
            "data-folio-page": String(page), ...(ids.size ? { "data-folio-sources": [...ids].join(" ") } : {}),
          } }, children: [{ type: "text", value: text.slice(start, end) }] });
          last = end;
          group = undefined;
        };
        for (const match of text.matchAll(pattern)) {
          const source = sources && evidenceSource(sources, match[1], pages);
          const page = source?.page ?? (sources === undefined ? Number(match[1]) : 0);
          if (!Number.isSafeInteger(page) || page < 1 || page > pages) { flush(); continue; }
          const end = match.index + match[0].length;
          if (group && source && /^\s*[,;]?\s*$/.test(text.slice(group.end, match.index))) {
            group.end = end;
            group.ids.add(source.id);
          } else {
            flush();
            group = { start: match.index, end, page, ids: new Set(source ? [source.id] : []) };
          }
        }
        flush();
        if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
        return parts;
      });
    };
    visit(tree);
  };
}

export const AiMarkdown = memo(function AiMarkdown({ text, onPage, onSource, sources, pages = Number.MAX_SAFE_INTEGER }: {
  text: string; onPage: (n: number) => void; onSource?: (source: EvidenceReference, origin: HTMLButtonElement) => void; sources?: EvidenceReference[]; pages?: number;
}) {
  return (
    <PageReferences.Provider value={{ sources, pages, onPage, onSource }}>
      <ReactMarkdown
        skipHtml
        disallowedElements={["img"]}
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }], [remarkPageReferences, { sources, pages }], remarkBreaks]}
        rehypePlugins={[[rehypeKatex, { trust: false, strict: "ignore", maxExpand: 1000, maxSize: 20 }]]}
        components={{
          a: PageReference,
          pre: CodeBlock,
          table: ({ children }) => <div className="ai-table-scroll" role="region" aria-label="Table" tabIndex={0}><table>{children}</table></div>,
        }}
      >
        {normalizeMathDelimiters(text)}
      </ReactMarkdown>
    </PageReferences.Provider>
  );
});
