import express from "express";
import request from "supertest";
import { Readable } from "node:stream";
import { sendStream } from "../../src/utils/sendStream";
import { errorHandlerFactory } from "../../src/middlewares/errorHandler";

test("stream failure before headers returns a sanitized error instead of crashing", async () => {
  const app = express();
  app.get("/", (_req, res, next) => {
    const stream = new Readable({
      read() {
        this.destroy(new Error("storage secret canary"));
      },
    });
    sendStream(stream, res, next);
  });
  app.use(errorHandlerFactory(3_000_000));
  const response = await request(app).get("/").expect(500);
  expect(JSON.stringify(response.body)).not.toContain("canary");
});

test("streams audio bytes successfully", async () => {
  const app = express();
  app.get("/", (_req, res, next) => sendStream(Readable.from(["audio"]), res, next));
  const response = await request(app).get("/").expect(200);
  expect(response.text).toBe("audio");
});

test("stream failure after headers closes the response without writing a second response", async () => {
  const { PassThrough } = await import("node:stream");
  const source = new PassThrough();
  const destination = new PassThrough();
  const destroy = jest.spyOn(destination, "destroy");
  const response = Object.assign(destination, { headersSent: true }) as unknown as express.Response;
  const next = jest.fn();
  sendStream(source, response, next);
  source.destroy(new Error("storage interrupted"));
  await new Promise((resolve) => setImmediate(resolve));
  expect(destroy).toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
});
