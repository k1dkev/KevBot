import { expect, test } from "@playwright/test";

test("queue controls navigate, shuffle, and repeat while reporting each start", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0;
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
  await page.route("**/v1/plays/events", async (route) => {
    reports.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: {} });
  });
  await page.goto("/playlist/10");
  await page.getByRole("button", { name: "Play playlist" }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1]);
  await expect(page.getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Shuffle", exact: true }).click();
  await expect(page.getByRole("button", { name: "Shuffle", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 3]);
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 3, 1]);
  await page.getByRole("button", { name: "Repeat: off" }).click();
  await expect(page.getByRole("button", { name: "Repeat: playlist" })).toBeVisible();
  await page.getByRole("button", { name: "Repeat: playlist" }).click();
  await expect(page.getByRole("button", { name: "Repeat: track" })).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event("ended")),
  );
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 3, 1, 1]);
  expect(new Set(reports.map((report) => report.event_id)).size).toBe(4);
  expect(new Set(reports.map((report) => report.playlist_session_id)).size).toBe(1);
});

test("repeat track works for a directly selected clip", async ({ page }) => {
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
  const events: Record<string, unknown>[] = [];
  await page.route("**/v1/plays/events", async (route) => {
    events.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: {} });
  });
  await page.goto("/search?type=tracks");
  await page.getByRole("button", { name: "Play clip001", exact: true }).click();
  await expect.poll(() => events.length).toBe(1);
  await page.getByRole("button", { name: "Repeat: off" }).click();
  await expect(page.getByRole("button", { name: "Repeat: track" })).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event("ended")),
  );
  await expect.poll(() => events.length).toBe(2);
  expect(events[0].track_id).toBe(events[1].track_id);
  expect(events[0].event_id).not.toBe(events[1].event_id);
  expect(events[1].play_type).toBe("play");
});

test("repeat playlist wraps to the first track in the same session", async ({ page }) => {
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
  await page.route("**/v1/plays/events", async (route) => {
    reports.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: {} });
  });
  await page.goto("/playlist/10");
  await page.getByRole("button", { name: "Play playlist" }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1]);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 2]);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 2, 3]);
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Repeat: off" }).click();
  await page.evaluate(() =>
    (window as unknown as { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event("ended")),
  );
  await expect.poll(() => reports.map((report) => report.track_id)).toEqual([1, 2, 3, 1]);
  expect(new Set(reports.map((report) => report.playlist_session_id)).size).toBe(1);
});
