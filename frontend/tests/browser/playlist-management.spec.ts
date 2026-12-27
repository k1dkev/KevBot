import { expect, test } from "@playwright/test";

test("creates, edits, populates, deletes, and restores a playlist", async ({ page }) => {
  let playlist = {
    id: 10,
    name: "favorites",
    user_id: 1,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    deleted_at: null as string | null,
  };
  const track = {
    id: 1,
    name: "clip001",
    type: "track",
    duration: 1,
    user_id: 1,
    created_at: "2026-01-01",
    deleted_at: null,
    updated_at: "2026-01-01",
    total_play_count: 0,
    raw_total_play_count: 0,
    relevance: null,
  };
  let members: (typeof track)[] = [];
  await page.route("**/v1/playlists*", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      playlist = { ...playlist, name: request.postDataJSON().name };
      return route.fulfill({ status: 201, json: playlist });
    }
    const showDeleted = new URL(request.url()).searchParams.get("include_deleted") === "true";
    return route.fulfill({ json: !playlist.deleted_at || showDeleted ? [playlist] : [] });
  });
  await page.route("**/v1/playlists/10**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/tracks")) {
      if (request.method() === "POST") members = [track];
      if (request.method() === "DELETE") members = [];
      return route.fulfill({ json: request.method() === "GET" ? members : {} });
    }
    if (request.method() === "DELETE") playlist = { ...playlist, deleted_at: "2026-01-01" };
    if (request.method() === "PATCH")
      playlist = {
        ...playlist,
        name: request.postDataJSON().name ?? playlist.name,
        ...(request.url().endsWith("/restore") ? { deleted_at: null } : {}),
      };
    return route.fulfill({ json: playlist });
  });
  await page.route("**/v1/search?**", (route) =>
    route.fulfill({
      json: { data: [track], pagination: { total: 1, limit: 20, offset: 0, has_next: false, has_prev: false } },
    }),
  );
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/manage/playlists");
  await page.getByLabel("New playlist").fill("newlist");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: "newlist" })).toBeVisible();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Playlist name").fill("renamed");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "renamed" })).toBeVisible();
  await page.getByLabel("Find a track").fill("clip");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No tracks in this playlist.")).toBeVisible();
  await page.getByLabel("Include deleted").check();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
});
