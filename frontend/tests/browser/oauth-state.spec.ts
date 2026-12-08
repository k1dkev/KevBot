import { expect, test } from "@playwright/test";

test("a callback without a matching state never exchanges the code", async ({ page }) => {
  await page.route("**/v1/auth/refresh", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "http://127.0.0.1:4300", "access-control-allow-credentials": "true" },
      body: "{}",
    }),
  );
  let exchanges = 0;
  await page.route("**/v1/auth/discord-exchange", (route) => {
    exchanges++;
    return route.abort();
  });
  await page.goto("/auth/discord/callback?code=untrusted&state=12345678-1234-1234-1234-123456789abc");
  await expect(page).toHaveURL(/\/login\?error=invalid_state/);
  await expect(page.getByText(/sign-in request expired or could not be verified/i)).toBeVisible();
  expect(exchanges).toBe(0);
});
