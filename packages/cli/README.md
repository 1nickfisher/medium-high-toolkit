# `@recibee/cli`

Zero-dependency command-line client for [Medium High](https://mediumhigh.app). Manage saved recipes, import recipes from URLs or text, organize categories, and maintain grocery lists from your terminal or AI coding agents.

Requires **Node.js 22+** (uses native `fetch`). MIT licensed.

## Install from this repository

From the root of your local toolkit checkout, run the CLI directly or link it on your PATH.

```bash
node packages/cli/bin/recibee.mjs --help
npm install --global ./packages/cli
```

If you prefer to run without linking, replace `recibee` below with `node packages/cli/bin/recibee.mjs`.
For use as a JavaScript SDK, see [the API guide](../../docs/api.md).

## Authentication

Create a narrowly scoped personal API token in Medium High Settings.
Supply it as `RECIBEE_TOKEN` using a secret manager, or pipe it into the CLI to save it locally.

```bash
printf '%s\n' "$RECIBEE_TOKEN" | recibee auth login
```

Credentials are saved to `~/.config/recibee/config.json` (respecting `RECIBEE_CONFIG_DIR` and `XDG_CONFIG_HOME`) with strict `0700` directory and `0600` file permissions.

Check or clear authentication:

```bash
recibee auth status
recibee auth logout
```

### Environment overrides

Environment variables override stored config without writing to disk:

- `RECIBEE_TOKEN` — Bearer API token
- `RECIBEE_BASE_URL` — API origin (default: `https://mediumhigh.app`)
- `RECIBEE_CONFIG_DIR` — Override config directory path

## Alternate origins

Use `RECIBEE_BASE_URL` or `--base-url` only with an API you trust. The CLI sends its token to that origin. Use a separate config directory and a separate token for testing.

## Commands

### Recipes

```bash
recibee search [query] [--category <id>] [--limit <n>] [--json]
recibee get <id> [--scale <factor>] [--json]
recibee create (--file <path> | --stdin) [--json]
recibee update <id> (--file <path> | --stdin) [--json]
recibee delete <id> [--yes] [--json]
recibee photo upload <recipe-id> <file-or-url...> [--cover-index <n>] [--replace] [--json]
recibee photo select <recipe-id> (<photo-path> | --none) [--json]
```

### Import

```bash
recibee import <url> [--save] [--json]
recibee import --text <text|-> [--source-url <url>] [--save] [--json]
```

Without `--save`, `import` previews the extracted draft. With `--save`, it saves the recipe to your library (`POST /api/v1/recipes`).

### Categories

```bash
recibee categories [list] [--json]
recibee categories rename <id> <name> [--json]
recibee categories delete <id> [--json]
```

### Groceries

```bash
recibee groceries [list] [--json]
recibee groceries add <line...> [--json]
recibee groceries from-recipe <id> [--scale <factor>] [--json]
recibee groceries check <id> [--json]
recibee groceries uncheck <id> [--json]
recibee groceries delete <id> [--json]
recibee groceries clear [--json]
```

## Agent & scripting usage

- Pass `--json` on any command for machine-readable JSON on `stdout` (and structured JSON errors on `stderr`).
- Pass `--stdin` to `create` / `update` or `--text -` to `import` to avoid temp files.
- Pass `--yes` to `delete` in non-interactive environments.
- Exit codes: `0` success, `1` API/runtime failure, `2` invalid CLI usage.
