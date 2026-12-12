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

test("upload saves the selected file and name only when requested", async ({ page }) => {
  let uploads = 0;
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads++;
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    expect(route.request().headers()["content-type"]).toContain("multipart/form-data; boundary=");
    const body = route.request().postData() ?? "";
    expect(body).toContain('name="name"');
    expect(body).toContain("myclip");
    expect(body).toContain('filename="clip.mp3"');
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "http://127.0.0.1:4300", "access-control-allow-credentials": "true" },
      body: JSON.stringify({ id: 7, name: "myclip" }),
    });
  });
  await page.goto("/preview");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "clip.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("sample") });
  await page.getByLabel("Track name").fill("myclip");
  expect(uploads).toBe(0);
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Uploaded myclip" })).toBeVisible();
  await expect(page.getByLabel("Track name")).toHaveValue("");
  expect(uploads).toBe(1);
});

test("invalid names are rejected and uncertain uploads warn before retrying", async ({ page }) => {
  let uploads = 0;
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads++;
    await route.abort();
  });
  await page.goto("/preview");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "clip.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("sample") });
  await page.getByLabel("Track name").fill("Bad name");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "lowercase letters or numbers" })).toBeVisible();
  expect(uploads).toBe(0);
  await page.getByLabel("Track name").fill("goodname");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "result is unknown" })).toBeVisible();
  expect(uploads).toBe(1);
});
