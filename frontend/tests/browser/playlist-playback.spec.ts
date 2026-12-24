import { expect, test } from "@playwright/test";

test("plays playlist tracks in order and manual selection clears the queue", async ({ page }) => {
  await page.addInitScript(() => {
    const OriginalAudio = window.Audio;
    window.Audio = new Proxy(OriginalAudio, {
      construct(target, args) {
        const audio = Reflect.construct(target, args) as HTMLAudioElement;
        (window as unknown as { testAudio: HTMLAudioElement }).testAudio = audio;
        return audio;
      },
    });
  });
  const reports: Record<string, unknown>[] = [];
  const events: number[] = [];
  await page.route("**/v1/plays/events", async (route) => {
    const report = route.request().postDataJSON();
    reports.push(report);
    events.push(report.track_id);
    await route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
  });
  await page.goto("/playlist/10");
  await page.getByRole("button", { name: "Play playlist" }).click();
  await expect.poll(() => events).toEqual([1]);
  await page.evaluate(() =>
    (window as unknown as { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event("ended")),
  );
  await expect.poll(() => events).toEqual([1, 2]);
  expect(reports[0]).toMatchObject({
    play_type: "playlist",
    source: { type: "playlist", playlist_id: 10 },
    playlist_session_id: expect.any(String),
  });
  expect(reports[1].playlist_session_id).toBe(reports[0].playlist_session_id);
  expect(reports[1].event_id).not.toBe(reports[0].event_id);
  await page.getByRole("button", { name: "Play clip003", exact: true }).click();
  await expect.poll(() => events).toEqual([1, 2, 3]);
  expect(reports[2]).toMatchObject({ play_type: "play" });
  expect(reports[2].playlist_session_id).toBeUndefined();
  await page.evaluate(() =>
    (window as unknown as { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event("ended")),
  );
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  expect(events).toEqual([1, 2, 3]);
});

test("loads every playlist page before starting the queue", async ({ page }) => {
  const offsets: number[] = [];
  await page.route("**/v1/tracks?**", async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") || 0);
    offsets.push(offset);
    const response = await route.fetch();
    const body = await response.json();
    if (offset === 0) {
      const first = body.data[0];
      body.data = Array.from({ length: 100 }, (_, i) => ({ ...first, id: i + 1 }));
      body.pagination = { ...body.pagination, total: 101, hasNext: true };
    } else {
      body.data = [{ ...body.data[0], id: 101, name: "last" }];
      body.pagination = { ...body.pagination, total: 101, hasNext: false };
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto("/playlist/10");
  await page.getByRole("button", { name: "Play playlist" }).click();
  await expect.poll(() => offsets.includes(100)).toBe(true);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
});
