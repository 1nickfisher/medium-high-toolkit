import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

export class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliUsageError";
  }
}

export const CLI_VERSION = "1.0.0";

export const HELP_TEXT = `recibee — Reci-bee CLI

Usage:
  recibee auth login [--token <tok>] [--base-url <url>]
  recibee auth status [--json]
  recibee auth logout [--json]

  recibee search [query] [--category <id>] [--limit <n>] [--json]
  recibee get <id> [--scale <factor>] [--json]
  recibee create (--file <path> | --stdin) [--json]
  recibee update <id> (--file <path> | --stdin) [--json]
  recibee delete <id> [--yes] [--json]
  recibee photo upload <recipe-id> <file-or-url...> [--cover-index <n>] [--replace] [--json]
  recibee photo select <recipe-id> (<photo-path> | --none) [--json]
  recibee import (<url> | --text <text|-> [--source-url <url>]) [--save] [--json]

  recibee categories [list | rename <id> <name> | delete <id>] [--json]
  recibee groceries [list | add <line...> | from-recipe <id> [--scale <factor>] | check <id> | uncheck <id> | clear | delete <id>] [--json]

Global options:
  --base-url <url>   Override API base URL (env: RECIBEE_BASE_URL)
  --json             Output JSON
  -h, --help         Show help
  -v, --version      Show version
`;

const OPTIONS = {
  json: { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
  "base-url": { type: "string" },
  token: { type: "string" },
  category: { type: "string" },
  limit: { type: "string" },
  scale: { type: "string" },
  file: { type: "string", short: "f" },
  stdin: { type: "boolean", default: false },
  yes: { type: "boolean", short: "y", default: false },
  text: { type: "string" },
  "source-url": { type: "string" },
  save: { type: "boolean", default: false },
  "cover-index": { type: "string" },
  replace: { type: "boolean", default: false },
  none: { type: "boolean", default: false },
};

/** Parses CLI argv using Node's strict parseArgs. */
export function parseCliArgs(argv) {
  try {
    return parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    throw new CliUsageError(err instanceof Error ? err.message : String(err));
  }
}

export function parsePositiveInt(raw, flagName) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new CliUsageError(`${flagName} must be a positive integer.`);
  }
  return n;
}

export function parseScaleFactor(raw) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new CliUsageError("--scale must be a positive number.");
  }
  return n;
}

/** Reads all UTF-8 text from a readable stream. */
export async function readStreamText(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Reads and parses a JSON object from --file or --stdin. */
export async function readJsonInput(values, stdin) {
  const hasFile = typeof values.file === "string" && values.file !== "";
  const hasStdin = Boolean(values.stdin);
  if (hasFile === hasStdin) {
    throw new CliUsageError("Specify exactly one of --file <path> or --stdin.");
  }

  let raw;
  if (hasFile) {
    try {
      raw = readFileSync(values.file, "utf8");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CliUsageError(`Failed to read file ${values.file}: ${msg}`);
    }
  } else {
    raw = await readStreamText(stdin);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliUsageError("Input is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new CliUsageError("Input JSON must be an object.");
  }
  return parsed;
}
