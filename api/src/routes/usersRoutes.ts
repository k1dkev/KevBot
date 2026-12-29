import express from "express";
import setIdFromUser from "../middlewares/setIdFromUser";
import { usersControllerFactory } from "../controllers/usersController";
import { UsersService } from "../services/usersService";
import { AuthMiddleware } from "../middlewares/auth";

export function usersRoutesFactory(auth: AuthMiddleware, usersService: UsersService) {
  const router = express.Router();
  const usersController = usersControllerFactory(usersService);
  router.get("/", auth.requireAuth, usersController.getUsers);
  router.get("/@me", auth.requireAuth, setIdFromUser, usersController.getUserById);
  router.get("/@me/greeting", auth.requireAuth, setIdFromUser, usersController.getGreeting);
  router.get("/@me/farewell", auth.requireAuth, setIdFromUser, usersController.getFarewell);
  router.get("/:id", auth.requireAuth, usersController.getUserById);
  router.get("/:id/greeting", auth.requireAuth, usersController.getGreeting);
  router.get("/:id/farewell", auth.requireAuth, usersController.getFarewell);
  router.patch("/@me", auth.requireAuth, setIdFromUser, usersController.patchUser);
  router.patch("/:id", auth.requireAuth, usersController.patchUser);
  router.put("/@me/greeting", auth.requireAuth, setIdFromUser, usersController.putGreeting);
  router.put("/@me/farewell", auth.requireAuth, setIdFromUser, usersController.putFarewell);
  router.put("/:id/greeting", auth.requireAuth, usersController.putGreeting);
  router.put("/:id/farewell", auth.requireAuth, usersController.putFarewell);
  return router;
}
