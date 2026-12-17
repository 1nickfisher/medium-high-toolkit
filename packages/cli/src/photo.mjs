import { readFileSync } from "node:fs";
import { CliUsageError } from "./args.mjs";
import { printResult } from "./subcommands.mjs";

function sniffLocalMime(bytes, filePath) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  throw new CliUsageError(`Unsupported image file "${filePath}". Provide a JPEG, PNG, or WebP.`);
}

export async function handlePhoto(rest, values, client, io) {
  const sub = rest[0];
  if (sub === "upload") {
    const recipeId = rest[1];
    const sources = rest.slice(2);
    if (!recipeId || sources.length === 0) {
      throw new CliUsageError(
        "Usage: recibee photo upload <recipe-id> <file-or-url...> [--cover-index <n>] [--replace]",
      );
    }

    let coverIndex;
    if (values["cover-index"] !== undefined) {
      const parsed = Number(values["cover-index"]);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed >= sources.length) {
        throw new CliUsageError(`--cover-index must be an integer between 0 and ${sources.length - 1}.`);
      }
      coverIndex = parsed;
    }

    const entries = sources.map((src) => {
      if (/^https?:\/\//i.test(src)) {
        return { kind: "url", url: src };
      }
      let buf;
      try {
        buf = readFileSync(src);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new CliUsageError(`Failed to read image file ${src}: ${msg}`);
      }
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const mimeType = sniffLocalMime(bytes, src);
      return { kind: "file", bytes, mimeType };
    });

    const localFiles = entries.filter((e) => e.kind === "file");
    let uploadedSlots = [];
    if (localFiles.length > 0) {
      const prepared = await client.prepareRecipePhotoUploads(recipeId, {
        files: localFiles.map((f) => ({ mimeType: f.mimeType })),
      });
      uploadedSlots = Array.isArray(prepared?.uploads) ? prepared.uploads : [];
      if (uploadedSlots.length !== localFiles.length) {
        throw new Error("Server did not return expected number of upload URLs.");
      }
      for (let i = 0; i < localFiles.length; i++) {
        await client.putSignedUpload(
          uploadedSlots[i].uploadUrl,
          localFiles[i].bytes,
          localFiles[i].mimeType,
        );
      }
    }

    let slotIdx = 0;
    const photos = entries.map((entry) =>
      entry.kind === "url"
        ? { url: entry.url }
        : { uploadedPath: uploadedSlots[slotIdx++].photoPath },
    );

    const payload = {
      photos,
      ...(coverIndex !== undefined ? { coverIndex } : {}),
      ...(values.replace ? { replaceExisting: true } : {}),
    };
    const res = await client.uploadRecipePhotos(recipeId, payload);
    const total = Array.isArray(res?.photos) ? res.photos.length : photos.length;
    printResult(
      io.stdout,
      values.json,
      res,
      `Uploaded ${photos.length} photo(s) to recipe ${recipeId} (${total} option(s) stored; active cover: ${res?.activePhotoPath ?? "set"}).`,
    );
    return;
  }

  if (sub === "select") {
    const recipeId = rest[1];
    const clear = Boolean(values.none);
    const photoPath = clear ? null : rest[2];
    if (!recipeId || (!clear && !photoPath)) {
      throw new CliUsageError("Usage: recibee photo select <recipe-id> (<photo-path> | --none)");
    }
    const res = await client.updateRecipe(recipeId, { photoPath });
    printResult(
      io.stdout,
      values.json,
      res,
      clear
        ? `Cleared active cover photo for recipe ${recipeId}.`
        : `Selected cover photo ${photoPath} for recipe ${recipeId}.`,
    );
    return;
  }

  throw new CliUsageError("Usage: recibee photo <upload | select> ...");
}
