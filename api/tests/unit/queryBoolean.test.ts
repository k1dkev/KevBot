import type { Config } from "../../src/config/config";
import { playlistsSchemaFactory } from "../../src/schemas/playlistsSchemas";
import { searchSchemasFactory } from "../../src/schemas/searchSchemas";
import { tracksSchemasFactory } from "../../src/schemas/tracksSchemas";

const config = {
  maxTrackNameLength: 15,
  maxPlaylistNameLength: 45,
  maxResultsPerPage: 100,
  maxSearchQueryLength: 200,
} as Config;
const schemas = [
  tracksSchemasFactory(config).getTracksQuerySchema,
  playlistsSchemaFactory(config).getPlaylistsQuerySchema,
  searchSchemasFactory(config).searchQuerySchema,
];

test.each(schemas)("include_deleted accepts explicit boolean strings and defaults to false", (schema) => {
  expect(schema.parse({}).include_deleted).toBe(false);
  expect(schema.parse({ include_deleted: "false" }).include_deleted).toBe(false);
  expect(schema.parse({ include_deleted: "true" }).include_deleted).toBe(true);
  for (const value of ["0", "1", "no", "", ["true", "false"]])
    expect(schema.safeParse({ include_deleted: value }).success).toBe(false);
});
