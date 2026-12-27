import express from "express";
import { AuthMiddleware } from "../middlewares/auth";
import { Config } from "../config/config";
import { SearchService } from "../services/searchService";
import { searchControllerFactory } from "../controllers/searchController";

export function searchRoutesFactory(config: Config, searchService: SearchService, auth: AuthMiddleware) {
  const router = express.Router();
  const controller = searchControllerFactory(config, searchService);

  router.get("/", auth.requireAuth, controller.search);

  return router;
}
