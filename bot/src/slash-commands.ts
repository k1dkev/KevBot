import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { commands, helpSelectors } from "./commands.js";

type Choice = { name: string; value: string };
type StringOption = {
  kind: "string";
  name: string;
  description: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  choices?: Choice[];
};
type IntegerOption = {
  kind: "integer";
  name: string;
  description: string;
  required?: boolean;
  minValue?: number;
  maxValue?: number;
};
type AttachmentOption = { kind: "attachment"; name: string; description: string; required?: boolean };
type OptionSpec = StringOption | IntegerOption | AttachmentOption;
type CommandSpec = { name: string; description: string; options?: OptionSpec[] };

const sourceChoices: Choice[] = [
  { name: "All tracks", value: "all" },
  { name: "Most played", value: "mostplayed" },
  { name: "My uploads", value: "myuploads" },
  { name: "Play history", value: "playhistory" },
  { name: "Upload history", value: "uploadhistory" },
];
const searchTypeChoices: Choice[] = [
  { name: "Tracks and playlists", value: "both" },
  { name: "Tracks", value: "tracks" },
  { name: "Playlists", value: "playlists" },
];
const option = {
  string: (name: string, description: string, required = false, extra: Partial<StringOption> = {}): StringOption => ({
    kind: "string",
    name,
    description,
    required,
    ...extra,
  }),
  integer: (
    name: string,
    description: string,
    required = false,
    extra: Partial<IntegerOption> = {},
  ): IntegerOption => ({
    kind: "integer",
    name,
    description,
    required,
    ...extra,
  }),
};

const commandSpecs: CommandSpec[] = [
  {
    name: "p",
    description: "Play an exact track in your voice channel.",
    options: [option.string("track", "Track name", true, { maxLength: 15 })],
  },
  {
    name: "pr",
    description: "Play a random track from a typed source or playlist.",
    options: [
      option.string("source", "Built-in library source", false, { choices: sourceChoices }),
      option.string("playlist", "Playlist name", false, { maxLength: 45 }),
      option.integer("length", "Ranked/history pool length (1–100)", false, { minValue: 1, maxValue: 100 }),
    ],
  },
  {
    name: "raid",
    description: "Play a track in a numbered guild voice channel.",
    options: [
      option.string("track", "Track name", true, { maxLength: 15 }),
      option.integer("channel_number", "1-based voice channel number", true, { minValue: 1 }),
    ],
  },
  {
    name: "list",
    description: "List tracks, a playlist, or typed play/upload history.",
    options: [
      option.string("source", "Built-in library source", false, {
        choices: [...sourceChoices, { name: "Playlists", value: "playlists" }],
      }),
      option.string("playlist", "Playlist name", false, { maxLength: 45 }),
      option.integer("limit", "Results per page (1–100)", false, { minValue: 1, maxValue: 100 }),
      option.integer("page", "Page number", false, { minValue: 1, maxValue: 1000000 }),
    ],
  },
  {
    name: "search",
    description: "Search tracks and playlists.",
    options: [
      option.string("query", "Words to search for", true, { minLength: 1, maxLength: 100 }),
      option.string("type", "Choose tracks, playlists, or both", false, { choices: searchTypeChoices }),
    ],
  },
  {
    name: "upload",
    description: "Upload an MP3 with an optional track name.",
    options: [
      { kind: "attachment", name: "file", description: "MP3 file", required: true },
      option.string("name", "Optional track name", false, { maxLength: 15 }),
    ],
  },
  {
    name: "help",
    description: "Show bot commands.",
    options: [
      option.string("topic", "Help selector", false, {
        choices: helpSelectors.map((value) => ({ name: value, value })),
      }),
    ],
  },
  ...(["greeting", "farewell"] as const).map((name): CommandSpec => ({
    name,
    description: `Manage your ${name}.`,
    options: [
      option.string("action", "Choose an action", true, {
        choices: ["set", "get", "clear"].map((value) => ({ name: value, value })),
      }),
      option.string("name", "Track or playlist name", false, { maxLength: 45 }),
      option.string("type", "Disambiguate track or playlist", false, {
        choices: ["track", "playlist"].map((value) => ({ name: value, value })),
      }),
    ],
  })),
  {
    name: "track",
    description: "Rename or delete a track.",
    options: [
      option.string("action", "Choose an action", true, {
        choices: ["rename", "delete"].map((value) => ({ name: value, value })),
      }),
      option.string("name", "Current track name", true, { maxLength: 15 }),
      option.string("new_name", "New name for rename", false, { maxLength: 15 }),
    ],
  },
  {
    name: "playlist",
    description: "Manage playlists.",
    options: [
      option.string("action", "Choose an action", true, {
        choices: ["new", "delete", "add", "remove", "list"].map((value) => ({ name: value, value })),
      }),
      option.string("name", "Playlist name", false, { maxLength: 45 }),
      option.string("tracks", "Space-separated track names", false, { maxLength: 1500 }),
      option.string("confirm", "Confirm deletion", false, { choices: [{ name: "Confirm", value: "yes" }] }),
    ],
  },
];

