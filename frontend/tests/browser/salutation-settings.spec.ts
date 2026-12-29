import { expect, test } from "@playwright/test";

test("sets and clears a track greeting and playlist farewell", async ({ page }) => {
  const updates: { path: string; body: Record<string, number | null> }[] = [];
  await page.route("**/v1/users/@me/*", async (route) => {
    updates.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    await route.fulfill({ json: route.request().postDataJSON() });
  });
  await page.route("**/v1/search?**", async (route) => {
    const type = new URL(route.request().url()).searchParams.get("type");
    const item = {
      type: type === "playlists" ? "playlist" : "track",
      id: type === "playlists" ? 10 : 1,
      name: type === "playlists" ? "favorites" : "clip001",
      deleted_at: null,
    };
    await route.fulfill({
      json: { data: [item], pagination: { total: 1, limit: 20, offset: 0, has_next: false, has_prev: false } },
    });
  });
  await page.goto("/settings/sounds");
  const greeting = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Greeting", exact: true }) });
  const farewell = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Farewell", exact: true }) });
  await greeting.getByLabel("Search").fill("clip");
  await greeting.getByRole("button", { name: "Search" }).click();
  await greeting.getByLabel("clip001").check();
  await greeting.getByRole("button", { name: "Set greeting" }).click();
  await expect(greeting.getByText("Current: clip001 (track)")).toBeVisible();
  expect(updates[0].body).toEqual({ greeting_track_id: 1, greeting_playlist_id: null });
  await greeting.getByRole("button", { name: "Clear greeting" }).click();
  await expect(greeting.getByText("Current: None")).toBeVisible();
  expect(updates[1].body).toEqual({ greeting_track_id: null, greeting_playlist_id: null });
  await farewell.getByLabel("Type").selectOption("playlist");
  await farewell.getByLabel("Search").fill("favorites");
  await farewell.getByRole("button", { name: "Search" }).click();
  await farewell.getByLabel("favorites").check();
  await farewell.getByRole("button", { name: "Set farewell" }).click();
  await expect(farewell.getByText("Current: favorites (playlist)")).toBeVisible();
  expect(updates[2].body).toEqual({ farewell_track_id: null, farewell_playlist_id: 10 });
});
