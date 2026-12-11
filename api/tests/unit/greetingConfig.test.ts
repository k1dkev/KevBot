import { configFactory } from "../../src/config/config";

const originalEnv = process.env;
beforeEach(() => {
  process.env = {
    NODE_ENV: "test",
    DB_CONNECTION_STRING: "mysql://user:password@localhost/test",
    GCP_API_ENDPOINT: "http://localhost:4443",
    GCP_TRACKS_BUCKET_NAME: "test",
    KEVBOT_API_ADDRESS: "localhost",
    KEVBOT_API_JWT_SECRET: "test",
    KEVBOT_API_PORT: "3000",
    BOT_AUTH_API_KEY: "test",
    DISCORD_OAUTH2_CLIENT_ID: "test",
    DISCORD_OAUTH2_CLIENT_SECRET: "test",
    DISCORD_OAUTH2_REDIRECT_URI: "http://localhost/callback",
  };
});
afterEach(() => {
  process.env = originalEnv;
  jest.restoreAllMocks();
});

test("greeting limit defaults to disabled and supports a positive fractional value", () => {
  expect(configFactory().config.maxGreetingDurationInSeconds).toBeUndefined();
  process.env.GREETING_MAX_DURATION_SECONDS = "";
  expect(configFactory().config.maxGreetingDurationInSeconds).toBeUndefined();
  process.env.GREETING_MAX_DURATION_SECONDS = "3.5";
  expect(configFactory().config.maxGreetingDurationInSeconds).toBe(3.5);
});

test.each(["0", "-1", "16", "NaN", "garbage"])("invalid greeting limit %s fails configuration", (value) => {
  process.env.GREETING_MAX_DURATION_SECONDS = value;
  jest.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("invalid config");
  });
  expect(() => configFactory()).toThrow("invalid config");
});
