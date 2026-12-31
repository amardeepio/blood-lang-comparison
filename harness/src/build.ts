import { chmod, mkdir, stat, writeFile } from "node:fs/promises";
import type { BenchmarkId, BuildInfo, LanguageId } from "@bench/core";
import { binaryPath, bloodCwd, BUILD_DIR, buildCommand, languageEnv, ROOT, sourcePath } from "./config.ts";
import { execCapture, tail } from "./proc.ts";

export interface BuildOptions {
  benchmarks: BenchmarkId[];
  languages: LanguageId[];
  quiet?: boolean;
}

async function writeWrapper(path: string, body: string): Promise<void> {
  await writeFile(path, body, "utf8");
  await chmod(path, 0o755);
}

export async function buildOne(benchmark: BenchmarkId, language: LanguageId): Promise<BuildInfo> {
  await mkdir(BUILD_DIR, { recursive: true });
  const output = binaryPath(benchmark, language);
  const command = buildCommand(benchmark, language);
  const cwd = language === "blood" ? bloodCwd(benchmark) : ROOT;
  const result = await execCapture(command, { cwd, env: languageEnv(language), timeoutMs: 300_000 });
  if (result.exitCode !== 0) {
    const detail = tail(result.stderr || result.stdout || `exit ${result.exitCode}`);
    return {
      benchmark,
      language,
      status: "failed",
      command,
      compileMs: result.elapsedMs,
      error: result.timedOut ? `build timed out; ${detail}` : detail,
    };
  }
  try {
    let binaryBytes: number;
    if (language === "python") {
      const source = sourcePath(benchmark, "python");
      await writeWrapper(output, `#!/bin/sh\nexec python3 -B '${source}' "$@"\n`);
      binaryBytes = (await stat(output)).size + (await stat(source)).size;
    } else if (language === "typescript") {
      const source = sourcePath(benchmark, "typescript");
      await writeWrapper(output, `#!/bin/sh\nexec bun '${source}' "$@"\n`);
      binaryBytes = (await stat(output)).size + (await stat(source)).size;
    } else {
      binaryBytes = (await stat(output)).size;
    }
    return { benchmark, language, status: "ok", command, compileMs: result.elapsedMs, binaryBytes };
  } catch {
    return {
      benchmark,
      language,
      status: "failed",
      command,
      compileMs: result.elapsedMs,
      error: "compiler exited 0 but the output is missing",
    };
  }
}

export async function buildAll(options: BuildOptions): Promise<BuildInfo[]> {
  const builds: BuildInfo[] = [];
  for (const bench of options.benchmarks) {
    for (const lang of options.languages) {
      const info = await buildOne(bench, lang);
      builds.push(info);
      if (!options.quiet) {
        if (info.status === "ok") {
          const kb = info.binaryBytes ? `${(info.binaryBytes / 1024).toFixed(0)} KiB` : "size unknown";
          console.log(`  built ${bench}/${lang} in ${(info.compileMs! / 1000).toFixed(1)}s  (${kb})`);
        } else {
          console.error(`  FAILED ${bench}/${lang}: ${info.error}`);
        }
      }
    }
  }
  return builds;
}

export function describeBuild(build: BuildInfo): string {
  return `${build.benchmark}/${build.language}: ${build.status}${build.error ? ` — ${build.error}` : ""}`;
}
