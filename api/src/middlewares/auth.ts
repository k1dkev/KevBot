import { Request, Response, NextFunction } from "express";
import Boom from "@hapi/boom";
import { AuthService } from "../services/authService";
import { readStreamCookie } from "../utils/streamCookie";

export function authMiddlewareFactory(authService: AuthService) {
  const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) {
      throw Boom.unauthorized("Access token is missing");
    }
    const context = await authService.verifyToken(token);
    if (!context.userId) throw Boom.forbidden("Resolve a Discord actor before acting on library resources");
    req.auth = context;
    next();
  };

  const requireStreamAuth = async (req: Request, res: Response, next: NextFunction) => {
    const authorization = req.headers.authorization;
    const token = authorization ? authorization.match(/^Bearer (\S+)$/i)?.[1] : readStreamCookie(req);
    if (!token) throw Boom.unauthorized("Access token is missing");
    const context = await authService.verifyToken(token);
    if (!context.userId) throw Boom.forbidden("Resolve a Discord actor before streaming");
    req.auth = context;
    next();
  };

  const requireBotService = async (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw Boom.unauthorized("Bot service token is missing");
    const context = await authService.verifyToken(token);
    if (context.role !== "bot" || context.userId !== undefined) {
      throw Boom.forbidden("Only the bot service can resolve actors");
    }
    req.auth = context;
    next();
  };

  return {
    requireAuth,
    requireStreamAuth,
    requireBotService,
  };
}

export type AuthMiddleware = ReturnType<typeof authMiddlewareFactory>;
