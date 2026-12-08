import * as Boom from "@hapi/boom";
import { authServiceFactory } from "../../src/services/authService";
import type { Config, Secrets } from "../../src/config/config";
import type { KevbotDb } from "../../src/db/connection";
import type { UsersService } from "../../src/services/usersService";

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

test("Discord login rejects unknown accounts without creating a user or session", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "123", username: "new" }) });
  const users = {
    getUserByDiscordId: jest.fn().mockRejectedValue(Boom.notFound()),
    postUser: jest.fn(),
    patchUser: jest.fn(),
  };
  const db = { insertInto: jest.fn() };
  const auth = authServiceFactory(
    {} as Config,
    {} as Secrets,
    db as unknown as KevbotDb,
    users as unknown as UsersService,
  );
  await expect(auth.exchangeDiscord("discord-token", {})).rejects.toMatchObject({ output: { statusCode: 403 } });
  expect(users.postUser).not.toHaveBeenCalled();
  expect(users.patchUser).not.toHaveBeenCalled();
  expect(db.insertInto).not.toHaveBeenCalled();
});

test("Discord login propagates database errors rather than treating them as a missing user", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "123", username: "new" }) });
  const failure = new Error("database unavailable");
  const users = { getUserByDiscordId: jest.fn().mockRejectedValue(failure), postUser: jest.fn() };
  const auth = authServiceFactory({} as Config, {} as Secrets, {} as KevbotDb, users as unknown as UsersService);
  await expect(auth.exchangeDiscord("discord-token", {})).rejects.toBe(failure);
  expect(users.postUser).not.toHaveBeenCalled();
});

test("Discord login grants a session to an existing bot user", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ id: "123", username: "known", avatar: null }) });
  const users = {
    getUserByDiscordId: jest.fn().mockResolvedValue({ id: 7, discord_id: "123" }),
    patchUser: jest.fn(),
    postUser: jest.fn(),
  };
  const execute = jest.fn().mockResolvedValue(undefined);
  const values = jest.fn().mockReturnValue({ execute });
  const db = { insertInto: jest.fn().mockReturnValue({ values }) };
  const config = {
    authRefreshTokenTtlDays: 30,
    authAccessTokenTtlMinutes: 15,
    authJwtAudience: "test",
    authJwtIssuer: "test",
  } as Config;
  const auth = authServiceFactory(
    config,
    { KEVBOT_API_JWT_SECRET: "test-secret" } as Secrets,
    db as unknown as KevbotDb,
    users as unknown as UsersService,
  );
  const result = await auth.exchangeDiscord("discord-token", {});
  expect(result.userId).toBe(7);
  expect(result.accessToken).toBeTruthy();
  expect(users.patchUser).toHaveBeenCalledWith(7, 7, { discord_username: "known", discord_avatar_hash: null });
  expect(users.postUser).not.toHaveBeenCalled();
  expect(db.insertInto).toHaveBeenCalledWith("sessions");
});
