import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, createApiClient } from "./api-client.ts";

function jwt(name: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `${name}.${payload}.signature`;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("browser client keeps session-cookie auth separate and injects only the user token", async () => {
  const calls: Array<{ path: string; init: RequestInit }> = [];
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      calls.push({ path, init: init ?? {} });
      if (path === "/v1/auth/discord-exchange")
        return json({ access_token: jwt("browser-user"), token_type: "Bearer", expires_in: 3600 });
      return json({ id: 8, discord_id: "1234567890123456789" });
    },
  });

  try {
    await api.auth.exchangeDiscordCode("oauth-code");
    const user = await api.users.fetch(8);
    assert.equal(user.id, 8);
    assert.equal(calls[0].init.credentials, "include");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { code: "oauth-code" });
    assert.equal(new Headers(calls[1].init.headers).get("authorization"), `Bearer ${jwt("browser-user")}`);
    assert.equal(new Headers(calls[1].init.headers).get("x-bot-key"), null);
    assert.equal(calls[1].init.credentials, "same-origin");
  } finally {
    api.close();
  }
});

test("browser client refreshes once after explicit 401 and does not retry uncertain mutations", async () => {
  const calls: Array<{ path: string; init: RequestInit }> = [];
  let refreshes = 0;
  let userRequests = 0;
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      calls.push({ path, init: init ?? {} });
      if (path === "/v1/auth/refresh") {
        refreshes++;
        return json({ access_token: jwt(`refreshed-${refreshes}`), token_type: "Bearer", expires_in: 3600 });
      }
      userRequests++;
      if (userRequests === 1) return json({}, 401);
      return json({ id: 8 });
    },
  });

  try {
    assert.equal((await api.users.fetch(8)).id, 8);
    assert.equal(refreshes, 2);
    assert.equal(userRequests, 2);
    assert.equal(
      calls.filter(({ path }) => path === "/v1/auth/refresh").every(({ init }) => init.credentials === "include"),
      true,
    );
    const userTokens = calls
      .filter(({ path }) => path === "/v1/users/8")
      .map(({ init }) => new Headers(init.headers).get("authorization"));
    assert.deepEqual(
      userTokens.map((token) => token?.split(".")[0]),
      ["Bearer refreshed-1", "Bearer refreshed-2"],
    );
  } finally {
    api.close();
  }

  let attempts = 0;
  const mutationApi = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input) => {
      if (new URL(String(input)).pathname === "/v1/auth/discord-exchange")
        return json({ access_token: jwt("browser-user"), token_type: "Bearer", expires_in: 3600 });
      attempts++;
      throw new Error("private-response-canary");
    },
  });
  try {
    await mutationApi.auth.exchangeDiscordCode("oauth-code");
    await assert.rejects(
      mutationApi.fetch("/v1/playlists", { method: "POST", body: JSON.stringify({ name: "mix" }) }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.kind, "unavailable");
        assert.equal(error.outcomeUnknown, true);
        assert.doesNotMatch(error.message, /private-response-canary/);
        return true;
      },
    );
    assert.equal(attempts, 1);
  } finally {
    mutationApi.close();
  }
});

