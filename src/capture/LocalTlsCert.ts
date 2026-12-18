import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface LocalTlsMaterial {
  readonly key: string;
  readonly cert: string;
  readonly certDir: string;
  readonly sanIp: string;
}

export const ensureLocalLanTlsCert = (
  lanIp: string,
  certDir = resolve(process.cwd(), ".real-sessions", "certs"),
): LocalTlsMaterial | null => {
  try {
    mkdirSync(certDir, { recursive: true, mode: 0o700 });
    const safeIp = lanIp.replace(/[^0-9a-fA-F.:]/g, "_");
    const keyPath = join(certDir, `real-${safeIp}.key.pem`);
    const certPath = join(certDir, `real-${safeIp}.cert.pem`);
    const cfgPath = join(certDir, `real-${safeIp}.openssl.cnf`);

    if (!existsSync(keyPath) || !existsSync(certPath)) {
      const sanEntries = [
        "DNS.1 = localhost",
        "DNS.2 = rea-life.local",
        "IP.1 = 127.0.0.1",
        ...(lanIp !== "127.0.0.1" ? [`IP.2 = ${lanIp}`] : []),
      ].join("\n");

      const opensslConfig = [
        "[req]",
        "default_bits = 2048",
        "prompt = no",
        "default_md = sha256",
        "x509_extensions = v3_req",
        "distinguished_name = dn",
        "[dn]",
        "CN = rea-life.local",
        "[v3_req]",
        "subjectAltName = @alt_names",
        "basicConstraints = CA:FALSE",
        "keyUsage = digitalSignature, keyEncipherment",
        "extendedKeyUsage = serverAuth",
        "[alt_names]",
        sanEntries,
        "",
      ].join("\n");

      writeFileSync(cfgPath, opensslConfig, "utf8");
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-nodes",
          "-days",
          "30",
          "-newkey",
          "rsa:2048",
          "-keyout",
          keyPath,
          "-out",
          certPath,
          "-config",
          cfgPath,
        ],
        { stdio: "ignore", timeout: 10_000 },
      );
      try {
        chmodSync(keyPath, 0o600);
      } catch {
        // Ignore on filesystems that do not support POSIX chmod
      }
    }

    return {
      key: readFileSync(keyPath, "utf8"),
      cert: readFileSync(certPath, "utf8"),
      certDir,
      sanIp: lanIp,
    };
  } catch {
    return null;
  }
};