function buildCommand(spec: CommandSpec) {
  const builder = new SlashCommandBuilder().setName(spec.name).setDescription(spec.description);
  for (const item of spec.options ?? []) {
    if (item.kind === "string") {
      builder.addStringOption((commandOption) => {
        commandOption
          .setName(item.name)
          .setDescription(item.description)
          .setRequired(item.required ?? false);
        if (item.minLength !== undefined) commandOption.setMinLength(item.minLength);
        if (item.maxLength !== undefined) commandOption.setMaxLength(item.maxLength);
        if (item.choices) commandOption.addChoices(...item.choices);
        return commandOption;
      });
    } else if (item.kind === "integer") {
      builder.addIntegerOption((commandOption) => {
        commandOption
          .setName(item.name)
          .setDescription(item.description)
          .setRequired(item.required ?? false);
        if (item.minValue !== undefined) commandOption.setMinValue(item.minValue);
        if (item.maxValue !== undefined) commandOption.setMaxValue(item.maxValue);
        return commandOption;
      });
    } else {
      builder.addAttachmentOption((commandOption) =>
        commandOption
          .setName(item.name)
          .setDescription(item.description)
          .setRequired(item.required ?? false),
      );
    }
  }
  return builder.toJSON();
}

const expectedNames = new Set([...commands.map(({ name }) => name)].sort());
if (commandSpecs.length !== expectedNames.size || commandSpecs.some(({ name }) => !expectedNames.has(name)))
  throw new Error("Slash-command definitions must cover each registered command exactly once.");

export const slashCommandDefinitions = commandSpecs.map(buildCommand);

function splitNames(value: string | null): string[] {
  return value?.trim().split(/\s+/).filter(Boolean) ?? [];
}

function sourceTokens(interaction: ChatInputCommandInteraction, list = false): string[] {
  const source = interaction.options.getString("source");
  const playlist = interaction.options.getString("playlist");
  const length = interaction.options.getInteger(list ? "limit" : "length");
  if (source && playlist) throw new Error("Choose a source or playlist, not both.");
  const tokens = playlist ? ["playlist", playlist] : source && source !== "all" ? [source] : [];
  if (length !== null) tokens.push(...(list ? ["--limit", String(length)] : [String(length)]));
  return tokens;
}

export function slashCommandTokens(interaction: ChatInputCommandInteraction): string[] {
  const get = (name: string) => interaction.options.getString(name, true);
  switch (interaction.commandName) {
    case "p":
      return [get("track")];
    case "pr":
      return sourceTokens(interaction);
    case "list": {
      const tokens = sourceTokens(interaction, true);
      const page = interaction.options.getInteger("page");
      if (page != null) tokens.push("--page", String(page));
      return tokens;
    }
    case "search":
      return [get("query"), `type:${interaction.options.getString("type") ?? "both"}`];
    case "raid":
      return [get("track"), String(interaction.options.getInteger("channel_number", true))];
    case "upload": {
      const name = interaction.options.getString("name");
      return name ? ["name", name] : [];
    }
    case "help":
      return [interaction.options.getString("topic") ?? helpSelectors[0]];
    case "greeting":
    case "farewell": {
      const action = get("action");
      const name = interaction.options.getString("name");
      const type = interaction.options.getString("type");
      return [action, ...(type ? [type] : []), ...(name ? [name] : [])];
    }
    case "track": {
      const action = get("action");
      const name = get("name");
      const newName = interaction.options.getString("new_name");
      return [action, name, ...(newName ? [newName] : [])];
    }
    case "playlist": {
      const action = get("action");
      const name = interaction.options.getString("name");
      const tracks = interaction.options.getString("tracks");
      const confirm = interaction.options.getString("confirm");
      return [action, ...(name ? [name] : []), ...splitNames(tracks), ...(confirm ? ["--confirm"] : [])];
    }
    default:
      return [];
  }
}
