import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_JSON_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../package.json",
);

const readPackageVersion = (): string => {
  try {
    const raw = JSON.parse(readFileSync(PACKAGE_JSON_PATH, "utf8")) as {
      version?: unknown;
    };
    if (typeof raw.version === "string" && raw.version.length > 0) {
      return raw.version;
    }
  } catch {
    // Fallback below
  }
  return "1.0.1";
};

export const REAL_VERSION: string = readPackageVersion();
