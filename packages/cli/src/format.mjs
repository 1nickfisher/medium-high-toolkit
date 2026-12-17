const UNICODE_FRACTIONS = {
  "½": "1/2",
  "¼": "1/4",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
};

const KNOWN_UNITS = new Set([
  "cup", "cups", "tbsp", "tsp", "g", "kg", "ml", "l", "oz", "lb", "lbs",
  "slice", "slices", "clove", "cloves", "can", "cans", "stick", "sticks", "pinch",
]);

function parseQuantityToken(raw) {
  const mixed = raw.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const num = Number(mixed[2]);
    const den = Number(mixed[3]);
    return den > 0 ? whole + num / den : null;
  }
  const frac = raw.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const num = Number(frac[1]);
    const den = Number(frac[2]);
    return den > 0 ? num / den : null;
  }
  const dec = Number(raw);
  return Number.isFinite(dec) && dec > 0 ? dec : null;
}

/** Parses one ingredient string into `{ quantity, unit, name, preparation }`. */
export function parseIngredientLine(line) {
  const normalized = String(line)
    .trim()
    .replace(/^(?:[-*•–—]\s+|\d+[.)]\s+)/, "")
    .replace(/(\d)\s*([½¼¾⅓⅔])/g, (_, d, g) => `${d} ${UNICODE_FRACTIONS[g]}`)
    .replace(/[½¼¾⅓⅔]/g, (g) => UNICODE_FRACTIONS[g])
    .trim();

  const match = normalized.match(/^((?:\d+\s+)?\d+\s*\/\s*\d+|\d*\.?\d+)\s+(.+)$/);
  const quantity = match ? parseQuantityToken(match[1]) : null;
  if (!match || quantity === null) {
    return { quantity: null, unit: null, name: normalized, preparation: null };
  }

  const rest = match[2].trim();
  const [head = "", ...tail] = rest.split(/\s+/);
  const bare = head.replace(/\.$/, "");
  const unit = KNOWN_UNITS.has(bare.toLowerCase()) ? bare : null;
  const rawName = (unit === null ? rest : tail.join(" ")).replace(/^of\s+/i, "").trim();
  const commaIdx = rawName.indexOf(",");
  if (commaIdx > 0) {
    const name = rawName.slice(0, commaIdx).trim();
    const prep = rawName.slice(commaIdx + 1).trim();
    return { quantity, unit, name, preparation: prep || null };
  }
  return { quantity, unit, name: rawName, preparation: null };
}

/** Converts an import draft payload into a create-recipe body. */
export function draftToRecipeInput(draft) {
  const ingredientLines = Array.isArray(draft.ingredientLines) ? draft.ingredientLines : [];
  const stepLines = Array.isArray(draft.stepLines) ? draft.stepLines : [];
  const imageUrls = Array.isArray(draft.imageUrls)
    ? draft.imageUrls.filter((u) => typeof u === "string" && u.trim() !== "").slice(0, 4)
    : [];
  return {
    title: draft.title || "Untitled Recipe",
    description: draft.description ?? "",
    sourceUrl: draft.sourceUrl ?? null,
    yield: draft.yield ?? null,
    prepMinutes: draft.prepMinutes ?? null,
    cookMinutes: draft.cookMinutes ?? null,
    totalMinutes: draft.totalMinutes ?? null,
    notes: "",
    photoPath: null,
    ...(imageUrls.length > 0 ? { photoUrls: imageUrls } : {}),
    ingredients: ingredientLines.map(parseIngredientLine).filter((i) => i.name !== ""),
    steps: stepLines.map((s) => String(s).trim()).filter(Boolean),
    categoryNames: [],
  };
}

/** Unwraps either `{ [key]: value }` or raw value from API responses. */
export function unwrapList(res, key) {
  if (Array.isArray(res)) return res;
  if (res && typeof res === "object" && Array.isArray(res[key])) return res[key];
  if (res && typeof res === "object" && Array.isArray(res.items)) return res.items;
  return [];
}

