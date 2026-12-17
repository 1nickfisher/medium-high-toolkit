import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createClient, RecibeeApiError } from "../src/client.mjs";
import { runCli } from "../src/commands.mjs";
import { loadConfig, resolveConfigPath } from "../src/config.mjs";

const execFileAsync = promisify(execFile);
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(TEST_DIR, "../bin/recibee.mjs");

function makeCapture() {
  let out = "";
  const stream = new Writable({
    write(chunk, _enc, cb) {
      out += chunk.toString("utf8");
      cb();
    },
  });
  return {
    stream,
    read: () => out,
  };
}

function makeStdin(text = "") {
  return Readable.from(text ? [Buffer.from(text, "utf8")] : []);
}

describe("@recibee/cli", () => {
  let server;
  let baseUrl;
  let requests = [];
  let nextResponse = null;
  let tmpRoot;

  before(async () => {
    tmpRoot = mkdtempSync(path.join(os.tmpdir(), "recibee-cli-test-"));
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const rawBuf = Buffer.concat(chunks);
        if (req.method === "PUT" && req.url.startsWith("/signed-upload/")) {
          requests.push({
            method: req.method,
            url: req.url,
            headers: req.headers,
            byteLength: rawBuf.length,
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        const rawBody = rawBuf.toString("utf8");
        const parsedBody = rawBody ? JSON.parse(rawBody) : null;
        requests.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: parsedBody,
        });

        if (nextResponse) {
          const { status, body } = nextResponse;
          nextResponse = null;
          res.writeHead(status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(body));
          return;
        }

        if (req.headers.authorization !== "Bearer test-token-123456") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized", message: "Invalid API token" }));
          return;
        }

        const u = new URL(req.url, baseUrl);
        res.setHeader("Content-Type", "application/json");

        if (req.method === "GET" && u.pathname === "/api/v1/recipes") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              recipes: [
                {
                  id: "r-1",
                  title: "Lemon Pasta",
                  totalMinutes: 20,
                  categories: [{ id: "c-1", name: "Dinner" }],
                },
              ],
            }),
          );
          return;
        }

        if (req.method === "GET" && u.pathname === "/api/v1/recipes/r-1") {
          const scale = u.searchParams.get("scale");
          res.writeHead(200);
          res.end(
            JSON.stringify({
              id: "r-1",
              title: "Lemon Pasta",
              yield: scale ? `${Number(scale) * 2} servings` : "2 servings",
              ingredients: [
                { quantity: scale ? 2 * Number(scale) : 2, unit: "tbsp", name: "butter", preparation: null },
              ],
              steps: [{ position: 1, instruction: "Boil pasta." }],
            }),
          );
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/recipes") {
          res.writeHead(201);
          res.end(JSON.stringify({ id: "r-new", ...parsedBody }));
          return;
        }

        if (req.method === "PATCH" && u.pathname === "/api/v1/recipes/r-1") {
          res.writeHead(200);
          res.end(JSON.stringify({ id: "r-1", title: parsedBody.title ?? "Lemon Pasta", photoPath: parsedBody.photoPath ?? null }));
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/recipes/r-1/photos/upload-url") {
          const files = parsedBody.files ?? [{ mimeType: "image/png" }];
          res.writeHead(200);
          res.end(
            JSON.stringify({
              recipeId: "r-1",
              uploads: files.map((f, idx) => ({
                photoPath: `u-1/r-1/opt-${idx + 1}.png`,
                uploadUrl: `${baseUrl}/signed-upload/opt-${idx + 1}.png`,
                mimeType: f.mimeType,
                method: "PUT",
                headers: { "Content-Type": f.mimeType },
              })),
            }),
          );
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/recipes/r-1/photos") {
          const photos = parsedBody.photos ?? [];
          const paths = photos.map((p, idx) => p.uploadedPath ?? `u-1/r-1/url-${idx + 1}.jpg`);
          const active = paths[parsedBody.coverIndex ?? 0] ?? null;
          res.writeHead(201);
          res.end(
            JSON.stringify({
              activePhotoPath: active,
              photos: paths.map((p) => ({ photoPath: p, url: `${baseUrl}/${p}`, isCover: p === active })),
              recipe: { id: "r-1", title: "Lemon Pasta", photoPath: active, photoPaths: paths },
            }),
          );
          return;
        }

        if (req.method === "DELETE" && u.pathname === "/api/v1/recipes/r-1") {
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, id: "r-1" }));
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/import") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              ok: true,
              source: "ai",
              draft: {
                title: "Garlic Toast",
                description: "Crispy toast",
                sourceUrl: parsedBody.sourceUrl ?? parsedBody.url ?? "",
                yield: "2 slices",
                prepMinutes: 5,
                cookMinutes: 5,
                totalMinutes: 10,
                ingredientLines: ["2 slices bread", "1 clove garlic, minced"],
                stepLines: ["Toast bread and rub with garlic."],
                imageUrls: [],
              },
            }),
          );
          return;
        }

        if (req.method === "GET" && u.pathname === "/api/v1/categories") {
          res.writeHead(200);
          res.end(JSON.stringify({ categories: [{ id: "c-1", name: "Dinner" }] }));
          return;
        }

        if (req.method === "PATCH" && u.pathname === "/api/v1/categories/c-1") {
          res.writeHead(200);
          res.end(JSON.stringify({ id: "c-1", name: parsedBody.name }));
          return;
        }

        if (req.method === "DELETE" && u.pathname === "/api/v1/categories/c-1") {
          res.writeHead(204);
          res.end();
          return;
        }

        if (req.method === "GET" && u.pathname === "/api/v1/groceries") {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              items: [{ id: "g-1", name: "milk", quantity: 2, unit: "cups", checked: false }],
            }),
          );
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/groceries/items") {
          res.writeHead(201);
          res.end(JSON.stringify({ item: { id: "g-2", line: parsedBody.line } }));
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/groceries/from-recipe") {
          res.writeHead(200);
          res.end(JSON.stringify({ added: 3, recipeId: parsedBody.recipeId, scale: parsedBody.scale ?? 1 }));
          return;
        }

        if (req.method === "PATCH" && u.pathname === "/api/v1/groceries/items/g-1") {
          res.writeHead(200);
          res.end(JSON.stringify({ id: "g-1", checked: parsedBody.checked }));
          return;
        }

        if (req.method === "DELETE" && u.pathname === "/api/v1/groceries/items/g-1") {
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, id: "g-1" }));
          return;
        }

        if (req.method === "POST" && u.pathname === "/api/v1/groceries/clear-checked") {
          res.writeHead(200);
          res.end(JSON.stringify({ cleared: 1 }));
          return;
        }

        res.writeHead(404);
        res.end(JSON.stringify({ error: "not_found", message: `No route for ${req.method} ${u.pathname}` }));
      });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  async function execCli(args, opts = {}) {
    requests = [];
    const stdout = makeCapture();
    const stderr = makeCapture();
    const code = await runCli(args, {
      env: opts.env ?? { RECIBEE_CONFIG_DIR: path.join(tmpRoot, "default-cfg") },
      stdin: makeStdin(opts.stdin ?? ""),
      stdout: stdout.stream,
      stderr: stderr.stream,
      isTTY: opts.isTTY ?? false,
      prompt: opts.prompt,
    });
    return { code, stdout: stdout.read(), stderr: stderr.read(), requests };
  }

  it("writes config with 0700 dir and 0600 file permissions and respects XDG / env overrides", async () => {
    const xdgDir = path.join(tmpRoot, "xdg-home");
    const env = { XDG_CONFIG_HOME: xdgDir };

    const login = await execCli(
      ["auth", "login", "--base-url", baseUrl, "--json"],
      { env, stdin: "test-token-123456\n" },
    );
    assert.equal(login.code, 0);
    const loginJson = JSON.parse(login.stdout);
    assert.equal(loginJson.ok, true);
    assert.equal(loginJson.baseUrl, baseUrl);

    const cfgPath = resolveConfigPath(env);
    assert.equal(cfgPath, path.join(xdgDir, "recibee", "config.json"));
    assert.equal(statSync(path.dirname(cfgPath)).mode & 0o777, 0o700);
    assert.equal(statSync(cfgPath).mode & 0o777, 0o600);

    const statusStored = await execCli(["auth", "status", "--json"], { env });
    assert.equal(statusStored.code, 0);
    const statusObj = JSON.parse(statusStored.stdout);
    assert.equal(statusObj.authenticated, true);
    assert.equal(statusObj.tokenSource, "config");
    assert.equal(statusObj.token, "test...3456");

    const overridden = loadConfig({
      ...env,
      RECIBEE_TOKEN: "env-override-token",
      RECIBEE_BASE_URL: "https://selfhosted.example.com/",
    });
    assert.equal(overridden.token, "env-override-token");
    assert.equal(overridden.tokenSource, "env");
    assert.equal(overridden.baseUrl, "https://selfhosted.example.com");
    assert.equal(overridden.baseUrlSource, "env");

    const logout = await execCli(["auth", "logout", "--json"], { env });
    assert.equal(logout.code, 0);
    assert.equal(JSON.parse(logout.stdout).removed, true);

    const statusAfter = await execCli(["auth", "status", "--json"], { env });
    assert.equal(JSON.parse(statusAfter.stdout).authenticated, false);
  });

  it("handles recipe search, get, create, update, and delete", async () => {
    const env = { RECIBEE_TOKEN: "test-token-123456", RECIBEE_BASE_URL: baseUrl };

    const searchRes = await execCli(
      ["search", "lemon", "--category", "c-1", "--limit", "5", "--json"],
      { env },
    );
    assert.equal(searchRes.code, 0);
    assert.equal(searchRes.requests[0].url, "/api/v1/recipes?q=lemon&category=c-1&limit=5");
    assert.equal(JSON.parse(searchRes.stdout).recipes[0].id, "r-1");

    const getRes = await execCli(["get", "r-1", "--scale", "2", "--json"], { env });
    assert.equal(getRes.code, 0);
    assert.equal(getRes.requests[0].url, "/api/v1/recipes/r-1?scale=2");
    assert.equal(JSON.parse(getRes.stdout).yield, "4 servings");

    const recipeFile = path.join(tmpRoot, "recipe.json");
    writeFileSync(recipeFile, JSON.stringify({ title: "Toast", ingredients: [], steps: ["Toast"] }));
    const createRes = await execCli(["create", "--file", recipeFile, "--json"], { env });
    assert.equal(createRes.code, 0);
    assert.equal(createRes.requests[0].method, "POST");
    assert.equal(JSON.parse(createRes.stdout).id, "r-new");

    const updateRes = await execCli(
      ["update", "r-1", "--stdin", "--json"],
      { env, stdin: JSON.stringify({ title: "Bright Lemon Pasta" }) },
    );
    assert.equal(updateRes.code, 0);
    assert.equal(updateRes.requests[0].method, "PATCH");
    assert.equal(JSON.parse(updateRes.stdout).title, "Bright Lemon Pasta");

    const deleteDenied = await execCli(["delete", "r-1"], { env, isTTY: false });
    assert.equal(deleteDenied.code, 2);
    assert.match(deleteDenied.stderr, /--yes/);

    const deleteOk = await execCli(["delete", "r-1", "--yes", "--json"], { env });
    assert.equal(deleteOk.code, 0);
    assert.equal(deleteOk.requests[0].method, "DELETE");
    assert.equal(deleteOk.requests[0].url, "/api/v1/recipes/r-1");

    const opt1 = path.join(tmpRoot, "opt-1.png");
    const opt2 = path.join(tmpRoot, "opt-2.png");
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    writeFileSync(opt1, pngMagic);
    writeFileSync(opt2, pngMagic);

    const photoUp = await execCli(["photo", "upload", "r-1", opt1, opt2, "--json"], { env });
    assert.equal(photoUp.code, 0);
    assert.equal(photoUp.requests.length, 4);
    assert.equal(photoUp.requests[0].url, "/api/v1/recipes/r-1/photos/upload-url");
    assert.equal(photoUp.requests[1].method, "PUT");
    assert.equal(photoUp.requests[2].method, "PUT");
    assert.equal(photoUp.requests[3].url, "/api/v1/recipes/r-1/photos");
    const photoUpJson = JSON.parse(photoUp.stdout);
    assert.equal(photoUpJson.activePhotoPath, "u-1/r-1/opt-1.png");
    assert.equal(photoUpJson.recipe.photoPaths.length, 2);

    const photoSel = await execCli(["photo", "select", "r-1", "u-1/r-1/opt-2.png", "--json"], { env });
    assert.equal(photoSel.code, 0);
    assert.deepEqual(photoSel.requests[0].body, { photoPath: "u-1/r-1/opt-2.png" });
  });

  it("handles import url, --text -, --source-url, and --save", async () => {
    const env = { RECIBEE_TOKEN: "test-token-123456", RECIBEE_BASE_URL: baseUrl };

    const urlRes = await execCli(["import", "https://example.com/pasta", "--json"], { env });
    assert.equal(urlRes.code, 0);
    assert.deepEqual(urlRes.requests[0].body, { url: "https://example.com/pasta" });

    const textSaveRes = await execCli(
      ["import", "--text", "-", "--source-url", "https://example.com/toast", "--save", "--json"],
      { env, stdin: "Garlic Toast\n2 slices bread\n1 clove garlic\n" },
    );
    assert.equal(textSaveRes.code, 0);
    assert.equal(textSaveRes.requests.length, 2);
    assert.equal(textSaveRes.requests[0].url, "/api/v1/import");
    assert.equal(textSaveRes.requests[0].body.sourceUrl, "https://example.com/toast");
    assert.equal(textSaveRes.requests[1].url, "/api/v1/recipes");
    assert.equal(textSaveRes.requests[1].body.ingredients[1].preparation, "minced");
    assert.equal(JSON.parse(textSaveRes.stdout).recipe.id, "r-new");
  });

  it("handles category and grocery commands", async () => {
    const env = { RECIBEE_TOKEN: "test-token-123456", RECIBEE_BASE_URL: baseUrl };

    const catList = await execCli(["categories", "--json"], { env });
    assert.equal(catList.code, 0);
    assert.equal(JSON.parse(catList.stdout).categories[0].name, "Dinner");

    const catRename = await execCli(["categories", "rename", "c-1", "Weeknight", "Meals", "--json"], { env });
    assert.equal(catRename.code, 0);
    assert.deepEqual(catRename.requests[0].body, { name: "Weeknight Meals" });

    const catDel = await execCli(["categories", "delete", "c-1"], { env });
    assert.equal(catDel.code, 0);
    assert.equal(catDel.requests[0].method, "DELETE");

    const grocList = await execCli(["groceries", "list"], { env });
    assert.equal(grocList.code, 0);
    assert.match(grocList.stdout, /\[ \] g-1\s+2 cups milk/);

    const grocAdd = await execCli(["groceries", "add", "2", "cups", "milk", "--json"], { env });
    assert.equal(grocAdd.code, 0);
    assert.deepEqual(grocAdd.requests[0].body, { line: "2 cups milk" });

    const grocRecipe = await execCli(["groceries", "from-recipe", "r-1", "--scale", "1.5", "--json"], { env });
    assert.equal(grocRecipe.code, 0);
    assert.deepEqual(grocRecipe.requests[0].body, { recipeId: "r-1", scale: 1.5 });

    const grocCheck = await execCli(["groceries", "check", "g-1", "--json"], { env });
    assert.equal(grocCheck.code, 0);
    assert.deepEqual(grocCheck.requests[0].body, { checked: true });

    const grocUncheck = await execCli(["groceries", "uncheck", "g-1", "--json"], { env });
    assert.equal(grocUncheck.code, 0);
    assert.deepEqual(grocUncheck.requests[0].body, { checked: false });

    const grocDel = await execCli(["groceries", "delete", "g-1", "--json"], { env });
    assert.equal(grocDel.code, 0);
    assert.equal(grocDel.requests[0].method, "DELETE");

    const grocClear = await execCli(["groceries", "clear", "--json"], { env });
    assert.equal(grocClear.code, 0);
    assert.equal(grocClear.requests[0].url, "/api/v1/groceries/clear-checked");
  });

  it("surfaces server { error, message } cleanly and exits non-zero", async () => {
    const badAuth = await execCli(
      ["search"],
      { env: { RECIBEE_TOKEN: "wrong", RECIBEE_BASE_URL: baseUrl } },
    );
    assert.equal(badAuth.code, 1);
    assert.match(badAuth.stderr, /unauthorized: Invalid API token/);

    nextResponse = { status: 429, body: { error: "quota_exceeded", message: "Monthly import limit reached" } };
    const quotaJson = await execCli(
      ["import", "https://example.com/a", "--json"],
      { env: { RECIBEE_TOKEN: "test-token-123456", RECIBEE_BASE_URL: baseUrl } },
    );
    assert.equal(quotaJson.code, 1);
    const errPayload = JSON.parse(quotaJson.stderr);
    assert.equal(errPayload.error, "quota_exceeded");
    assert.equal(errPayload.message, "Monthly import limit reached");
    assert.equal(errPayload.status, 429);

    const noToken = await execCli(
      ["search"],
      { env: { RECIBEE_CONFIG_DIR: path.join(tmpRoot, "empty-cfg"), RECIBEE_BASE_URL: baseUrl } },
    );
    assert.equal(noToken.code, 1);
    assert.match(noToken.stderr, /not_authenticated/);
  });

  it("supports injectable fetchImpl, help/version, TTY delete prompt, and usage errors", async () => {
    const calls = [];
    const client = createClient({
      baseUrl: "https://recipes.example.com/",
      token: "tok-inject",
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ categories: [] }), { status: 200 });
      },
    });
    const cats = await client.listCategories();
    assert.deepEqual(cats, { categories: [] });
    assert.equal(calls[0].url, "https://recipes.example.com/api/v1/categories");
    assert.equal(calls[0].init.headers.Authorization, "Bearer tok-inject");

    const netClient = createClient({
      baseUrl: "https://recipes.example.com",
      token: "tok-inject",
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    await assert.rejects(
      () => netClient.listCategories(),
      (err) => err instanceof RecibeeApiError && err.code === "network_error" && /ECONNREFUSED/.test(err.message),
    );

    const help = await execCli(["--help"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /recibee auth login/);

    const ver = await execCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), "1.0.0");

    const badFlag = await execCli(["search", "--bogus"]);
    assert.equal(badFlag.code, 2);

    const env = { RECIBEE_TOKEN: "test-token-123456", RECIBEE_BASE_URL: baseUrl };
    const ttyAborted = await execCli(["delete", "r-1"], {
      env,
      isTTY: true,
      prompt: async () => "n",
    });
    assert.equal(ttyAborted.code, 1);
    assert.equal(ttyAborted.requests.length, 0);

    const ttyConfirmed = await execCli(["delete", "r-1"], {
      env,
      isTTY: true,
      prompt: async () => "y",
    });
    assert.equal(ttyConfirmed.code, 0);
    assert.equal(ttyConfirmed.requests[0].method, "DELETE");
  });

  it("runs bin/recibee.mjs as a subprocess against the loopback server", async () => {
    const { stdout } = await execFileAsync(
      process.execPath,
      [BIN_PATH, "search", "lemon", "--json"],
      {
        env: {
          ...process.env,
          RECIBEE_TOKEN: "test-token-123456",
          RECIBEE_BASE_URL: baseUrl,
        },
      },
    );
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.recipes[0].title, "Lemon Pasta");
  });
});
