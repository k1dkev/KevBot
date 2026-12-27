import { expect, test } from "@playwright/test";

test("home shows recent uploads and real playback history", async ({ page }) => {
  await page.route("**/v1/tracks?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: 1,
            name: "newclip",
            duration: 1,
            user_id: 1,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
            deleted_at: null,
            total_play_count: 0,
            raw_total_play_count: 0,
          },
        ],
        pagination: { total: 1, limit: 5, offset: 0, hasNext: false, hasPrev: false },
      },
    }),
  );
  await page.route("**/v1/library/pools?**", (route) =>
    route.fulfill({
      json: {
        kind: "play_events",
        data: [
          {
            event_id: 99,
            track_id: 1,
            name: "recentclip",
            played_at: "2026-01-01T00:00:00Z",
            origin: "discord_bot",
            playable: true,
          },
        ],
        pagination: { total: 1, limit: 5, offset: 0, hasNext: false, hasPrev: false },
      },
    }),
  );
  await page.goto("/");
  const uploads = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recent uploads" }) });
  const plays = page.locator("section").filter({ has: page.getByRole("heading", { name: "Recent plays" }) });
  await expect(uploads.getByText("newclip")).toBeVisible();
  await expect(plays.getByText("recentclip")).toBeVisible();
  await expect(plays.getByText("Discord")).toBeVisible();
  await plays.getByRole("button", { name: "Play recentclip" }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});
