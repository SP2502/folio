// Locators follow the selected tab even when an action switches documents. Window operations
// such as screenshots and reload still address the one Electron window.
export function readerPage(window) {
  const selector = "iframe.document-reader.active";
  const reader = window.frameLocator(selector);
  const frame = async () => {
    const element = await window.locator(selector).elementHandle();
    try { return await element.contentFrame(); }
    finally { await element.dispose(); }
  };
  return {
    window, keyboard: window.keyboard, mouse: window.mouse,
    locator: reader.locator.bind(reader), getByRole: reader.getByRole.bind(reader),
    getByLabel: reader.getByLabel.bind(reader), getByTitle: reader.getByTitle.bind(reader),
    getByText: reader.getByText.bind(reader),
    evaluate: async (...args) => (await frame()).evaluate(...args),
    waitForFunction: async (...args) => (await frame()).waitForFunction(...args),
    on: window.on.bind(window), reload: window.reload.bind(window),
    title: window.title.bind(window), screenshot: window.screenshot.bind(window),
    waitForTimeout: window.waitForTimeout.bind(window), waitForEvent: window.waitForEvent.bind(window),
  };
}

export async function openAskAiSettings(page, provider) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /Settings/ }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Ask AI", exact: true }).click();
  const choice = settings.getByRole("combobox", { name: "Ask AI provider" });
  if (await choice.inputValue() !== provider) await choice.selectOption(provider);
  return settings;
}

export async function followAiCitation(page, panel, name, pageNumber) {
  const reference = panel.getByRole("button", { name, exact: true });
  await reference.press("Enter");
  const evidence = panel.getByRole("region", { name: "Supporting evidence" });
  const passage = evidence.locator("[data-active]");
  await passage.getByRole("button", { name: "View in document" }).waitFor();
  await page.waitForFunction(number => document.querySelector('[aria-label="Page number"]').value === number, String(pageNumber));
  await evidence.getByRole("button", { name: "Back to conversation" }).press("Escape");
  await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, name);
}
