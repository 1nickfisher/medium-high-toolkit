const FRACTIONS = {
  "½": "1/2",
  "¼": "1/4",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};
const UNITS = new Set([
  "cup",
  "cups",
  "tbsp",
  "tablespoon",
  "tablespoons",
  "tsp",
  "teaspoon",
  "teaspoons",
  "g",
  "gram",
  "grams",
  "kg",
  "kilogram",
  "kilograms",
  "ml",
  "milliliter",
  "milliliters",
  "l",
  "liter",
  "liters",
  "oz",
  "ounce",
  "ounces",
  "lb",
  "lbs",
  "pound",
  "pounds",
  "slice",
  "slices",
  "clove",
  "cloves",
  "can",
  "cans",
  "stick",
  "sticks",
  "pinch",
  "pinches",
]);
const MEASURES = new Set(
  [...UNITS].filter((x) =>
    ![
      "slice",
      "slices",
      "clove",
      "cloves",
      "can",
      "cans",
      "stick",
      "sticks",
      "pinch",
      "pinches",
    ].includes(x)
  ),
);
const NUM = "(?:\\d+\\s+)?\\d+\\s*\\/\\s*\\d+|\\d*\\.\\d+|\\d+";
const SPACED = new RegExp(`^(${NUM})\\s+(.+)$`);
const STUCK = new RegExp(`^(${NUM})([a-zA-Z]+\\.?)(?:\\s+(.*)|$)`);
const RANGE = new RegExp(
  `^(?:${NUM})\\s*(?:-|–|—|to)\\s*(?:${NUM})(?:\\s|$)`,
  "i",
);
export function normalizeUnicodeFractions(raw) {
  return raw.replace(
    /(\d)\s*([½¼¾⅓⅔⅛⅜⅝⅞])/g,
    (_, n, f) => `${n} ${FRACTIONS[f]}`,
  )
    .replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (f) => FRACTIONS[f]);
}
export function parseQuantity(raw) {
  const s = normalizeUnicodeFractions(String(raw).trim());
  if (!s) return null;
  const m = s.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m) {
    const d = Number(m[3]);
    return d ? (m[1] ? Number(m[1]) : 0) + Number(m[2]) / d : null;
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export function formatQuantity(quantity) {
  if (!Number.isFinite(quantity)) return "";
  if (quantity < 0) return String(quantity);
  const whole = Math.floor(quantity), fraction = quantity - whole;
  for (
    const [n, label] of [
      [1 / 8, "⅛"],
      [1 / 4, "¼"],
      [1 / 3, "⅓"],
      [3 / 8, "⅜"],
      [1 / 2, "½"],
      [5 / 8, "⅝"],
      [2 / 3, "⅔"],
      [3 / 4, "¾"],
      [7 / 8, "⅞"],
    ]
  ) {
    if (Math.abs(fraction - n) <= 0.004) {
      return whole ? `${whole}${label}` : label;
    }
  }
  if (quantity > 0 && quantity < 0.01) {
    return Number(quantity.toPrecision(2)).toString();
  }
  return Number(quantity.toFixed(2)).toString();
}
export function stripListMarker(line) {
  return line.trim().replace(
    /^(?:[-*•–—]\s+|\d+[.)]\s+|step\s+\d+[.:)]?\s+)/i,
    "",
  ).trim();
}
export function parseIngredientLine(line) {
  const s = normalizeUnicodeFractions(stripListMarker(line));
  const plain = { quantity: null, unit: null, name: s, preparation: null };
  if (RANGE.test(s)) return plain;
  const stuck = s.match(STUCK);
  if (stuck) {
    const unit = stuck[2].replace(/\.$/, "");
    const quantity = parseQuantity(stuck[1]);
    const name = (stuck[3] ?? "").trim().replace(/^of\s+/i, "").trim();
    if (quantity > 0 && UNITS.has(unit.toLowerCase()) && name) {
      return { quantity, unit, name, preparation: null };
    }
  }
  const m = s.match(SPACED), quantity = m ? parseQuantity(m[1]) : null;
  if (quantity === null || quantity <= 0 || !m) return plain;
  const rest = m[2].trim(), [head = "", ...tail] = rest.split(/\s+/);
  const bare = head.replace(/\.$/, ""),
    after = tail.join(" ").replace(/^of\s+/i, "").trim();
  if (MEASURES.has(bare.toLowerCase()) && !after) return plain;
  const unit = UNITS.has(bare.toLowerCase()) && after ? bare : null;
  return {
    quantity,
    unit,
    name: unit ? after : rest.replace(/^of\s+/i, "").trim(),
    preparation: null,
  };
}
