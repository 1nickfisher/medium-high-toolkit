import { normalizeBaseUrl } from "./config.mjs";

/**
 * @typedef {{ baseUrl?: string, token: string | null, fetchImpl?: typeof fetch }} ClientOptions
 * @typedef {{ q?: string, category?: string, limit?: number, offset?: number }} SearchParams
 * @typedef {{ url?: string, text?: string, sourceUrl?: string }} ImportPayload
 */

/** Error raised for API, auth, or network failures from the Reci-bee API client. */
export class RecibeeApiError extends Error {
  /** @param {string} message @param {{ status?: number, code?: string | null, details?: unknown }} [meta] */
  constructor(message, meta = {}) {
    super(message);
    this.name = "RecibeeApiError";
    this.status = meta.status ?? 0;
    this.code = meta.code ?? null;
    this.details = meta.details ?? null;
  }

  /** Formats a concise single-line message including server error code when present. */
  format() {
    if (this.code && !this.message.startsWith(this.code)) {
      return `${this.code}: ${this.message}`;
    }
    return this.message;
  }
}

function tryParseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function buildQuery(params) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    qs.set(key, String(value));
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

/**
 * Creates a typed HTTP client targeting `${baseUrl}/api/v1`.
 * @param {ClientOptions} options
 */
export function createClient({ baseUrl = "https://mediumhigh.app", token, fetchImpl = globalThis.fetch }) {
  const origin = normalizeBaseUrl(baseUrl);

  async function request(method, path, body) {
    if (!token) {
      throw new RecibeeApiError(
        "Not authenticated. Run `recibee auth login` or set RECIBEE_TOKEN.",
        { status: 401, code: "not_authenticated" },
      );
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "User-Agent": "@recibee/cli/1.0.0",
    };

    /** @type {RequestInit} */
    const init = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchImpl(`${origin}/api/v1${path}`, init);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new RecibeeApiError(`Request failed: ${msg}`, {
        status: 0,
        code: "network_error",
      });
    }

    const rawText = await response.text();
    const parsed = tryParseJson(rawText);

    if (!response.ok) {
      const errorCode =
        parsed && typeof parsed === "object" && typeof parsed.error === "string"
          ? parsed.error
          : null;
      const serverMsg =
        parsed && typeof parsed === "object" && typeof parsed.message === "string"
          ? parsed.message
          : null;
      const fallback = errorCode ?? (rawText.trim() || `HTTP ${response.status}`);
      throw new RecibeeApiError(serverMsg ?? fallback, {
        status: response.status,
        code: errorCode,
        details: parsed,
      });
    }

    return parsed ?? (rawText ? rawText : null);
  }

  return {
    /** @param {SearchParams} [params] */
    searchRecipes(params = {}) {
      const query = buildQuery({ q: params.q, category: params.category, limit: params.limit, offset: params.offset });
      return request("GET", `/recipes${query}`);
    },
    /** @param {string} id @param {{ scale?: number }} [options] */
    getRecipe(id, options = {}) {
      const query = buildQuery({ scale: options.scale });
      return request("GET", `/recipes/${encodeURIComponent(id)}${query}`);
    },
    /** @param {Record<string, unknown>} recipe */
    createRecipe(recipe) {
      return request("POST", "/recipes", recipe);
    },
    /** @param {string} id @param {Record<string, unknown>} patch */
    updateRecipe(id, patch) {
      return request("PATCH", `/recipes/${encodeURIComponent(id)}`, patch);
    },
    /** @param {string} id */
    deleteRecipe(id) {
      return request("DELETE", `/recipes/${encodeURIComponent(id)}`);
    },
    /** @param {string} id @param {Record<string, unknown>} payload */
    prepareRecipePhotoUploads(id, payload) {
      return request("POST", `/recipes/${encodeURIComponent(id)}/photos/upload-url`, payload);
    },
    /** @param {string} id @param {Record<string, unknown>} payload */
    uploadRecipePhotos(id, payload) {
      return request("POST", `/recipes/${encodeURIComponent(id)}/photos`, payload);
    },
    /**
     * Uploads raw binary bytes to a signed storage upload URL.
     * @param {string} uploadUrl
     * @param {Uint8Array} bytes
     * @param {string} mimeType
     */
    async putSignedUpload(uploadUrl, bytes, mimeType) {
      let response;
      try {
        response = await fetchImpl(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": mimeType },
          body: bytes,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new RecibeeApiError(`Photo upload failed: ${msg}`, {
          status: 0,
          code: "network_error",
        });
      }
      if (!response.ok) {
        throw new RecibeeApiError(`Signed photo upload failed (HTTP ${response.status}).`, {
          status: response.status,
          code: "upload_failed",
        });
      }
    },
    /** @param {ImportPayload} payload */
    importRecipe(payload) {
      return request("POST", "/import", payload);
    },
    listCategories() {
      return request("GET", "/categories");
    },
    /** @param {string} id @param {string} name */
    renameCategory(id, name) {
      return request("PATCH", `/categories/${encodeURIComponent(id)}`, { name });
    },
    /** @param {string} id */
    deleteCategory(id) {
      return request("DELETE", `/categories/${encodeURIComponent(id)}`);
    },
    listGroceries() {
      return request("GET", "/groceries");
    },
    /** @param {{ line: string }} payload */
    addGroceryItem(payload) {
      return request("POST", "/groceries/items", payload);
    },
    /** @param {string} recipeId @param {{ scale?: number }} [options] */
    addGroceriesFromRecipe(recipeId, options = {}) {
      const body =
        options.scale !== undefined ? { recipeId, scale: options.scale } : { recipeId };
      return request("POST", "/groceries/from-recipe", body);
    },
    /** @param {string} id @param {boolean} checked */
    setGroceryItemChecked(id, checked) {
      return request("PATCH", `/groceries/items/${encodeURIComponent(id)}`, { checked });
    },
    /** @param {string} id */
    deleteGroceryItem(id) {
      return request("DELETE", `/groceries/items/${encodeURIComponent(id)}`);
    },
    clearCheckedGroceries() {
      return request("POST", "/groceries/clear-checked");
    },
  };
}
