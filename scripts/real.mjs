#!/usr/bin/env node

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";

const SIGPIPE_EXIT_STATUS = 141;

process.stdout.on("error", (cause) => {
  if (cause?.code === "EPIPE" || cause?.code === "ENOTCONN") {
    process.exit(SIGPIPE_EXIT_STATUS);
  }
  throw cause;
});

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 12)) {
  process.stderr.write(
    `rea-life requires Node.js >= 20.12.0 (detected ${process.versions.node}). Upgrade Node.js and retry.\n`,
  );
  process.exit(1);
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distEntry = resolve(packageRoot, "dist/main.js");
const srcEntry = resolve(packageRoot, "src/main.ts");

if (existsSync(distEntry)) {
  const mod = await import(pathToFileURL(distEntry).href);
  await mod.runMain(process.argv.slice(2));
} else if (existsSync(srcEntry)) {
  const tsxBin = resolve(
    packageRoot,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "tsx.cmd" : "tsx",
  );
  if (!existsSync(tsxBin)) {
    process.stderr.write(
      `rea-life runtime is not compiled and tsx is missing. Run \`npm install && npm run build\` in ${packageRoot}.\n`,
    );
    process.exit(1);
  }
  const child = spawn(tsxBin, [srcEntry, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code) => process.exit(code ?? 1));
} else {
  process.stderr.write(`rea-life entrypoint missing in ${packageRoot}.\n`);
  process.exit(1);
}
