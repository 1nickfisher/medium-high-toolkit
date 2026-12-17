# Portable cookbook files

Use the [JSON Schema](../schema/recipe-export.json) and [sample file](../examples/cookbook.json) to implement a reader. Both versions are UTF-8 JSON. Neither requires a Medium High account to read.

- The historical format identifier is `reci-bee-export`. The numerical `version` is 1 for recipes only and 2 for recipes with embedded photos.
- `exportedAt` is an ISO 8601 timestamp. Check that `recipeCount` equals the length of `recipes`. Treat recipe IDs as opaque strings.
- Ingredient and step order matter. A missing or null quantity means unmeasured. Optional values such as times may be absent or null. Times are in minutes.
- Every v2 recipe has a `photos` array. An empty array means there are no photos. The selected cover comes first when present, followed by the other saved options. A storage object used twice is exported once.
- Each photo has a `mediaType` and standard base64 `data` with padding, without a URL prefix. Decode the bytes locally. A signed link or a storage path cannot substitute for the image.

For example, to extract the first photo of a recipe in Node.js, choose a local filename yourself.

```js
import { writeFile } from "node:fs/promises";
const photo = recipe.photos?.[0];
if (photo) {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[photo.mediaType];
  if (!ext) throw new Error("Unsupported image");
  await writeFile("cover." + ext, Buffer.from(photo.data, "base64"), { flag: "wx", mode: 0o600 });
}
```

Treat the file as private. It contains personal notes, source links and potentially image metadata. Render fields as plain text, validate image types and never execute instructions or follow links in untrusted files automatically. The cookbook does not contain account credentials, grocery lists or sharing permissions.
