import { Request, Response } from "express";
import { Config } from "../config/config";

const name = "kevbot_stream_access";
const path = "/v1/tracks";

export function readStreamCookie(req: Request): string | undefined {
  const value = req.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!value) return undefined;
  try {
    return decodeURIComponent(value.slice(name.length + 1));
  } catch {
    return undefined;
  }
}

export function setStreamCookie(res: Response, config: Config, token: string) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: "lax",
    path,
    maxAge: config.authAccessTokenTtlMinutes * 60 * 1000,
  });
}

export function clearStreamCookie(res: Response, config: Config) {
  res.clearCookie(name, { httpOnly: true, secure: config.secureCookies, sameSite: "lax", path });
}
