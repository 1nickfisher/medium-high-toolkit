import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../reader/index.html", import.meta.url), "utf8");
const example = JSON.parse(await readFile(new URL("../examples/cookbook.json", import.meta.url)));
const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
const parse = runInNewContext(script + "\nreadBook", { document: { getElementById: () => ({}) } });
const pixel = { mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" };

test("legacy and photo exports load without modifying the input", () => {
  const v1 = { ...example, version: 1, recipes: example.recipes.map(({ photos, ...r }) => r) };
  assert.equal(parse(v1)[0].photos.length, 0);
  const v2 = structuredClone(example);
  v2.recipes[0].photos.push(pixel);
  assert.equal(parse(v2)[0].photos[0].data, pixel.data);
  assert.equal(example.recipes[0].photos.length, 0);
});

test("rejects incomplete exports, unknown versions and external photo references", () => {
  for (const patch of [{ recipeCount: 99 }, { version: 3 }, { format: "other" }]) {
    assert.throws(() => parse({ ...example, ...patch }));
  }
  for (const photos of [undefined, [{ url: "https://example.org/" }], [{ ...pixel, mediaType: "image/svg+xml" }]]) {
    const copy = structuredClone(example);
    copy.recipes[0].photos = photos;
    assert.throws(() => parse(copy));
  }
});
