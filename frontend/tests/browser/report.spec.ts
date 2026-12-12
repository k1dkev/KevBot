import { expect, test } from "@playwright/test";

test("report issue explains the public destination before opening GitHub", async ({ page }) => {
  await page.goto("/tracks");
  await page.getByRole("button", { name: "Report an issue" }).click();
  await expect(page.getByRole("heading", { name: "Report an issue" })).toBeVisible();
  await expect(page.getByText(/Reports are public on GitHub/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open GitHub issue" })).toHaveAttribute(
    "href",
    "https://github.com/k1dkev/KevBot/issues/new",
  );
});
