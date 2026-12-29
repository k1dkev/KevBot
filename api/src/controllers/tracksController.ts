import { stripAudioMetadata } from "../utils/audioUtils";
import { parseByteRange } from "../utils/byteRange";
import { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { normalizeAudioUpload } from "../services/audioService";
import { i32IdSchema } from "../schemas/sharedSchemas";
import { StatusCodes } from "http-status-codes";
import * as Boom from "@hapi/boom";
import { getAuthenticatedUser } from "../utils/getAuthenticatedUser";
import { Config } from "../config/config";
import { TracksService } from "../services/tracksService";
import { tracksSchemasFactory } from "../schemas/tracksSchemas";
import { getLogger } from "../logging/context";

export function tracksControllerFactory(config: Config, tracksService: TracksService) {
  const tracksSchemas = tracksSchemasFactory(config);

  const getTracks = async (req: Request, res: Response) => {
    const query = tracksSchemas.getTracksQuerySchema.parse(req.query);
    const tracks = await tracksService.getTracks(query);
    res.status(StatusCodes.OK).json(tracks);
  };

  const getTrackById = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const track = await tracksService.getTrackById(id);
    res.status(StatusCodes.OK).json(track);
  };

  const getTrackDownloadById = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const track = await tracksService.getTrackById(id);
    const file = await tracksService.getTrackFile(track);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Disposition", `attachment; filename="${track.name}.mp3"`);
    file
      .createReadStream()
      .on("error", () => {
        throw Boom.internal("Error downloading the file");
      })
      .pipe(res);
  };

  const getTrackStreamById = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const track = await tracksService.getTrackById(id);
    const file = await tracksService.getTrackFile(track);

    const [metadata] = await file.getMetadata();
    if (metadata.size === undefined) {
      throw Boom.internal("Track fileSize is undefined");
    }
    const fileSize = Number(metadata.size);
    if (!Number.isSafeInteger(fileSize) || fileSize <= 0) throw Boom.internal("Invalid track file size");

    const setCommonHeadersHelper = (res: Response) => {
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Disposition", `inline; filename="${track.name}.mp3"`);
      res.setHeader("Accept-Ranges", "bytes");
    };

    const range = req.headers.range;
    if (!range) {
      setCommonHeadersHelper(res);
      res.setHeader("Content-Length", fileSize);
      res.status(StatusCodes.OK);
      file.createReadStream().pipe(res);
      return;
    }

    const parsed = parseByteRange(range, fileSize);
    if (!parsed) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      throw Boom.rangeNotSatisfiable("Requested range not satisfiable");
    }
    const { start, end } = parsed;
    const chunkSize = end - start + 1;

    setCommonHeadersHelper(res);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
    res.setHeader("Content-Length", chunkSize);
    res.status(StatusCodes.PARTIAL_CONTENT);
    file.createReadStream({ start, end }).pipe(res);
  };

  const patchTrack = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const { name } = tracksSchemas.patchTrackBodySchema.parse(req.body);
    const user = getAuthenticatedUser(req);
    const updatedTrack = await tracksService.patchTrack(id, name, user.id);
    getLogger().info({ actor_user_id: user.id, actor_type: user.role, track_id: id }, "audit.track.rename");
    res.status(StatusCodes.OK).json(updatedTrack);
  };

  const postTrack = async (req: Request, res: Response) => {
    const file = req.file;
    let normalizedPath: string | undefined;
    let sanitizedOriginalPath: string | undefined;
    try {
      const user = getAuthenticatedUser(req);
      const { name } = tracksSchemas.postTrackBodySchema.parse(req.body);

      if (!file) {
        throw Boom.badRequest("File is required");
      }

      const parsedPath = path.parse(file.path);
      normalizedPath = `${parsedPath.dir}/${parsedPath.name}-normalized${parsedPath.ext}`;
      const duration = await normalizeAudioUpload(config, file, normalizedPath);
      sanitizedOriginalPath = `${parsedPath.dir}/${parsedPath.name}-original${parsedPath.ext}`;
      await stripAudioMetadata(file.path, sanitizedOriginalPath);
      const track = await tracksService.postTrack(sanitizedOriginalPath, normalizedPath, name, duration, user.id);
      getLogger().info({ actor_user_id: user.id, actor_type: user.role, track_id: track.id }, "audit.track.upload");
      res.status(StatusCodes.CREATED).json(track);
    } finally {
      await Promise.all(
        [file?.path, normalizedPath, sanitizedOriginalPath].map(async (filePath) => {
          if (filePath) {
            await fs.promises.rm(filePath, { force: true }).catch((error) => {
              getLogger().warn({ component: "uploads", err: error }, "upload.cleanup.failed");
            });
          }
        }),
      );
    }
  };

  const deleteTrack = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const user = getAuthenticatedUser(req);
    const updatedTrack = await tracksService.deleteTrack(id, user.id);
    getLogger().info({ actor_user_id: user.id, actor_type: user.role, track_id: id }, "audit.track.delete");
    res.status(StatusCodes.OK).json(updatedTrack);
  };

  const restoreTrack = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const { name } = tracksSchemas.restoreTrackBodySchema.parse(req.body);
    const user = getAuthenticatedUser(req);
    const updatedTrack = await tracksService.restoreTrack(id, user.id, name);
    getLogger().info({ actor_user_id: user.id, actor_type: user.role, track_id: id }, "audit.track.restore");
    res.status(StatusCodes.OK).json(updatedTrack);
  };

  return {
    getTracks,
    getTrackById,
    getTrackDownloadById,
    getTrackStreamById,
    patchTrack,
    postTrack,
    deleteTrack,
    restoreTrack,
  };
}
