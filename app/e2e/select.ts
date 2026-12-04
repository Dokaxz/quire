// The app's select is a combobox button with a listbox popup (controls.tsx), not a native <select>.
import { expect, type Locator, type Page } from "@playwright/test";

/** Open `select` and pick the option with this value (`{ label }` picks by its text). */
export async function choose(page: Page, select: Locator, option: string | { label: string }) {
  await select.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  const item =
    typeof option === "string"
      ? list.locator(`[role=option][data-value="${option}"]`)
      : list.getByRole("option", { name: option.label, exact: true });
  await item.click();
  await expect(list).toHaveCount(0);
}

/** The value a select shows now. */
