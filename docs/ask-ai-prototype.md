# Ask AI prototype

This branch combines the local passage search approved in [Folio issue #101](https://github.com/Forward-Future/folio/issues/101) with the redesigned Ask AI sidebar and the Codex CLI integration. The provider and interface changes extend beyond the scope approved in #101. Review this branch as a prototype. The [refinement checklist](ask-ai-refinement-checklist.md) records what was built and what still needs verification.

## Try it

1. Open a PDF in the desktop app and choose **Ask AI** from the toolbar.
2. Choose a provider in the sidebar. **ChatGPT** uses Folio's existing browser sign-in. **Codex CLI** uses the installed CLI's session. Gemini via Antigravity and Gemini via API key are both available.
3. Ask about the whole document or switch to the current page in the composer. To ask about selected text, select it in the PDF and choose **Ask AI**. The composer shows the attached selection and lets you remove it.
4. Select a citation to open its passage in the sidebar evidence browser and jump to it in the PDF. A citation for several passages opens a chooser. **Supporting sources** shows the page and passage counts. In the evidence browser, choose **View in document** to jump to the PDF or **Back to conversation** to return to where you were.
5. Drag the sidebar edge to resize it. You can also focus the edge and use the arrow keys. Folio remembers the width.

## How it works

- Folio searches extracted PDF text and text it already recognized with OCR on the device. It sends a bounded set of relevant excerpts to the selected provider when you ask a question. It reports incomplete search coverage or a sampled summary. Supported quoted-term counts run locally.
- The conversation and the evidence browser each use a single scroll area. The conversation keeps its header and composer visible, and the evidence browser keeps page navigation visible. Streaming follows the latest reply while you are at the bottom. **Jump to latest** appears when you scroll up. Completed replies support copying and, for the latest question, regeneration with the same context scope.
- Citations resolve against the evidence sent for that answer. Folio highlights a unique exact text match in the rendered page when it can. Repeated passages, image-only pages, or older answers without saved excerpts can still open the cited page. Folio reports when exact positioning is unavailable. Resolving ambiguous excerpts would require reliable text or OCR coordinates saved with each passage.
- The interface uses Folio's theme and accent in both modes. It extends the existing Markdown renderer with GFM tables, preserves KaTeX, and adds a copy action to fenced code. Code uses monospaced formatting. Language-specific coloring would require a syntax highlighter.
- Conversations follow Folio's existing local storage policy. Excerpts saved with a conversation allow source previews when reopening a document. Password-protected documents keep their chats in memory. Folio displays the provider's processing state as it happens. Individual providers determine when they return response text.

## Checks

Run `npm run build`, `npm test`, and `npm run smoke` from this checkout. The provider protocol can be checked with `node scripts/test-codex.cjs`, and Markdown rendering with `npm run test:chat-math`.

The Windows desktop walkthrough used synthetic PDFs and a simulated provider. It exercised both themes, keyboard resizing, citation previews, exact PDF highlighting, page scope, streaming while reading earlier messages, and regeneration. In a 172-page PDF with one blank page, Folio surfaced the relevant passage on page 171, highlighted it, and reported 171 searchable pages. The installed Codex CLI reported a ready session. Live provider requests and the macOS and Linux desktop builds need separate validation.
