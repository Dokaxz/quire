// The free canvas or pages, picked as a user does: in the toolbar's view menu (100% ▾).
import { expect, type Page } from "@playwright/test";

/** The toolbar button that opens the view menu; its name says the view and the zoom. */
export const viewButton = (page: Page) => page.getByRole("button", { name: /^View and zoom/ });

/** Switch to the free canvas or to pages (nothing changes when it is already showing). */
export async function showView(page: Page, view: "Canvas" | "Pages") {
  await viewButton(page).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${view}\\b`) }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(viewButton(page)).toHaveAccessibleName(new RegExp(`, ${view.toLowerCase()}, `));
}
