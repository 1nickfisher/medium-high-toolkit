import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../packages/cli/src/client.mjs";

test("SDK sends the requested page to the default account API", async () => {
  const api = createClient({
    token: "synthetic",
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://mediumhigh.app/api/v1/recipes?q=green+tea&limit=2&offset=4");
      assert.equal(init.headers.Authorization, "Bearer synthetic");
      return Response.json({ recipes: [], limit: 2, offset: 4 });
    },
  });
  assert.deepEqual(await api.searchRecipes({ q: "green tea", limit: 2, offset: 4 }),
    { recipes: [], limit: 2, offset: 4 });
});

test("SDK rejects insecure remote origins and embedded credentials", () => {
  for (const baseUrl of ["http://example.org", "https://user@example.org", "https://example.org/?q=1"]) {
    assert.throws(() => createClient({ baseUrl, token: "synthetic" }));
  }
});
