#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const [version, ...extra] = process.argv.slice(2);
try {
  if (
    extra.length !== 0 ||
    !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/u.test(version ?? "")
  ) {
    throw new Error("requires one exact rea-life@VERSION pin");
  }

  const bundledPackage = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  if (
    bundledPackage.name !== "rea-life" ||
    bundledPackage.version !== version
  ) {
    throw new Error(
      `version pin (${version}) does not match installed rea-life (${bundledPackage.version}); reinstall or update the plugin`,
    );
  }
} catch (cause) {
  process.stderr.write(`REAL plugin ${cause.message}.\n`);
  process.exit(1);
}

process.argv = [
  process.execPath,
  fileURLToPath(new URL("./real.mjs", import.meta.url)),
  "mcp",
];
await import("./real.mjs");
