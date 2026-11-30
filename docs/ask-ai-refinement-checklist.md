# Ask AI refinement checklist

## Evidence and navigation

- [x] Replace the conversation accordion with counts and page shortcuts.
- [x] Build a dedicated evidence workspace with page selection, passage previews, full text, and PDF navigation.
- [x] Keep previews faithful and compact. Preserve the full stored excerpt and source identifier.
- [x] Open citations at the corresponding passage and jump to the PDF in one step. Restore conversation scroll and focus on return.
- [x] Keep navigation feedback local to evidence. Verify exact PDF matches and page fallback.
- [x] Remove redundant sidebar settings controls and inherit the application theme.
- [x] Restore the animated Thinking and Writing indicators and respect reduced motion.

## Reading and composition

- [x] Compact the provider row and distinguish connection, authentication, and unavailable states.
- [x] Refine response typography, code, tables, and the spacing between turns.
- [x] Integrate the document name, selected context, scope, input, and Send or Stop into one composer.
- [x] Reserve a non-overlapping area for Jump to latest and preserve manual scrolling while streaming.
- [x] Verify keyboard order, Escape, focus restoration, narrow widths, and both themes.

## States and verification

- [x] Refine contextual prompts, loading, cancellation, and recovery while preserving the draft and existing conversation.
- [x] Check source counts, non-consecutive pages, long excerpts, highlighting, ambiguous-text fallback, zoom, and page rotation.
- [ ] Check citation recovery for saved replies with missing excerpts and verify the workspace with a screen reader.
- [x] Run the build, type check, unit tests, and Markdown checks. Exercise both workspaces in the Windows desktop app.
- [x] Capture before and after screenshots in both themes, including the narrow evidence view.

## Windows validation

- The build, type check, and full Windows smoke suite passed, along with 280 unit tests and 18 Markdown checks.
- Desktop fixtures covered 290, 320, 360, 400, 480, and 600 px sidebar widths, keyboard focus and scroll restoration, scope, regeneration, and quote copying.
- Exact matches stayed highlighted through zoom and rotation. Ambiguous matches opened the page with a temporary notice. A new question cleared the previous highlight. The citation regression also checked a direct jump to an off-screen line and the animation with reduced motion enabled.

## Current limits

- Folio has one active PDF per conversation. Counts reflect pages and passages within that PDF.
- Exact highlighting requires a unique match in the rendered text layer. Repeated text or missing OCR positions can fall back to the page.
- Compact previews select a verbatim sentence using the question where possible. They collapse extraction whitespace for display. Full passages retain the saved extraction, including any headers or footers whose role Folio cannot determine reliably.
- Current desktop checks use synthetic PDFs and provider fixtures on Windows. Live provider calls and macOS and Linux validation are separate.
