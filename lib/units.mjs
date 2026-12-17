// Unit conversions use defined mass and volume constants, never ingredient density.
const ALIASES = new Map(Object.entries({
  "tsp.": "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  "tbsp.": "tbsp",
  tbs: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  "fl. oz.": "fl oz",
  "fluid ounce": "fl oz",
  "fluid ounces": "fl oz",
  c: "cup",
  "c.": "cup",
  cups: "cup",
  pt: "pint",
  "pt.": "pint",
  pints: "pint",
  qt: "quart",
  "qt.": "quart",
  quarts: "quart",
  gal: "gallon",
  "gal.": "gallon",
  gallons: "gallon",
  "oz.": "oz",
  ounce: "oz",
  ounces: "oz",
  "lb.": "lb",
  lbs: "lb",
  "lbs.": "lb",
  pound: "lb",
  pounds: "lb",
  gram: "g",
  grams: "g",
  kilogram: "kg",
  kilograms: "kg",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
}));

// Base units are mL and g. US customary units are exact by definition.
const VOLUME_ML = new Map(Object.entries({
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  "fl oz": 29.5735295625,
  cup: 236.5882365,
  pint: 473.176473,
  quart: 946.352946,
  gallon: 3785.411784,
  ml: 1,
  l: 1000,
}));
const WEIGHT_G = new Map(Object.entries({
  oz: 28.349523125,
  lb: 453.59237,
  g: 1,
  kg: 1000,
}));

export function normalizeUnit(unit) {
  if (typeof unit !== "string") return null;
  const key = unit.trim().toLowerCase().replace(/\s+/g, " ");
  return key ? (ALIASES.get(key) ?? key) : null;
}

/** Converts compatible mass or volume units, returning null for other pairs. */
export function convertUnit(quantity, from, to) {
  if (
    typeof quantity !== "number" || !Number.isFinite(quantity) || quantity < 0
  ) return null;
  const source = normalizeUnit(from);
  const target = normalizeUnit(to);
  if (!source || !target) return null;
  if (source === target) {
    return VOLUME_ML.has(source) || WEIGHT_G.has(source) ? quantity : null;
  }
  const family = VOLUME_ML.has(source) && VOLUME_ML.has(target)
    ? VOLUME_ML
    : WEIGHT_G.has(source) && WEIGHT_G.has(target)
    ? WEIGHT_G
    : null;
  if (!family) return null;
  const value = quantity * family.get(source) / family.get(target);
  return Number.isFinite(value) && (value > 0 || quantity === 0) ? value : null;
}
