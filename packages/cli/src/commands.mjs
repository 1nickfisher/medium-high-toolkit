import { createInterface } from "node:readline/promises";
import {
  CLI_VERSION,
  CliUsageError,
  HELP_TEXT,
  parseCliArgs,
  parsePositiveInt,
  parseScaleFactor,
  readJsonInput,
  readStreamText,
} from "./args.mjs";
import { RecibeeApiError, createClient } from "./client.mjs";
import { loadConfig } from "./config.mjs";
import {
  draftToRecipeInput,
  formatImportResult,
  formatRecipe,
  formatSearchResults,
  unwrapRecipe,
} from "./format.mjs";
import {
  handleAuth,
  handleCategories,
  handleGroceries,
  printResult,
  writeOut,
} from "./subcommands.mjs";
import { handlePhoto } from "./photo.mjs";

async function defaultPrompt(question, stdin, stderr) {
  const rl = createInterface({ input: stdin, output: stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

async function handleImport(rest, values, client, io) {
  const hasUrl = rest.length > 0;
  const hasText = values.text !== undefined;
  if (hasUrl === hasText) {
    throw new CliUsageError("Provide either <url> or --text <text|->.");
  }

  let payload;
  if (hasUrl) {
    payload = { url: rest[0] };
  } else {
    const text = values.text === "-" ? await readStreamText(io.stdin) : values.text;
    if (!text.trim()) throw new CliUsageError("Import --text cannot be empty.");
    payload = values["source-url"] ? { text, sourceUrl: values["source-url"] } : { text };
  }

  const imported = await client.importRecipe(payload);
  if (!values.save) {
    printResult(io.stdout, values.json, imported, formatImportResult(imported));
    return;
  }

  if (imported && typeof imported === "object" && imported.ok === false) {
    throw new RecibeeApiError(imported.message ?? imported.reason ?? "Import failed.", {
      status: 422,
      code: imported.reason ?? "import_failed",
      details: imported,
    });
  }

  const savedRecipe = imported?.recipe
    ? imported.recipe
    : unwrapRecipe(await client.createRecipe(draftToRecipeInput(imported?.draft ?? imported)));

  const combined = { ...(imported ?? {}), saved: true, recipe: savedRecipe };
  printResult(
    io.stdout,
    values.json,
    combined,
    `Imported and saved recipe: ${savedRecipe?.title ?? "Untitled"} (${savedRecipe?.id ?? "ok"})`,
  );
}

/**
 * Executes the Reci-bee CLI and returns a numeric process exit code.
 * @param {string[]} argv
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   stdin?: NodeJS.ReadableStream,
 *   stdout?: NodeJS.WritableStream,
 *   stderr?: NodeJS.WritableStream,
 *   fetchImpl?: typeof fetch,
 *   isTTY?: boolean,
 *   prompt?: (q: string) => Promise<string>,
 * }} [deps]
 * @returns {Promise<number>}
 */
export async function runCli(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const stdin = deps.stdin ?? process.stdin;
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const isTTY = deps.isTTY ?? Boolean(stdin.isTTY);
  const io = {
    env,
    stdin,
    stdout,
    stderr,
    isTTY,
    prompt: deps.prompt ?? ((q) => defaultPrompt(q, stdin, stderr)),
  };

  let jsonMode = argv.includes("--json");
  try {
    const { values, positionals } = parseCliArgs(argv);
    jsonMode = Boolean(values.json);

    if (values.version) {
      writeOut(stdout, CLI_VERSION);
      return 0;
    }
    if (values.help || positionals.length === 0) {
      writeOut(stdout, HELP_TEXT.trimEnd());
      return 0;
    }

    const [cmd, ...rest] = positionals;
    if (cmd === "auth") {
      await handleAuth(rest, values, io);
      return 0;
    }

    const cfg = loadConfig(env, { baseUrl: values["base-url"] });
    const client = createClient({
      baseUrl: cfg.baseUrl,
      token: cfg.token,
      fetchImpl: deps.fetchImpl,
    });

    if (cmd === "search") {
      const q = rest.join(" ").trim() || undefined;
      const limit = parsePositiveInt(values.limit, "--limit");
      const res = await client.searchRecipes({ q, category: values.category, limit });
      printResult(stdout, jsonMode, res, formatSearchResults(res));
      return 0;
    }
    if (cmd === "get") {
      const id = rest[0];
      if (!id) throw new CliUsageError("Usage: recibee get <id> [--scale <factor>]");
      const scale = parseScaleFactor(values.scale);
      const res = await client.getRecipe(id, { scale });
      printResult(stdout, jsonMode, res, formatRecipe(res));
      return 0;
    }
    if (cmd === "create") {
      const payload = await readJsonInput(values, stdin);
      const res = await client.createRecipe(payload);
      const recipe = unwrapRecipe(res);
      printResult(stdout, jsonMode, res, `Created recipe: ${recipe?.title ?? "Untitled"} (${recipe?.id ?? "ok"})`);
      return 0;
    }
    if (cmd === "update") {
      const id = rest[0];
      if (!id) throw new CliUsageError("Usage: recibee update <id> (--file <path> | --stdin)");
      const payload = await readJsonInput(values, stdin);
      const res = await client.updateRecipe(id, payload);
      const recipe = unwrapRecipe(res);
      printResult(stdout, jsonMode, res, `Updated recipe: ${recipe?.title ?? id} (${recipe?.id ?? id})`);
      return 0;
    }
    if (cmd === "delete") {
      const id = rest[0];
      if (!id) throw new CliUsageError("Usage: recibee delete <id> [--yes]");
      if (!values.yes) {
        if (!isTTY) {
          throw new CliUsageError("Refusing to delete without --yes in non-interactive mode.");
        }
        const answer = (await io.prompt(`Delete recipe ${id}? [y/N] `)).trim().toLowerCase();
        if (answer !== "y" && answer !== "yes") {
          writeOut(stderr, "Aborted.");
          return 1;
        }
      }
      const res = await client.deleteRecipe(id);
      printResult(stdout, jsonMode, res ?? { ok: true, id }, `Deleted recipe ${id}.`);
      return 0;
    }
    if (cmd === "photo" || cmd === "photos") {
      await handlePhoto(rest, values, client, io);
      return 0;
    }
    if (cmd === "import") {
      await handleImport(rest, values, client, io);
      return 0;
    }
    if (cmd === "categories") {
      await handleCategories(rest, values, client, io);
      return 0;
    }
    if (cmd === "groceries") {
      await handleGroceries(rest, values, client, io);
      return 0;
    }

    throw new CliUsageError(`Unknown command: ${cmd}. Run \`recibee --help\` for usage.`);
  } catch (err) {
    const isUsage = err instanceof CliUsageError;
    if (jsonMode) {
      const body =
        err instanceof RecibeeApiError
          ? { error: err.code ?? "api_error", message: err.message, status: err.status }
          : { error: isUsage ? "invalid_usage" : "error", message: err instanceof Error ? err.message : String(err) };
      writeOut(stderr, JSON.stringify(body));
    } else {
      const msg = err instanceof RecibeeApiError ? err.format() : err instanceof Error ? err.message : String(err);
      writeOut(stderr, `Error: ${msg}`);
    }
    return isUsage ? 2 : 1;
  }
}
