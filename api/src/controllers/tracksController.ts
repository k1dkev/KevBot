import { parseByteRange } from "../utils/byteRange";
import { Request, Response, NextFunction } from "express";
import { sendStream } from "../utils/sendStream";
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

  const getTrackDownloadById = async (req: Request, res: Response, next: NextFunction) => {
    const { id } = i32IdSchema.parse(req.params);
    const track = await tracksService.getTrackById(id);
    const file = await tracksService.getTrackFile(track);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Disposition", `attachment; filename="${track.name}.mp3"`);
    sendStream(file.createReadStream(), res, next);
  };

  const getTrackStreamById = async (req: Request, res: Response, next: NextFunction) => {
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
      res.setHeader("Content-Disposition", `inline; filename="${track.name}.mp3"`);
      res.setHeader("Accept-Ranges", "bytes");
    };

    const range = req.headers.range;
    if (!range) {
      setCommonHeadersHelper(res);
      res.setHeader("Content-Length", fileSize);
      res.status(StatusCodes.OK);
      sendStream(file.createReadStream(), res, next);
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
    sendStream(file.createReadStream({ start, end }), res, next);
  };

  const patchTrack = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const { name } = tracksSchemas.patchTrackBodySchema.parse(req.body);
    const user = getAuthenticatedUser(req);
    const updatedTrack = await tracksService.patchTrack(id, name, user.id);
    res.status(StatusCodes.OK).json(updatedTrack);
  };

  const postTrack = async (req: Request, res: Response) => {
    const file = req.file;
    let normalizedPath: string | undefined;
    try {
      const user = getAuthenticatedUser(req);
      const { name } = tracksSchemas.postTrackBodySchema.parse(req.body);

      if (!file) {
        throw Boom.badRequest("File is required");
      }

      const parsedPath = path.parse(file.path);
      normalizedPath = `${parsedPath.dir}/${parsedPath.name}-normalized${parsedPath.ext}`;
      const duration = await normalizeAudioUpload(config, file, normalizedPath);
      const track = await tracksService.postTrack(file.path, normalizedPath, name, duration, user.id);
      res.status(StatusCodes.CREATED).json(track);
    } finally {
      await Promise.all(
        [file?.path, normalizedPath].map(async (filePath) => {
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
    res.status(StatusCodes.OK).json(updatedTrack);
  };

  const restoreTrack = async (req: Request, res: Response) => {
    const { id } = i32IdSchema.parse(req.params);
    const { name } = tracksSchemas.restoreTrackBodySchema.parse(req.body);
    const user = getAuthenticatedUser(req);
    const updatedTrack = await tracksService.restoreTrack(id, user.id, name);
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
