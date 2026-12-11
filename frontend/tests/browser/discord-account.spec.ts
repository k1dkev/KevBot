import { expect, test } from "@playwright/test";

test("unknown Discord account is directed to interact with the bot", async ({ page }) => {
  await page.route("**/v1/auth/discord-exchange", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "http://127.0.0.1:4300", "access-control-allow-credentials": "true" },
      body: "{}",
    }),
  );
  await page.goto("/auth/discord/callback?code=unknown");
  await expect(page).toHaveURL(/\/login\?error=no_account/);
  await expect(page.getByRole("alert").filter({ hasText: "You don’t have a KevBot account" })).toContainText(
    "Use a library command",
  );
});
