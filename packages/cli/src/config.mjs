import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_BASE_URL = "https://mediumhigh.app";

/**
 * @typedef {Object} ResolvedConfig
 * @property {string | null} token
 * @property {"flag" | "env" | "config" | "none"} tokenSource
 * @property {string} baseUrl
 * @property {"flag" | "env" | "config" | "default"} baseUrlSource
 * @property {string} configPath
 */

function nonEmpty(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Validates and normalizes an http(s) base URL without trailing slashes. */
export function normalizeBaseUrl(rawUrl) {
  const trimmed = nonEmpty(rawUrl);
  if (!trimmed) {
    throw new Error("Base URL cannot be empty.");
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid API origin.");
  }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
    throw new Error("Use an HTTPS API origin or HTTP on loopback.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("Use only the API origin, without a path, query or credentials.");
  }
  return parsed.origin;
}

/** Resolves the config directory honoring RECIBEE_CONFIG_DIR and XDG_CONFIG_HOME. */
export function resolveConfigDir(env = process.env) {
  const explicitDir = nonEmpty(env.RECIBEE_CONFIG_DIR);
  if (explicitDir) return path.resolve(explicitDir);

  const xdgConfigHome = nonEmpty(env.XDG_CONFIG_HOME);
  if (xdgConfigHome) return path.join(path.resolve(xdgConfigHome), "recibee");

  return path.join(os.homedir(), ".config", "recibee");
}

/** Resolves the full path to config.json. */
export function resolveConfigPath(env = process.env) {
  return path.join(resolveConfigDir(env), "config.json");
}

/** Reads stored config.json, returning `{}` if absent. */
export function readStoredConfig(env = process.env) {
  const filePath = resolveConfigPath(env);
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return {};
    }
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in config file: ${filePath}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config file must contain a JSON object: ${filePath}`);
  }
  return parsed;
}

/** Writes config.json with 0o700 directory and 0o600 file permissions. */
export function writeStoredConfig(config, env = process.env) {
  const dir = resolveConfigDir(env);
  const filePath = path.join(dir, "config.json");

  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);

  const payload = JSON.stringify(config, null, 2) + "\n";
  writeFileSync(filePath, payload, { encoding: "utf8", mode: 0o600 });
  chmodSync(filePath, 0o600);
  return filePath;
}

/** Clears the stored token from config.json, removing the file if nothing else remains. */
export function clearStoredToken(env = process.env) {
  const filePath = resolveConfigPath(env);
  const stored = readStoredConfig(env);
  if (!("token" in stored)) {
    return { removed: false, configPath: filePath };
  }
  const next = { ...stored };
  delete next.token;
  if (Object.keys(next).length === 0) {
    rmSync(filePath, { force: true });
  } else {
    writeStoredConfig(next, env);
  }
  return { removed: true, configPath: filePath };
}

/**
 * Loads effective runtime config: CLI overrides > environment > stored config > defaults.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ token?: string, baseUrl?: string }} [overrides]
 * @returns {ResolvedConfig}
 */
export function loadConfig(env = process.env, overrides = {}) {
  const configPath = resolveConfigPath(env);
  const stored = readStoredConfig(env);

  const flagToken = nonEmpty(overrides.token);
  const envToken = nonEmpty(env.RECIBEE_TOKEN);
  const storedToken = nonEmpty(stored.token);

  let token = null;
  /** @type {"flag" | "env" | "config" | "none"} */
  let tokenSource = "none";
  if (flagToken) {
    token = flagToken;
    tokenSource = "flag";
  } else if (envToken) {
    token = envToken;
    tokenSource = "env";
  } else if (storedToken) {
    token = storedToken;
    tokenSource = "config";
  }

  const flagBaseUrl = nonEmpty(overrides.baseUrl);
  const envBaseUrl = nonEmpty(env.RECIBEE_BASE_URL);
  const storedBaseUrl = nonEmpty(stored.baseUrl);

  let rawBaseUrl = DEFAULT_BASE_URL;
  /** @type {"flag" | "env" | "config" | "default"} */
  let baseUrlSource = "default";
  if (flagBaseUrl) {
    rawBaseUrl = flagBaseUrl;
    baseUrlSource = "flag";
  } else if (envBaseUrl) {
    rawBaseUrl = envBaseUrl;
    baseUrlSource = "env";
  } else if (storedBaseUrl) {
    rawBaseUrl = storedBaseUrl;
    baseUrlSource = "config";
  }

  return {
    token,
    tokenSource,
    baseUrl: normalizeBaseUrl(rawBaseUrl),
    baseUrlSource,
    configPath,
  };
}

/** Masks an API token for safe human/JSON status display. */
export function maskToken(token) {
  if (!token) return null;
  if (token.length <= 10) return "****";
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
}
