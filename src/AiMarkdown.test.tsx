// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AiMarkdown } from "./AiMarkdown";

const sources = [{ id: "S1", page: 15, text: "Original passage", recognized: false }];

it("links verified prose references to their pages, including after a split stream delta", () => {
  const parent = document.createElement("div");
  const root = createRoot(parent);
  const onPage = vi.fn();
  const render = (text: string) => act(() => root.render(<AiMarkdown text={text} sources={sources} pages={15} onPage={onPage} />));
  try {
    render("Answer [S");
    expect(parent.querySelector("button")).toBeNull();
    render("Answer [S1]. Again [S1]. [S2] [S01] [s1] (p. 2) `[S1]` [S1](#folio-page-2)");
    expect(parent.querySelectorAll("button")).toHaveLength(2);
    expect(parent.textContent).toContain("[S2]");
    parent.querySelector("button")?.click();
    expect(onPage).toHaveBeenCalledExactlyOnceWith(15);
  } finally {
    act(() => root.unmount());
  }
});

it("keeps historical references usable and ignores out-of-range sources", () => {
  const legacy = renderToStaticMarkup(<AiMarkdown text="Older answer (p. 3), (p. 16)." pages={15} onPage={() => {}} />);
  expect(legacy).toContain("Go to page 3 (unverified reference)");
  expect(legacy).not.toContain("Go to page 16");
  const invalid = renderToStaticMarkup(<AiMarkdown text="Answer [S1] (p. 1)" sources={sources} pages={14} onPage={() => {}} />);
  expect(invalid).not.toContain("<button");
});

it("groups adjacent verified citations without losing passage IDs or joining across invalid markers", () => {
  const evidence = [sources[0], { ...sources[0], id: "S2" }, { ...sources[0], id: "S3", page: 16 }];
  const html = renderToStaticMarkup(<AiMarkdown text="One [S1], [S2]; [S1]. Two [S1] [S3] [S99] [S3]." sources={evidence} pages={16} onPage={() => {}} />);
  const parent = document.createElement("div");
  parent.innerHTML = html;
  expect([...parent.querySelectorAll(".ai-citation")].map(button => button.textContent)).toEqual(["p. 15", "pp. 15–16", "p. 16"]);
  expect(parent.querySelector(".ai-citation")?.getAttribute("aria-label")).toBe("2 passages on page 15");
  expect([...parent.querySelectorAll(".ai-citation-pages button")].map(button => button.getAttribute("type"))).toEqual(["button", "button", "button", "button"]);
  expect(parent.textContent).toContain("[S99]");
});
