// @vitest-environment jsdom
import { expect, it } from "vitest";
import { findSourceRange } from "./aiSourceRange";

it("finds an exact passage across rendered line breaks without writing a PDF annotation", () => {
  const layer = document.createElement("div");
  layer.innerHTML = "<span>A unique code is on this page.</span><br><span>It reads CEDAR-74.</span>";
  const range = findSourceRange(layer, "A unique code is on this page.\nIt reads CEDAR-74.");
  expect(range?.startContainer).toBe(layer.firstChild?.firstChild);
  expect(range?.endContainer).toBe(layer.lastChild?.firstChild);
  expect(range?.endOffset).toBe(18);
});

it("refuses ambiguous or very short source matches", () => {
  const layer = document.createElement("div");
  layer.textContent = "A repeated passage is here. A repeated passage is here.";
  expect(findSourceRange(layer, "A repeated passage is here.")).toBeNull();
  expect(findSourceRange(layer, "repeated")).toBeNull();
});
