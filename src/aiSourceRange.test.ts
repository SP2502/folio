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

it("recovers text split into separate spans while preserving in-span word boundaries", () => {
  const layer = document.createElement("div");
  layer.innerHTML = "<span>Folio opens the</span><span>correct destination.</span>";
  expect(findSourceRange(layer, "Folio opens the correct destination.")?.toString()).toBe("Folio opens thecorrect destination.");
  layer.textContent = "Folio opens thecorrect destination.";
  expect(findSourceRange(layer, "Folio opens the correct destination.")).toBeNull();
});

it("keeps combining marks in the range and refuses competing span matches", () => {
  const layer = document.createElement("div");
  layer.innerHTML = "<span>The cafe\u0301 closes at noon.</span>";
  expect(findSourceRange(layer, "The café closes at noon.")?.toString()).toBe("The cafe\u0301 closes at noon.");
  layer.innerHTML += "<br><span>The café closes</span><span>at noon.</span>";
  expect(findSourceRange(layer, "The café closes at noon.")).toBeNull();
});
