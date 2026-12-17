#!/usr/bin/env node
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { migratePaprika } from "./paprika.mjs";
import { MAX_ARCHIVE_BYTES } from "./zip.mjs";

async function main(args) {
  if (args.length !== 2) {
    throw new Error(
      "Usage: node lib/migrate.mjs input.paprikarecipes output.json",
    );
  }
  const input = resolve(args[0]), output = resolve(args[1]);
  if (input === output) throw new Error("Input and output must differ.");
  const stat = await lstat(input);
  if (stat.size > MAX_ARCHIVE_BYTES) throw new Error("File is too large to import.");
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("Input must be a regular file.");
  }
  try {
    await lstat(output);
    throw new Error("Output already exists.");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (await realpath(input) === output) {
    throw new Error("Input and output must differ.");
  }
  const { bundle, skipped } = await migratePaprika(
    new Uint8Array(await readFile(input)),
  );
  if (!bundle.recipeCount) throw new Error("No valid recipes to migrate.");
  await writeFile(output, JSON.stringify(bundle, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  process.stderr.write(
    `Migrated ${bundle.recipeCount} recipe(s); skipped ${skipped.length}.\n`,
  );
  for (const item of skipped) {
    process.stderr.write(`Skipped ${JSON.stringify(item.entryName)}\n`);
  }
}
main(process.argv.slice(2)).catch((e) => {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
});
