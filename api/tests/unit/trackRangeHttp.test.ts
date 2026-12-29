import express from "express";
import request from "supertest";
import { Readable } from "node:stream";
import { tracksControllerFactory } from "../../src/controllers/tracksController";
import { errorHandlerFactory } from "../../src/middlewares/errorHandler";
import type { TracksService } from "../../src/services/tracksService";
import type { Config } from "../../src/config/config";

function app() {
  const bytes = Buffer.from("0123456789");
  const file = {
    getMetadata: async () => [{ size: bytes.length }],
    createReadStream: ({ start, end }: { start: number; end: number }) => Readable.from(bytes.subarray(start, end + 1)),
  };
  const service = { getTrackById: async () => ({ name: "clip" }), getTrackFile: async () => file };
  const controller = tracksControllerFactory({ maxTrackNameLength: 15 } as Config, service as unknown as TracksService);
  const result = express();
  result.get("/tracks/:id", controller.getTrackStreamById);
  result.use(errorHandlerFactory(3_000_000));
  return result;
}

test("single-byte stream responses include an accurate range", async () => {
  const response = await request(app()).get("/tracks/1").set("Range", "bytes=0-0").expect(206);
  expect(response.headers["cache-control"]).toBe("private, no-store");
  expect(response.headers["content-range"]).toBe("bytes 0-0/10");
  expect(response.headers["content-length"]).toBe("1");
  expect(response.body).toEqual(Buffer.from("0"));
});

test("unsatisfiable ranges return 416 and the resource size", async () => {
  const response = await request(app()).get("/tracks/1").set("Range", "bytes=10-").expect(416);
  expect(response.headers["content-range"]).toBe("bytes */10");
});
