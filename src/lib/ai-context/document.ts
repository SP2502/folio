import type { PDFDocumentProxy } from "../../pdf";
import { ocrSession, type OcrSession } from "../ocr/session/OcrSession";
import { extractPage } from "./extraction";
import { PassageIndex, timeSlice } from "./search";

const MAX_PAGES = 10_000;
const MAX_DOCUMENT_CHARS = 12_000_000;
const indexes = new WeakMap<PDFDocumentProxy, DocumentIndex>();

class DocumentIndex {
  readonly index = new PassageIndex();
  #limited = new Map<number, number>();
  #pending = Promise.resolve();

  constructor(private session?: OcrSession) {
    session?.onPage(page => {
      const released = this.index.pages.has(page);
      this.index.replace(page);
      this.#limited.delete(page);
      if (released) {
        for (const [other, size] of this.#limited) if (size === Infinity) this.#limited.delete(other);
      }
    });
  }

  update(pdf: PDFDocumentProxy, signal: AbortSignal, onProgress: (done: number, total: number) => void, onlyPage?: number) {
    const job = this.#pending.then(async () => {
      const session = this.session;
      const total = onlyPage ? 1 : Math.min(pdf.numPages, MAX_PAGES);
      const pause = timeSlice(signal);
      // Refresh only pages whose OCR array changed. One additional pass catches OCR
      // that finished during extraction. Later changes are picked up on the next turn.
      for (let pass = 0; pass < 2; pass++) {
        const version = session?.version;
        for (let n = 1; n <= total; n++) {
          signal.throwIfAborted();
          const page = onlyPage ?? n;
          const ocr = session?.pages.get(page);
          const knownSize = this.#limited.get(page) ?? 0;
          if (!this.index.pages.has(page) && this.index.chars + knownSize <= MAX_DOCUMENT_CHARS) {
            try {
              const data = await extractPage(pdf, page, signal, session);
              signal.throwIfAborted();
              if (ocr === session?.pages.get(page)) {
                if (this.index.chars + data.text.length > MAX_DOCUMENT_CHARS) this.#limited.set(page, data.text.length);
                else if (!this.index.replace(page, data)) this.#limited.set(page, Infinity);
                else this.#limited.delete(page);
              }
            } catch (error) {
              if (signal.aborted) throw error;
              // An unreadable page stays absent and can be retried on the next question.
            }
          }
          if (pass === 0 && (n % 8 === 0 || n === total)) onProgress(n, total);
          await pause();
        }
        if (version === session?.version) break;
      }
    });
    this.#pending = job.catch(() => {});
    return job;
  }

  async page(pdf: PDFDocumentProxy, page: number, signal: AbortSignal) {
    if (!this.#limited.has(page)) return this.index;
    // A page explicitly requested on its own can still fit outside a full index.
    const index = new PassageIndex();
    const ocr = this.session?.pages.get(page);
    try {
      const data = await extractPage(pdf, page, signal, this.session);
      if (this.session?.pages.get(page) === ocr) index.replace(page, data);
    } catch (error) {
      if (signal.aborted) throw error;
    }
    return index;
  }
}

export async function prepareDocument(pdf: PDFDocumentProxy, signal: AbortSignal, progress: (done: number, total: number) => void, page?: number) {
  let document = indexes.get(pdf);
  if (!document) indexes.set(pdf, document = new DocumentIndex(ocrSession(pdf)));
  await document.update(pdf, signal, progress, page);
  signal.throwIfAborted();
  const index = page ? await document.page(pdf, page, signal) : document.index;
  const scope = page ? [index.pages.get(page)] : [...index.pages.values()];
  const total = page ? 1 : pdf.numPages;
  const readable = scope.filter(data => data?.text).length;
  const partial = scope.length < total || scope.some(data => !data || data.incomplete);
  return { index, total, readable, partial };
}