test("normalized preview sends authenticated multipart audio and returns playable bytes", async () => {
  let attempts = 0;
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === "/v1/auth/refresh")
        return json({ access_token: jwt("user"), token_type: "Bearer", expires_in: 3600 });
      assert.equal(path, "/v1/audio/normalize");
      assert.equal(init?.method, "POST");
      assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${jwt("user")}`);
      assert.ok(init?.body instanceof FormData);
      assert.equal((init.body.get("file") as File).name, "clip.mp3");
      attempts++;
      if (attempts === 1) return json({}, 401);
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } });
    },
  });
  try {
    const bytes = await api.audio.normalize(new File(["clip"], "clip.mp3", { type: "audio/mpeg" }));
    assert.deepEqual([...bytes], [1, 2, 3]);
    assert.equal(attempts, 2);
  } finally {
    api.close();
  }
});

test("concurrent requests share one refresh and use the same renewed access token", async () => {
  let refreshes = 0;
  let resolveRefresh!: () => void;
  const pending = new Promise<void>((resolve) => {
    resolveRefresh = resolve;
  });
  const tokens: string[] = [];
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      if (new URL(String(input)).pathname === "/v1/auth/refresh") {
        refreshes++;
        await pending;
        return json({ access_token: jwt("renewed"), token_type: "Bearer", expires_in: 3600 });
      }
      tokens.push(new Headers(init?.headers).get("authorization") ?? "");
      return json({ id: 1 });
    },
  });
  try {
    const requests = [api.users.fetch(1), api.users.fetch(2), api.users.fetch(3)];
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(refreshes, 1);
    resolveRefresh();
    await Promise.all(requests);
    assert.deepEqual(tokens, Array(3).fill(`Bearer ${jwt("renewed")}`));
  } finally {
    resolveRefresh();
    api.close();
  }
});

test("a late 401 for an old token does not discard a newer refresh", async () => {
  let refreshes = 0;
  let userRequests = 0;
  let releaseOld!: () => void;
  const slow = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === "/v1/auth/discord-exchange")
        return json({ access_token: jwt("old"), token_type: "Bearer", expires_in: 3600 });
      if (path === "/v1/auth/refresh") {
        refreshes++;
        return json({ access_token: jwt("new"), token_type: "Bearer", expires_in: 3600 });
      }
      userRequests++;
      const token = new Headers(init?.headers).get("authorization");
      if (token === `Bearer ${jwt("old")}`) {
        if (userRequests === 1) await slow;
        return json({}, 401);
      }
      return json({ id: 1 });
    },
  });
  try {
    await api.auth.exchangeDiscordCode("code");
    const first = api.users.fetch(1);
    const second = api.users.fetch(2);
    await second;
    releaseOld();
    await first;
    assert.equal(refreshes, 1);
    assert.equal(userRequests, 4);
  } finally {
    releaseOld();
    api.close();
  }
});

test("playback reports retry once with the same event ID after an uncertain failure", async () => {
  const bodies: string[] = [];
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      if (new URL(String(input)).pathname === "/v1/auth/refresh")
        return json({ access_token: jwt("user"), token_type: "Bearer", expires_in: 3600 });
      bodies.push(String(init?.body));
      if (bodies.length === 1) throw new Error("connection lost after sending");
      return json({ event_id: "event-id", duplicate: true });
    },
  });
  try {
    assert.deepEqual(await api.plays.report(42, "event-id"), { event_id: "event-id", duplicate: true });
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0], bodies[1]);
    assert.equal(JSON.parse(bodies[1]).event_id, "event-id");
  } finally {
    api.close();
  }
});

test("playback report retries are bounded and skip non-transient errors", async () => {
  for (const status of [400, 429, 503]) {
    let attempts = 0;
    const api = createApiClient({
      baseUrl: "https://api.test",
      fetch: async (input) => {
        if (new URL(String(input)).pathname === "/v1/auth/refresh")
          return json({ access_token: jwt("user"), token_type: "Bearer", expires_in: 3600 });
        attempts++;
        return json({}, status);
      },
    });
    try {
      await assert.rejects(api.plays.report(42, "event-id"));
      assert.equal(attempts, status === 503 ? 2 : 1);
    } finally {
      api.close();
    }
  }
});

test("stream preparation refreshes an absent access token and shares the refresh", async () => {
  let calls = 0;
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (input, init) => {
      assert.equal(new URL(String(input)).pathname, "/v1/auth/refresh");
      assert.equal(init?.credentials, "include");
      calls++;
      return json({ access_token: jwt("user"), token_type: "Bearer", expires_in: 3600 });
    },
  });
  try {
    await Promise.all([api.auth.ensureStreamAccess(), api.auth.ensureStreamAccess()]);
    await api.auth.ensureStreamAccess();
    assert.equal(calls, 1);
  } finally {
    api.close();
  }
});
