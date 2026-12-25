import { expect, test } from "@playwright/test";

test("reports playback once after it starts, not when paused and resumed", async ({ page }) => {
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
    await route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
  });
  await page.goto("/search?type=tracks");
  await page.getByRole("button", { name: "Play clip001", exact: true }).click();
  await expect.poll(() => events.length).toBe(1);
  expect(events[0]).toMatchObject({
    track_id: expect.any(Number),
    event_id: expect.any(String),
    play_type: "play",
  });
  expect(events[0]).not.toHaveProperty("playback_started");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  expect(events).toHaveLength(1);
  await page.evaluate(() => {
    const audio = (window as unknown as { testAudio: HTMLAudioElement }).testAudio;
    audio.currentTime = audio.duration - 0.1;
  });
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => events.length).toBe(2);
  expect(events[1].track_id).toBe(events[0].track_id);
  expect(events[1].event_id).not.toBe(events[0].event_id);
  await page.getByRole("button", { name: "Play clip002", exact: true }).click();
  await expect.poll(() => events.length).toBe(3);
  expect(events[2].event_id).not.toBe(events[1].event_id);
});
