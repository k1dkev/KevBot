import { expect, test } from "@playwright/test";

test("preview normalizes selected audio without saving a track", async ({ page }) => {
  let normalizations = 0;
  let saves = 0;
  await page.route("**/v1/audio/normalize", async (route) => {
    normalizations++;
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    await route.fulfill({
      status: 200,
      contentType: "audio/mpeg",
      headers: { "access-control-allow-origin": "http://127.0.0.1:4300", "access-control-allow-credentials": "true" },
      body: "preview audio",
    });
  });
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() === "POST") saves++;
    await route.continue();
  });
  await page.goto("/preview");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "clip.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("sample") });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator("audio")).toBeVisible();
  expect(normalizations).toBe(1);
  expect(saves).toBe(0);
});
