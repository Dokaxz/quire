// Preferences for a test, set through localStorage before the page loads.
import type { Page } from "@playwright/test";

/** Opens the page with the classic math editor (a text line under the formula), for tests about it. */
export async function classicMath(page: Page) {
  await page.addInitScript(() => {
    const prefs = JSON.parse(localStorage.getItem("quire.prefs") ?? "{}");
    localStorage.setItem("quire.prefs", JSON.stringify({ ...prefs, mathEditor: "linear" }));
  });
}
