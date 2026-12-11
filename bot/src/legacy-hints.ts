const replacements: Record<string, string> = {
  newcategory: "playlist!new <playlist>",
  delcategory: "playlist!delete <playlist>",
  addtocat: "playlist!add <playlist> <track> [track ...]",
  delfromcat: "playlist!remove <playlist> <track> [track ...]",
  setgreeting: "greeting!set <name> [--track|--playlist]",
  getgreeting: "greeting!get",
  delgreeting: "greeting!clear",
  setfarewell: "farewell!set <name> [--track|--playlist]",
  getfarewell: "farewell!get",
  delfarewell: "farewell!clear",
};

export function legacyHint(command: string, tokens: string[], prefix: string, postfix: string): string | undefined {
  if ((command === "pr" || command === "list") && tokens.length === 1) {
    const selector = tokens[0]!;
    const target = `${prefix}${command}${postfix}!`;
    if (selector === "all")
      return `The old all selector is no longer supported. Use ${target} for all tracks. No command was run.`;
    if (command === "list" && (selector === "cats" || selector === "categories"))
      return `Categories are now playlists. Use ${target}playlists. No command was run.`;
    if (command === "list" && selector === "emptycats")
      return "Listing only empty playlists is not supported. No command was run.";
    const current = new Set(["playlist", "playlists", "mostplayed", "myuploads", "playhistory", "uploadhistory"]);
    if (/^[a-z0-9]+$/.test(selector) && !current.has(selector))
      return `If this is a playlist, use ${target}playlist <name>. No command was run.`;
  }
  if (command === "addcatsto" || command === "delcatsfrom") {
    const action = command === "addcatsto" ? "add" : "remove";
    return `This command is no longer supported. Manage one playlist at a time: ${prefix}playlist${postfix}!${action} <playlist> <track>. No changes were made.`;
  }
  const replacement = replacements[command];
  if (replacement)
    return `This command is no longer supported. Use ${prefix}${replacement.replace("!", `${postfix}!`)}. No changes were made.`;
  if (command === "upload" && tokens.length && tokens[0] !== "name") {
    return `Adding an upload directly to playlists is no longer supported. Upload with ${prefix}upload${postfix}! and add it separately with ${prefix}playlist${postfix}!add <playlist> <track>. No changes were made.`;
  }
  return undefined;
}
