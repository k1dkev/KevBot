import type { NextFunction, Response } from "express";
import type { Readable } from "node:stream";
import * as Boom from "@hapi/boom";

/** Forward a storage stream without allowing asynchronous errors to escape. */
export function sendStream(stream: Readable, res: Response, next: NextFunction): void {
  stream.once("error", () => {
    if (res.headersSent) res.destroy();
    else next(Boom.internal("Audio stream failed"));
  });
  res.once("close", () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
}
