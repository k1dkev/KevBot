import express from "express";
import request from "supertest";
import { corsFactory } from "../../src/middlewares/cors";

function app() {
  const instance = express();
  instance.use(corsFactory(["https://kevbot.example"]));
  instance.get("/", (_req, res) => {
    res.send("ok");
  });
  return instance;
}

test("allows configured origin with credentials and handles preflight", async () => {
  const response = await request(app()).options("/").set("Origin", "https://kevbot.example").expect(204);
  expect(response.headers["access-control-allow-origin"]).toBe("https://kevbot.example");
  expect(response.headers["access-control-allow-credentials"]).toBe("true");
  expect(response.headers.vary).toContain("Origin");
});

test.each([undefined, "https://attacker.example"])(
  "nonallowed origin %s is not reflected and varies",
  async (origin) => {
    const req = request(app()).get("/");
    if (origin) req.set("Origin", origin);
    const response = await req.expect(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    expect(response.headers.vary).toContain("Origin");
  },
);
