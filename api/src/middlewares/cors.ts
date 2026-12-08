import type { RequestHandler } from "express";

export function corsFactory(origins: readonly string[]): RequestHandler {
  const allowed = new Set(origins.filter(Boolean));
  return (req, res, next) => {
    // Responses vary even when the request has no Origin or it is not allowed.
    res.vary("Origin");
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
      res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  };
}
