import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  formatQuantity,
  parseIngredientLine,
  parseQuantity,
} from "../lib/ingredient.mjs";
import { convertUnit } from "../lib/units.mjs";
import {
  mapPaprikaJson,
  migratePaprika,
  parsePaprikaFile,
} from "../lib/paprika.mjs";
const run = promisify(execFile);
const enc = new TextEncoder();
function zip(name, data) {
  const n = enc.encode(name),
    d = data instanceof Uint8Array ? data : enc.encode(data);
  const local = new Uint8Array(30 + n.length + d.length),
    central = new Uint8Array(46 + n.length),
    end = new Uint8Array(22);
  const l = new DataView(local.buffer),
    c = new DataView(central.buffer),
    e = new DataView(end.buffer);
  l.setUint32(0, 0x04034b50, true);
  l.setUint32(18, d.length, true);
  l.setUint32(22, d.length, true);
  l.setUint16(26, n.length, true);
  local.set(n, 30);
  local.set(d, 30 + n.length);
  c.setUint32(0, 0x02014b50, true);
  c.setUint32(20, d.length, true);
  c.setUint32(24, d.length, true);
  c.setUint16(28, n.length, true);
  central.set(n, 46);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, 1, true);
  e.setUint16(10, 1, true);
  e.setUint32(12, central.length, true);
  e.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}
const png = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000000100000001",
  "hex",
).toString("base64");
const fixture = {
  name: "Sample Soup",
  ingredients: "1½ cups water\n2 cloves garlic\n1-2 tsp salt",
  directions: "1. Simmer.\n2. Serve.",
  servings: "2",
  prep_time: "10 min",
  cook_time: "PT1H",
  categories: ["Soup", "Soup"],
  photo_data: png,
  source_url: "javascript:bad()",
};
test("quantities and ingredient lines", () => {
  assert.equal(parseQuantity("1⅜"), 1.375);
  assert.equal(parseQuantity("2 1/2"), 2.5);
  assert.equal(parseQuantity("1/0"), null);
  assert.equal(formatQuantity(1.5), "1½");
  assert.equal(formatQuantity(0.333), "⅓");
  assert.deepEqual(parseIngredientLine("1½ cups water"), {
    quantity: 1.5,
    unit: "cups",
    name: "water",
    preparation: null,
  });
  assert.equal(parseIngredientLine("1-2 tsp salt").quantity, null);
});
test("compatible units only", () => {
  assert.equal(convertUnit(1, "cup", "tbsp"), 16);
  assert.equal(convertUnit(1, "lb", "oz"), 16);
  assert.equal(convertUnit(500, "ml", "l"), 0.5);
  assert.equal(convertUnit(1, "cup", "ml"), 236.5882365);
  assert.equal(convertUnit(1, "pound", "gram"), 453.59237);
  assert.ok(convertUnit(0.000001, "tsp", "ml") > 0);
  assert.equal(convertUnit(1, "cup", "g"), null);
  assert.equal(convertUnit(Infinity, "cup", "ml"), null);
  assert.equal(convertUnit(1, "__proto__", "cup"), null);
  assert.equal(convertUnit(1, "constructor", "constructor"), null);
});
test("validates a one megabyte embedded photo without rejecting it", () => {
  const bytes = Buffer.alloc(1024 * 1024);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
  const image = mapPaprikaJson({
    name: "Photo fixture",
    photo_data: bytes.toString("base64"),
  });
  assert.equal(image.photos[0].data.length, bytes.toString("base64").length);
  assert.equal(image.photos[0].mediaType, "image/png");
});
test("Paprika maps to v2 with embedded photo and safe URL", async () => {
  const { bundle, skipped } = await migratePaprika(
    enc.encode(JSON.stringify(fixture)),
    { exportedAt: "2026-01-01T00:00:00.000Z" },
  );
  assert.equal(skipped.length, 0);
  assert.equal(bundle.version, 2);
  assert.equal(bundle.recipeCount, 1);
  assert.equal(bundle.recipes[0].photos[0].mediaType, "image/png");
  assert.equal(bundle.recipes[0].photos[0].data, png);
  assert.equal(bundle.recipes[0].sourceUrl, null);
  assert.equal(bundle.recipes[0].totalMinutes, 70);
  assert.equal(bundle.recipes[0].ingredients[0].quantity, 1.5);
  assert.deepEqual(bundle.recipes[0].categories, ["Soup"]);
});
test("gzipped single and ZIP archive skip invalid JSON", async () => {
  assert.equal(
    (await parsePaprikaFile(gzipSync(Buffer.from(JSON.stringify(fixture)))))
      .recipes.length,
    1,
  );
  const archive = zip("one.paprikarecipe", JSON.stringify(fixture));
  assert.equal((await parsePaprikaFile(archive)).recipes.length, 1);
  const bad = {
    ...fixture,
    photo_data: "not-image",
    photos: [{ data: "junk" }],
  };
  assert.deepEqual(mapPaprikaJson(bad).photos, []);
});
test("ZIP oversized entry declaration is rejected", async () => {
  const archive = zip("one.paprikarecipe", "{}");
  const offset = archive.length - 22 - ("one.paprikarecipe".length + 46);
  new DataView(archive.buffer).setUint32(offset + 24, 21 * 1024 * 1024, true);
  await assert.rejects(parsePaprikaFile(archive), /maximum allowed size/);
});
test("nested gzip output remains bounded", async () => {
  const compressed = gzipSync(Buffer.from(JSON.stringify({
    name: "Large fixture",
    description: "x".repeat(21 * 1024 * 1024),
  })));
  const archive = zip("large.paprikarecipe", compressed);
  const parsed = await parsePaprikaFile(archive);
  assert.equal(parsed.recipes.length, 0);
  assert.match(parsed.skipped[0].reason, /maximum allowed size/);
});
test("migration command refuses overwrite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mh-test-"));
  try {
    const input = join(dir, "input.paprikarecipe"),
      output = join(dir, "output.json");
    await writeFile(input, JSON.stringify(fixture));
    await run(process.execPath, [resolve("lib/migrate.mjs"), input, output]);
    assert.equal(JSON.parse(await readFile(output, "utf8")).version, 2);
    await assert.rejects(
      run(process.execPath, [resolve("lib/migrate.mjs"), input, output]),
      /Output already exists/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
