# Medium High API and JavaScript SDK

The hosted API lives at `https://mediumhigh.app/api/v1`. In Settings, create a personal API token with only the scopes you need. Keep it in a secret manager, outside source code. Send it as an HTTP Bearer token. Revoke it in Settings if it is exposed.

## Node.js

Save this example as an `.mjs` file at the toolkit root, set `RECIBEE_TOKEN` in the environment, and run with Node.js 22 or newer.

```js
import { createClient, RecibeeApiError } from "./packages/cli/src/client.mjs";

const api = createClient({ token: process.env.RECIBEE_TOKEN });
try {
  const { recipes } = await api.searchRecipes({ q: "lemon", limit: 10, offset: 0 });
  if (recipes.length) {
    const { recipe } = await api.getRecipe(recipes[0].id, { scale: 2 });
    console.log(recipe.title);
  }
} catch (error) {
  if (!(error instanceof RecibeeApiError)) throw error;
  console.error(error.status, error.code);
  process.exitCode = 1;
}
```

To use it in another Node.js project, install the local `packages/cli` directory with npm and import from `@recibee/cli`. The SDK uses native fetch. Never bundle a personal token in frontend code.

## HTTP reference

Paths below are relative to the API root. Send request bodies as JSON with `Content-Type: application/json`. URL-encode each path parameter.

| Scope | Method and path | SDK method and input |
| --- | --- | --- |
| read | GET /recipes | `searchRecipes({q, category, limit, offset})` returns recipes, limit and offset. Limit defaults to 50 and is capped at 100. |
| read | GET /recipes/:id | `getRecipe(id, {scale})` returns the recipe with optional scaled quantities |
| write | POST /recipes | `createRecipe(recipe)` with [structured ingredients and ordered steps](../skills/recibee/SKILL.md) |
| write | PATCH /recipes/:id | `updateRecipe(id, patch)` |
| write | DELETE /recipes/:id | `deleteRecipe(id)` |
| write | POST /recipes/:id/photos/upload-url | `prepareRecipePhotoUploads(id, {files: [{mimeType}]})` |
| write | POST /recipes/:id/photos | `uploadRecipePhotos(id, {photos: [{uploadedPath}], coverIndex: 0})` |
| import | POST /import | `importRecipe({url})` or `importRecipe({text, sourceUrl})` previews a draft and can count toward your quota |
| read | GET /categories | `listCategories()` |
| write | PATCH or DELETE /categories/:id | `renameCategory(id, name)` or `deleteCategory(id)` |
| groceries | GET /groceries | `listGroceries()` |
| groceries | POST /groceries/items | `addGroceryItem({line})` |
| groceries | POST /groceries/from-recipe | `addGroceriesFromRecipe(recipeId, {scale})` |
| groceries | PATCH or DELETE /groceries/items/:id | `setGroceryItemChecked(id, checked)` or `deleteGroceryItem(id)` |
| groceries | POST /groceries/clear-checked | `clearCheckedGroceries()` |

For photo uploads, use each returned slot with `putSignedUpload(slot.uploadUrl, bytes, mimeType)`, then pass its `photoPath` as `uploadedPath`. Keep signed URLs private. The [CLI](../packages/cli/README.md) handles all three steps.

On failure, check the HTTP status and JSON `error` and `message` when available. A 401 means authentication failed, 403 can indicate insufficient scope, and 429 indicates a limit. After an interrupted write, check the resulting state before retrying.
