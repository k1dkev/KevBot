import { expect, test } from "@playwright/test";

test("renames, downloads, deletes and restores a track", async ({ page }) => {
  let track = {
    id: 1,
    name: "clip001",
    duration: 2,
    user_id: 1,
    deleted_at: null as string | null,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    total_play_count: 0,
    raw_total_play_count: 0,
  };
  await page.route("**/v1/tracks?**", async (route) => {
    const showDeleted = new URL(route.request().url()).searchParams.get("include_deleted") === "true";
    const data = !track.deleted_at || showDeleted ? [track] : [];
    await route.fulfill({
      json: { data, pagination: { total: data.length, limit: 25, offset: 0, hasNext: false, hasPrev: false } },
    });
  });
  await page.route("**/v1/tracks/1**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/download"))
      return route.fulfill({ status: 200, contentType: "audio/mpeg", body: "audio" });
    if (request.method() === "DELETE") track = { ...track, deleted_at: "2026-01-01" };
    else if (request.method() === "PATCH") {
      const body = request.postDataJSON();
      track = {
        ...track,
        name: body.name ?? track.name,
        ...(request.url().endsWith("/restore") ? { deleted_at: null } : {}),
      };
    }
    return route.fulfill({ json: track });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/manage/tracks");
  await expect(page.getByText("clip001", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Track name").fill("renamed");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("renamed", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("renamed.mp3");
  await page.getByLabel("Include deleted").check();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("renamed (deleted)", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
});
