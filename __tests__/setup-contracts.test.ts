import fs from "fs";
import path from "path";

const ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("one-command setup contracts", () => {
  test("Makefile exposes install, dev, test, bench, build, check, and docker targets", () => {
    const makefile = readRepoFile("Makefile");
    for (const target of [
      "install:",
      "dev:",
      "typecheck:",
      "lint:",
      "test:",
      "example:",
      "bench:",
      "build:",
      "check:",
      "docker-build:",
      "docker-run:",
    ]) {
      expect(makefile).toContain(target);
    }
    expect(makefile).toContain("./bench/eval");
    expect(makefile).toContain("docker build");
  });

  test("next.config.ts enables standalone output pinned to repo root", () => {
    const nextConfig = readRepoFile("next.config.ts");
    expect(nextConfig).toMatch(/output:\s*["']standalone["']/);
    expect(nextConfig).toContain("outputFileTracingRoot");
  });

  test("Dockerfile uses Node 22, copies standalone output, and drops to non-root user", () => {
    const dockerfile = readRepoFile("Dockerfile");
    expect(dockerfile).toContain("FROM node:22-bookworm-slim AS builder");
    expect(dockerfile).toContain("FROM node:22-bookworm-slim AS runner");
    expect(dockerfile).toContain("COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./");
    expect(dockerfile).toContain("COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static");
    expect(dockerfile).toContain("USER nextjs");
    expect(dockerfile).toContain("EXPOSE 3000");
    expect(dockerfile).toContain('CMD ["node", "server.js"]');
  });
});
