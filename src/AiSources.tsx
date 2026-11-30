import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { copyText } from "./clipboard";
import { Icon } from "./icons";
import { evidencePreview, sourcesByPage } from "./lib/ai-context/evidence";
import type { EvidenceReference } from "./lib/ai-context/planner";

const SHORTCUT_COUNT = 4;
const MAX_INLINE_PAGES = 5;
const count = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");

export function AiSources({ sources, onBrowse }: {
  sources: EvidenceReference[];
  onBrowse: (origin: HTMLButtonElement, page?: number) => void;
}) {
  const pages = sourcesByPage(sources);
  return (
    <section className="ai-source-summary" aria-label="Supporting sources">
      <button type="button" className="ai-source-summary-link" onClick={event => onBrowse(event.currentTarget)}>
        <Icon name="file" size={15} />
        <span><strong>Supporting sources</strong><small>{count(pages.length, "page")} · {count(sources.length, "passage")}</small></span>
        <Icon name="chevronRight" size={14} />
      </button>
      {pages.length > 1 && <div className="ai-source-shortcuts" aria-label="Referenced pages">
        {pages.slice(0, SHORTCUT_COUNT).map(([page]) => (
          <button type="button" key={page} onClick={event => onBrowse(event.currentTarget, page)}>Page {page}</button>
        ))}
        {pages.length > SHORTCUT_COUNT && <button type="button" onClick={event => onBrowse(event.currentTarget)}>
          {pages.length - SHORTCUT_COUNT} more
        </button>}
      </div>}
    </section>
  );
}

export function AiEvidence({ sources, page, active, docName, question, feedback, onPage, onSource, onBack, onClose }: {
  sources: EvidenceReference[];
  page: number;
  active?: string;
  docName: string;
  question?: string;
  feedback?: { id: string; message: string };
  onPage: (page: number) => void;
  onSource: (source: EvidenceReference) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const pages = useMemo(() => sourcesByPage(sources), [sources]);
  const index = Math.max(0, pages.findIndex(([number]) => number === page));
  const [number, passages] = pages[index];
  const [expanded, setExpanded] = useState<string>();
  const [copy, setCopy] = useState<{ id: string; label: string }>();
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const items = list.current;
    if (!items) return;
    const selected = items.querySelector<HTMLElement>("[data-active]");
    items.scrollTop = selected ? selected.offsetTop - items.offsetTop : 0;
  }, [number]);

  const selectPage = (next: number) => {
    setExpanded(undefined);
    setCopy(undefined);
    onPage(next);
  };

  return (
    <section className="ai-evidence" aria-label="Supporting evidence">
      <header className="ai-head">
        <button ref={back} className="pill-btn" aria-label="Back to conversation" title="Back to conversation" onClick={onBack}>
          <Icon name="chevronLeft" size={16} />
        </button>
        <h2 className="ai-title">Supporting sources</h2>
        <button className="pill-btn ai-evidence-close" aria-label="Close Ask AI" title="Close" onClick={onClose}>
          <Icon name="close" size={15} />
        </button>
      </header>
      <div className="ai-evidence-context">
        <span className="ai-document-name" title={docName}><Icon name="file" size={14} /><span>{docName}</span></span>
        <small>{count(pages.length, "page")} · {count(sources.length, "passage")}</small>
        <div className="ai-evidence-nav">
          {pages.length <= MAX_INLINE_PAGES ? (
            <div className="ai-evidence-pages" aria-label="Referenced pages">
              {pages.map(([pdfPage, items]) => (
                <button type="button" key={pdfPage} aria-pressed={number === pdfPage}
                  aria-label={"Page " + pdfPage + ", " + count(items.length, "passage")}
                  onClick={() => selectPage(pdfPage)}>{pdfPage}</button>
              ))}
            </div>
          ) : (
            <select aria-label="Evidence page" value={number} onChange={event => selectPage(Number(event.target.value))}>
              {pages.map(([pdfPage, items]) => <option value={pdfPage} key={pdfPage}>
                Page {pdfPage} · {count(items.length, "passage")}
              </option>)}
            </select>
          )}
          {pages.length > 1 && <div className="ai-evidence-step">
            <button type="button" className="pill-btn" aria-label="Previous referenced page" title="Previous referenced page"
              disabled={index === 0} onClick={() => selectPage(pages[index - 1][0])}><Icon name="chevronLeft" size={14} /></button>
            <button type="button" className="pill-btn" aria-label="Next referenced page" title="Next referenced page"
              disabled={index === pages.length - 1} onClick={() => selectPage(pages[index + 1][0])}><Icon name="chevronRight" size={14} /></button>
          </div>}
        </div>
      </div>
      <div className="ai-evidence-body" ref={list}>
        <h3>Page {number} <small>{count(passages.length, "passage")}</small></h3>
        {passages.map((source, i) => {
          const full = expanded === source.id;
          const preview = evidencePreview(source.text, 240, question);
          const excerptId = "folio-passage-" + source.id;
          return (
            <article key={source.id} className="ai-evidence-item" data-active={active === source.id || undefined}>
              <div className="ai-evidence-label">Passage {i + 1} of {passages.length}{source.recognized && <span>OCR text</span>}</div>
              {source.text ? <blockquote id={excerptId} dir="auto" data-preview={!full || undefined}>{full ? source.text : preview}</blockquote>
                : <p className="ai-evidence-feedback">Excerpt unavailable for this saved reply.</p>}
              <div className="ai-evidence-actions">
                {source.text && (source.text.trim() !== preview || preview.length > 140) && <button type="button" className="link small" aria-controls={excerptId} aria-expanded={full}
                  onClick={() => { setExpanded(full ? undefined : source.id); setCopy(undefined); }}>
                  {full ? "Show preview" : "Read full passage"}
                </button>}
                {full && source.text && <button type="button" className="link small" aria-label="Copy passage"
                  onClick={async () => {
                    const text = source.text;
                    if (text) setCopy({ id: source.id, label: await copyText(text) ? "Copied" : "Copy failed" });
                  }}><Icon name="copy" size={13} /><span aria-live="polite">{copy?.id === source.id ? copy.label : "Copy"}</span></button>}
                <button type="button" className="page-ref" onClick={() => onSource(source)}>View in document <Icon name="chevronRight" size={13} /></button>
              </div>
              {feedback?.id === source.id && <p className="ai-evidence-feedback" role="status">{feedback.message}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
