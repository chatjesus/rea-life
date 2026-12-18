import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export class PrivateRuntimeRoot {
  private closed = false;

  private constructor(readonly path: string) {}

  static async create(prefix = "real-run-"): Promise<PrivateRuntimeRoot> {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    return new PrivateRuntimeRoot(dir);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await rm(this.path, { recursive: true, force: true });
  }
}