/** Unwraps either `{ recipe }` or direct recipe object. */
export function unwrapRecipe(res) {
  if (res && typeof res === "object" && res.recipe && typeof res.recipe === "object") {
    return res.recipe;
  }
  return res;
}

export function formatSearchResults(res) {
  const recipes = unwrapList(res, "recipes");
  if (recipes.length === 0) return "No recipes found.";
  return recipes
    .map((r) => {
      const mins = r.totalMinutes ? ` (${r.totalMinutes} min)` : "";
      const cats =
        Array.isArray(r.categories) && r.categories.length > 0
          ? ` [${r.categories.map((c) => c.name).join(", ")}]`
          : "";
      return `${r.id}  ${r.title}${mins}${cats}`;
    })
    .join("\n");
}

export function formatRecipe(res) {
  const r = unwrapRecipe(res);
  if (!r || typeof r !== "object") return "Recipe not found.";
  const lines = [`${r.title} (${r.id})`];
  if (r.description) lines.push(r.description);

  const meta = [];
  if (r.yield) meta.push(`Yield: ${r.yield}`);
  if (r.prepMinutes != null) meta.push(`Prep: ${r.prepMinutes}m`);
  if (r.cookMinutes != null) meta.push(`Cook: ${r.cookMinutes}m`);
  if (r.totalMinutes != null) meta.push(`Total: ${r.totalMinutes}m`);
  if (meta.length > 0) lines.push(meta.join(" | "));
  if (r.sourceUrl) lines.push(`Source: ${r.sourceUrl}`);

  if (Array.isArray(r.categories) && r.categories.length > 0) {
    lines.push(`Categories: ${r.categories.map((c) => c.name).join(", ")}`);
  }

  if (Array.isArray(r.ingredients) && r.ingredients.length > 0) {
    lines.push("", "Ingredients:");
    for (const ing of r.ingredients) {
      const parts = [ing.quantity, ing.unit, ing.name].filter((p) => p !== null && p !== undefined && p !== "");
      const prep = ing.preparation ? `, ${ing.preparation}` : "";
      lines.push(`  - ${parts.join(" ")}${prep}`);
    }
  }

  if (Array.isArray(r.steps) && r.steps.length > 0) {
    lines.push("", "Steps:");
    r.steps.forEach((step, i) => {
      const text = typeof step === "string" ? step : step.instruction;
      lines.push(`  ${i + 1}. ${text}`);
    });
  }

  if (r.notes) {
    lines.push("", "Notes:", r.notes);
  }

  return lines.join("\n");
}

export function formatImportResult(res) {
  const draft = res?.draft ?? res;
  if (!draft || typeof draft !== "object") return "No draft returned.";
  const lines = [`Imported draft: ${draft.title ?? "Untitled"}`];
  if (draft.sourceUrl) lines.push(`Source: ${draft.sourceUrl}`);
  if (draft.yield) lines.push(`Yield: ${draft.yield}`);
  if (Array.isArray(draft.ingredientLines)) {
    lines.push(`Ingredients: ${draft.ingredientLines.length}`);
  }
  if (Array.isArray(draft.stepLines)) {
    lines.push(`Steps: ${draft.stepLines.length}`);
  }
  return lines.join("\n");
}

export function formatCategories(res) {
  const categories = unwrapList(res, "categories");
  if (categories.length === 0) return "No categories found.";
  return categories
    .map((c) => {
      const count = typeof c.recipeCount === "number" ? ` (${c.recipeCount})` : "";
      return `${c.id}  ${c.name}${count}`;
    })
    .join("\n");
}

export function formatGroceries(res) {
  const items = unwrapList(res, "items");
  if (items.length === 0) return "Grocery list is empty.";
  return items
    .map((item) => {
      const box = item.checked ? "[x]" : "[ ]";
      const qty = [item.quantity, item.unit].filter((v) => v !== null && v !== undefined && v !== "").join(" ");
      const label = qty ? `${qty} ${item.name}` : item.name;
      return `${box} ${item.id}  ${label}`;
    })
    .join("\n");
}
