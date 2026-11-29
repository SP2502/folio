import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import { sourcesByPage } from "./lib/ai-context/evidence";
import type { EvidenceReference } from "./lib/ai-context/planner";

export function AiSources({ sources, active, onBrowse, onSource }: {
  sources: EvidenceReference[];
  active?: string;
  onBrowse: () => void;
  onSource: (source: EvidenceReference) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!active || !details.current) return;
    details.current.open = true;
    const source = details.current.querySelector('[data-source-id="' + CSS.escape(active) + '"]');
    const page = source?.closest("details");
    if (page) page.open = true;
  }, [active]);
  return (
    <details ref={details} className="ai-sources">
      <summary onClick={onBrowse}>
        <Icon name="chevronRight" size={14} />
        <span>Supporting sources</span>
        <small>{sources.length} {sources.length === 1 ? "passage" : "passages"}</small>
      </summary>
      <div className="ai-source-pages">
        {sourcesByPage(sources).map(([page, passages], index) => (
          <details className="ai-source-page" key={page} open={index === 0 || undefined}>
            <summary onClick={onBrowse}>
              <Icon name="chevronRight" size={13} />
              <span>Page {page}</span>
              <small>{passages.length} {passages.length === 1 ? "passage" : "passages"}</small>
            </summary>
            {passages.map(source => (
              <div className="ai-source" data-source-id={source.id} data-active={source.id === active || undefined} key={source.id}>
                {source.text && <blockquote dir="auto">{source.text}</blockquote>}
                <button type="button" className="page-ref" onClick={() => onSource(source)} aria-current={source.id === active ? "location" : undefined}>
                  View in document <Icon name="chevronRight" size={13} />
                </button>
              </div>
            ))}
          </details>
        ))}
      </div>
    </details>
  );
}
