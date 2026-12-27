import { Request, Response } from "express";
import * as playsSchemas from "../schemas/playsSchemas";
import { StatusCodes } from "http-status-codes";
import { PlaysService } from "../services/playsService";
import { getAuthenticatedUser } from "../utils/getAuthenticatedUser";

export function playsControllerFactory(playsService: PlaysService) {
  const reportPlayback = async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const event = playsSchemas.playbackEventBodySchema.parse(req.body);
    const result = await playsService.reportPlayback(
      event,
      user.id,
      user.role === "bot" ? "discord_bot" : "user_session",
    );
    res.status(result.duplicate ? StatusCodes.OK : StatusCodes.CREATED).json(result);
  };

  return {
    reportPlayback,
  };
}
