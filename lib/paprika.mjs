import {
  parseIngredientLine,
  parseQuantity,
  stripListMarker,
} from "./ingredient.mjs";
import {
  decompressStream,
  isGzipBytes,
  isZipBytes,
  MAX_ARCHIVE_BYTES,
  MAX_ENTRY_BYTES,
  MAX_TOTAL_UNCOMPRESSED_BYTES,
  readZipEntries,
} from "./zip.mjs";
const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS = 8;
const text = (x) => typeof x === "string" ? x.trim() : "";
function httpUrl(raw) {
  try {
    const u = new URL(raw);
    return ["http:", "https:"].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}
export function parsePaprikaMinutes(raw) {
  const s = text(raw);
  if (!s) return null;
  const iso = s.match(
    /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?)?$/i,
  );
  if (iso && (iso[1] || iso[2] || iso[3])) {
    return Math.round(
      Number(iso[1] || 0) * 1440 + Number(iso[2] || 0) * 60 +
        Number(iso[3] || 0),
    );
  }
  if (/^\d+$/.test(s)) {
    return Number.isSafeInteger(Number(s)) ? Number(s) : null;
  }
  const part =
    "(?:\\d+\\s+)?\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?\\s?[½¼¾⅓⅔⅛⅜⅝⅞]?|[½¼¾⅓⅔⅛⅜⅝⅞]";
  const re = new RegExp(
    `(${part})(?:\\s*(?:[-–—]|\\bto\\b)\\s*${part})?\\s*(days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m)(?![a-z])`,
    "gi",
  );
  let total = 0, found = false;
  for (const m of s.matchAll(re)) {
    const n = parseQuantity(m[1]);
    if (n === null || n < 0) continue;
    found = true;
    total += n * (/^d/i.test(m[2]) ? 1440 : /^h/i.test(m[2]) ? 60 : 1);
  }
  return found && Number.isSafeInteger(Math.round(total))
    ? Math.round(total)
    : null;
}
function mediaType(bytes) {
  if (
    bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 &&
    bytes[2] === 255
  ) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
  ) return "image/png";
  if (
    bytes.length >= 12 && [82, 73, 70, 70].every((v, i) => bytes[i] === v) &&
    [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v)
  ) return "image/webp";
  return null;
}
export function decodePaprikaPhoto(raw) {
  if (typeof raw !== "string") return null;
  const base64 = raw.replace(/\s+/g, "");
  if (
    !base64 || base64.length > Math.ceil(PHOTO_MAX_BYTES * 4 / 3) + 16 ||
    !validBase64(base64)
  ) return null;
  try {
    const binary = atob(base64);
    if (!binary.length || binary.length > PHOTO_MAX_BYTES) return null;
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const mime = mediaType(bytes);
    return mime ? { mediaType: mime, data: base64 } : null;
  } catch {
    return null;
  }
}
function validBase64(value) {
  if (value.length % 4 !== 0) return false;
  let padding = 0;
  if (value.endsWith("==")) padding = 2;
  else if (value.endsWith("=")) padding = 1;
  for (let i = 0; i < value.length - padding; i++) {
    const c = value.charCodeAt(i);
    if (
      !((c >= 65 && c <= 90) || (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) || c === 43 || c === 47)
    ) return false;
  }
  return true;
}
function photos(raw) {
  const candidates = Array.isArray(raw.photos)
    ? raw.photos.slice(0, MAX_PHOTOS).map((p) =>
      p && typeof p === "object" ? p.data : null
    )
    : [];
  candidates.push(raw.photo_data);
  const seen = new Set(), out = [];
  for (const candidate of candidates) {
    const photo = decodePaprikaPhoto(candidate);
    if (photo && !seen.has(photo.data)) {
      seen.add(photo.data);
      out.push(photo);
    }
  }
  return out;
}
export function mapPaprikaJson(raw, index = 0) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Recipe payload must be a JSON object.");
  }
  const title = text(raw.name);
  if (!title) throw new Error("Recipe is missing a title.");
  const sourceUrl = httpUrl(text(raw.source_url)),
    source = text(raw.source),
    rawNotes = text(raw.notes);
  const notes = !sourceUrl && source && !rawNotes.includes(source)
    ? [rawNotes, `Source: ${source}`].filter(Boolean).join("\n\n")
    : rawNotes;
  const prepMinutes = parsePaprikaMinutes(raw.prep_time),
    cookMinutes = parsePaprikaMinutes(raw.cook_time);
  const totalMinutes = parsePaprikaMinutes(raw.total_time) ??
    (prepMinutes !== null || cookMinutes !== null
      ? (prepMinutes ?? 0) + (cookMinutes ?? 0)
      : null);
  const ingredients = [];
  for (
    const line of (typeof raw.ingredients === "string" ? raw.ingredients : "")
      .split(/\r?\n/)
  ) {
    if (!line.trim()) continue;
    const parsed = parseIngredientLine(line),
      valid = parsed.name.trim() &&
        (parsed.quantity === null || parsed.quantity > 0);
    ingredients.push(
      valid
        ? parsed
        : { quantity: null, unit: null, name: line.trim(), preparation: null },
    );
  }
  const steps = (typeof raw.directions === "string" ? raw.directions : "")
    .split(/\r?\n/).map((s) => stripListMarker(s)).filter(Boolean);
  const categories = [
    ...new Set(
      (Array.isArray(raw.categories) ? raw.categories : []).map(text).filter(
        Boolean,
      ),
    ),
  ];
  return {
    id: `paprika-${index + 1}`,
    title,
    description: text(raw.description),
    sourceUrl,
    yield: text(raw.servings) || null,
    prepMinutes,
    cookMinutes,
    totalMinutes,
    notes,
    categories,
    ingredients,
    steps,
    photos: photos(raw),
  };
}
export async function parsePaprikaFile(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new Error("File is empty or invalid.");
  }
  if (bytes.length > MAX_ARCHIVE_BYTES) {
    throw new Error("File is too large to import.");
  }
  const entries = isZipBytes(bytes)
    ? await readZipEntries(bytes)
    : [{ name: "recipe.paprikarecipe", data: bytes }];
  const candidates = entries.filter((e) =>
    /\.(?:paprikarecipe|json)$/i.test(e.name)
  );
  if (!candidates.length) throw new Error("No recipes were found.");
  const recipes = [], skipped = [];
  let totalDecoded = 0;
  for (const entry of candidates) {
    try {
      if (entry.data.length > MAX_ENTRY_BYTES) {
        throw new Error("Recipe entry exceeds the maximum allowed size.");
      }
      const remaining = MAX_TOTAL_UNCOMPRESSED_BYTES - totalDecoded;
      if (remaining <= 0) {
        throw new Error("Archive exceeds the maximum allowed total size.");
      }
      const data = isGzipBytes(entry.data)
        ? await decompressStream(
          entry.data,
          "gzip",
          Math.min(MAX_ENTRY_BYTES, remaining),
        )
        : entry.data;
      totalDecoded += data.length;
      if (totalDecoded > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error("Archive exceeds the maximum allowed total size.");
      }
      const raw = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(data).replace(
          /^\uFEFF/,
          "",
        ).trim(),
      );
      recipes.push(mapPaprikaJson(raw, recipes.length));
    } catch (error) {
      skipped.push({
        entryName: entry.name,
        reason: error instanceof Error
          ? error.message
          : "Invalid recipe entry.",
      });
    }
  }
  if (!isZipBytes(bytes) && !recipes.length) throw new Error(skipped[0].reason);
  return { recipes, skipped };
}
export async function migratePaprika(
  bytes,
  { exportedAt = new Date().toISOString() } = {},
) {
  if (!Number.isFinite(Date.parse(exportedAt))) {
    throw new Error("Invalid exportedAt timestamp.");
  }
  const { recipes, skipped } = await parsePaprikaFile(bytes);
  return {
    bundle: {
      format: "reci-bee-export",
      version: 2,
      exportedAt,
      recipeCount: recipes.length,
      recipes,
    },
    skipped,
  };
}
