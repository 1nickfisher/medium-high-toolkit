# Portable recipe utilities

These dependency-free ES modules run in Node 22 and modern browsers. They
perform no network I/O. Input bytes and recipe text are untrusted; archive
decompression is bounded by 250 MB for the input and total output (including
gzip nested inside ZIP), 20 MB per entry, and 5,000 entries. Embedded photos are limited to eight attachments plus
the thumbnail, 10 MB each, and JPEG, PNG, or WebP signatures.

| Module               | Export                                                                                                                                          | Use                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lib/ingredient.mjs` | `parseQuantity(text)`, `formatQuantity(number)`, `parseIngredientLine(text)`, `normalizeUnicodeFractions(text)`, `stripListMarker(text)`        | Fractions such as `1 1/2` and `1½`, and structured ingredient lines. Ambiguous ranges remain unstructured.                                       |
| `lib/units.mjs`      | `normalizeUnit(unit)`, `convertUnit(quantity, from, to)`                                                                                        | Compatible US and metric volume or weight conversions. Returns `null` for incompatible units, nonfinite input, or overflow. It does not infer density. |
| `lib/paprika.mjs`    | `parsePaprikaFile(bytes)`, `migratePaprika(bytes, options)`, `mapPaprikaJson(value)`, `parsePaprikaMinutes(text)`, `decodePaprikaPhoto(base64)` | Paprika 3 ZIP `.paprikarecipes`, gzip or JSON `.paprikarecipe` to portable v2 export.                                                            |

`migratePaprika(bytes, { exportedAt })` returns `{ bundle, skipped }`. `bundle`
has `format: "reci-bee-export"`, `version: 2`, `exportedAt`, `recipeCount`, and
`recipes`. Each recipe has the v1 fields (`id`, `title`, `description`,
`sourceUrl`, `yield`, `prepMinutes`, `cookMinutes`, `totalMinutes`, `notes`,
`categories`, `ingredients`, `steps`) plus `photos: [{ mediaType, data }]`,
where `data` is raw standard base64. Missing photos produce `[]`. Unsupported
photo data is ignored; malformed recipe entries appear in `skipped`. Remote
image URLs are not fetched or exported.

Conversions use exact customary definitions: 1 US cup = 236.5882365 mL and
1 pound = 453.59237 g. Results retain useful precision rather than rounding
small positive amounts to zero. Unknown units, including prototype-like names,
are never treated as convertible.

```js
import { readFile } from "node:fs/promises";
import { migratePaprika } from "./lib/paprika.mjs";
const { bundle, skipped } = await migratePaprika(
  new Uint8Array(await readFile("input.paprikarecipes")),
);
```

For a local file conversion:

```sh
node lib/migrate.mjs input.paprikarecipes output.json
```

The command writes a new file with restricted permissions, refuses an existing
output, and never overwrites the input. Run
`node --test test/utilities.test.mjs` for synthetic tests. The parser does not
fetch external photos, decode image pixels, or convert between mass and volume.
