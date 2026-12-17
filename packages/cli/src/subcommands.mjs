import {
  CliUsageError,
  parseScaleFactor,
  readStreamText,
} from "./args.mjs";
import {
  clearStoredToken,
  loadConfig,
  maskToken,
  normalizeBaseUrl,
  readStoredConfig,
  writeStoredConfig,
} from "./config.mjs";
import { formatCategories, formatGroceries } from "./format.mjs";

export function writeOut(stream, text) {
  stream.write(text.endsWith("\n") ? text : `${text}\n`);
}

export function printResult(stdout, jsonMode, data, humanText) {
  writeOut(stdout, jsonMode ? JSON.stringify(data, null, 2) : humanText);
}

export async function handleAuth(rest, values, io) {
  const sub = rest[0] ?? "status";
  if (sub === "login") {
    let token = typeof values.token === "string" ? values.token.trim() : "";
    if (!token && !io.isTTY) {
      token = (await readStreamText(io.stdin)).trim();
    }
    if (!token && io.isTTY) {
      token = (await io.prompt("Medium High API token: ")).trim();
    }
    if (!token) {
      throw new CliUsageError("Missing token. Pass --token <tok> or pipe via stdin.");
    }

    const stored = readStoredConfig(io.env);
    const next = { ...stored, token };
    if (values["base-url"]) {
      next.baseUrl = normalizeBaseUrl(values["base-url"]);
    }
    const configPath = writeStoredConfig(next, io.env);
    const effective = loadConfig(io.env, { baseUrl: values["base-url"] });
    printResult(
      io.stdout,
      values.json,
      { ok: true, baseUrl: effective.baseUrl, configPath },
      `Authenticated against ${effective.baseUrl} (saved to ${configPath}).`,
    );
    return;
  }

  if (sub === "status") {
    const cfg = loadConfig(io.env, { baseUrl: values["base-url"] });
    const status = {
      authenticated: Boolean(cfg.token),
      token: maskToken(cfg.token),
      tokenSource: cfg.tokenSource,
      baseUrl: cfg.baseUrl,
      baseUrlSource: cfg.baseUrlSource,
      configPath: cfg.configPath,
    };
    const human = status.authenticated
      ? `Authenticated (${status.token}, source: ${status.tokenSource}) -> ${status.baseUrl} (${status.baseUrlSource})`
      : `Not authenticated. Base URL: ${status.baseUrl}. Run \`recibee auth login\` or set RECIBEE_TOKEN.`;
    printResult(io.stdout, values.json, status, human);
    return;
  }

  if (sub === "logout") {
    const res = clearStoredToken(io.env);
    const human = res.removed
      ? `Removed stored token from ${res.configPath}.`
      : "No stored token found.";
    printResult(io.stdout, values.json, { ok: true, ...res }, human);
    return;
  }

  throw new CliUsageError(`Unknown auth subcommand: ${sub}`);
}

export async function handleCategories(rest, values, client, io) {
  const sub = rest[0] ?? "list";
  if (sub === "list") {
    const res = await client.listCategories();
    printResult(io.stdout, values.json, res, formatCategories(res));
    return;
  }
  if (sub === "rename") {
    const id = rest[1];
    const name = rest.slice(2).join(" ").trim();
    if (!id || !name) {
      throw new CliUsageError("Usage: recibee categories rename <id> <name>");
    }
    const res = await client.renameCategory(id, name);
    printResult(io.stdout, values.json, res, `Renamed category ${id} to "${name}".`);
    return;
  }
  if (sub === "delete") {
    const id = rest[1];
    if (!id) throw new CliUsageError("Usage: recibee categories delete <id>");
    const res = await client.deleteCategory(id);
    printResult(io.stdout, values.json, res ?? { ok: true, id }, `Deleted category ${id}.`);
    return;
  }
  throw new CliUsageError(`Unknown categories subcommand: ${sub}`);
}

export async function handleGroceries(rest, values, client, io) {
  const sub = rest[0] ?? "list";
  if (sub === "list") {
    const res = await client.listGroceries();
    printResult(io.stdout, values.json, res, formatGroceries(res));
    return;
  }
  if (sub === "add") {
    const line = rest.slice(1).join(" ").trim();
    if (!line) throw new CliUsageError("Usage: recibee groceries add <line...>");
    const res = await client.addGroceryItem({ line });
    printResult(io.stdout, values.json, res, `Added to groceries: ${line}`);
    return;
  }
  if (sub === "from-recipe") {
    const id = rest[1];
    if (!id) throw new CliUsageError("Usage: recibee groceries from-recipe <id> [--scale <factor>]");
    const scale = parseScaleFactor(values.scale);
    const res = await client.addGroceriesFromRecipe(id, { scale });
    printResult(io.stdout, values.json, res, `Added ingredients from recipe ${id} to groceries.`);
    return;
  }
  if (sub === "check" || sub === "uncheck") {
    const id = rest[1];
    if (!id) throw new CliUsageError(`Usage: recibee groceries ${sub} <id>`);
    const checked = sub === "check";
    const res = await client.setGroceryItemChecked(id, checked);
    printResult(
      io.stdout,
      values.json,
      res ?? { ok: true, id, checked },
      `${checked ? "Checked" : "Unchecked"} grocery item ${id}.`,
    );
    return;
  }
  if (sub === "delete" || sub === "remove") {
    const id = rest[1];
    if (!id) throw new CliUsageError(`Usage: recibee groceries ${sub} <id>`);
    const res = await client.deleteGroceryItem(id);
    printResult(io.stdout, values.json, res ?? { ok: true, id }, `Deleted grocery item ${id}.`);
    return;
  }
  if (sub === "clear") {
    const res = await client.clearCheckedGroceries();
    printResult(io.stdout, values.json, res ?? { ok: true }, "Cleared checked grocery items.");
    return;
  }
  throw new CliUsageError(`Unknown groceries subcommand: ${sub}`);
}
