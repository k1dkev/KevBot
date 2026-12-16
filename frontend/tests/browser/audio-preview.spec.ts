import { expect, test } from "@playwright/test";

const cors = { "access-control-allow-origin": "http://127.0.0.1:4300", "access-control-allow-credentials": "true" };

test("selection automatically previews without saving and suggests a valid name", async ({ page }) => {
  let normalizations = 0;
  let saves = 0;
  await page.route("**/v1/audio/normalize", async (route) => {
    normalizations++;
    expect(route.request().method()).toBe("POST");
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    await route.fulfill({ status: 200, contentType: "audio/mpeg", headers: cors, body: "preview audio" });
  });
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() === "POST") saves++;
    await route.continue();
  });
  await page.goto("/upload");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "My Clip-123.MP3", mimeType: "audio/mpeg", buffer: Buffer.from("sample") });
  await expect(page.getByLabel("Track name")).toHaveValue("myclip123");
  await expect(page.locator("audio")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeEnabled();
  expect(normalizations).toBe(1);
  expect(saves).toBe(0);
  await page.goto("/preview");
  await expect(page).toHaveURL(/\/upload$/);
});

test("dragging an MP3 prepares the preview and upload sends the selected name and file", async ({ page }) => {
  let uploads = 0;
  await page.route("**/v1/audio/normalize", (route) =>
    route.fulfill({ status: 200, contentType: "audio/mpeg", headers: cors, body: "preview audio" }),
  );
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads++;
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    expect(route.request().headers()["content-type"]).toContain("multipart/form-data; boundary=");
    const body = route.request().postData() ?? "";
    expect(body).toContain('name="name"');
    expect(body).toContain("myclip");
    expect(body).toContain('filename="My Clip.mp3"');
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      headers: cors,
      body: JSON.stringify({ id: 7, name: "myclip" }),
    });
  });
  await page.goto("/upload");
  await page.getByText("Drag and drop an MP3 here, or choose a file").evaluate((target) => {
    const data = new DataTransfer();
    data.items.add(new File(["sample"], "My Clip.mp3", { type: "audio/mpeg" }));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  await expect(page.getByLabel("Track name")).toHaveValue("myclip");
  await expect(page.locator("audio")).toBeVisible();
  expect(uploads).toBe(0);
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Uploaded myclip" })).toBeVisible();
  await expect(page.getByLabel("Track name")).toHaveValue("");
  expect(uploads).toBe(1);
});

test("upload requires a successful preview and a valid name", async ({ page }) => {
  let uploads = 0;
  let previews = 0;
  await page.route("**/v1/audio/normalize", async (route) => {
    previews++;
    await route.fulfill(
      previews === 1
        ? { status: 400, contentType: "application/json", headers: cors, body: "{}" }
        : { status: 200, contentType: "audio/mpeg", headers: cors, body: "preview audio" },
    );
  });
  await page.route("**/v1/tracks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads++;
    await route.abort();
  });
  await page.goto("/upload");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "clip.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("sample") });
  await expect(page.getByRole("alert").filter({ hasText: "Could not prepare a preview" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("audio")).toBeVisible();
  await page.getByLabel("Track name").fill("Bad name");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "lowercase letters or numbers" })).toBeVisible();
  expect(uploads).toBe(0);
  await page.getByLabel("Track name").fill("goodname");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "result is unknown" })).toBeVisible();
  expect(uploads).toBe(1);
});

test("replacing a file cancels its pending preview and only the latest can be uploaded", async ({ page }) => {
  let firstStarted!: () => void;
  let releaseFirst!: () => void;
  const started = new Promise<void>((resolve) => (firstStarted = resolve));
  const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
  let normalizations = 0;
  await page.route("**/v1/audio/normalize", async (route) => {
    normalizations++;
    if (normalizations === 1) {
      firstStarted();
      await gate;
    }
    await route
      .fulfill({ status: 200, contentType: "audio/mpeg", headers: cors, body: "preview audio" })
      .catch(() => {});
  });
  await page.goto("/upload");
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "first.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("first") });
  await started;
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
  await page
    .getByLabel("MP3 file")
    .setInputFiles({ name: "second.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("second") });
  await expect(page.locator("audio")).toBeVisible();
  await expect(page.getByLabel("Track name")).toHaveValue("second");
  releaseFirst();
  await expect(page.getByText("Selected: second.mp3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeEnabled();
});
