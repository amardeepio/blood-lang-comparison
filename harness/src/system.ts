import { availableParallelism, cpus, homedir, loadavg, release, type } from "node:os";
import type { HostInfo, LanguageId, TierId, ToolchainInfo } from "@bench/core";
import { bloodPath, languageEnv, ROOT } from "./config.ts";
import { execCapture } from "./proc.ts";

async function runText(argv: string[], env?: Record<string, string>): Promise<string> {
  const result = await execCapture(argv, { cwd: ROOT, env, timeoutMs: 15_000 });
  if (result.exitCode !== 0) return "";
  return result.stdout.trim();
}

async function sysctl(name: string): Promise<string> {
  return runText(["/usr/sbin/sysctl", "-n", name]);
}

export async function collectHost(): Promise<HostInfo> {
  const logicalCores = (() => {
    try {
      return availableParallelism();
    } catch {
      return cpus().length;
    }
  })();
  const [cpu, arch, mem, product, version, kernel, perf, eff] = await Promise.all([
    sysctl("machdep.cpu.brand_string"),
    runText(["uname", "-m"]),
    sysctl("hw.memsize"),
    runText(["/usr/bin/sw_vers", "-productName"]),
    runText(["/usr/bin/sw_vers", "-productVersion"]),
    runText(["uname", "-sr"]),
    sysctl("hw.perflevel0.physicalcpu"),
    sysctl("hw.perflevel1.physicalcpu"),
  ]);
  const memory = Number.parseInt(mem, 10);
  const performanceCores = Number.parseInt(perf, 10);
  const efficiencyCores = Number.parseInt(eff, 10);
  return {
    cpu: cpu || "unknown",
    arch: arch || "unknown",
    logicalCores,
    performanceCores: Number.isFinite(performanceCores) ? performanceCores : undefined,
    efficiencyCores: Number.isFinite(efficiencyCores) ? efficiencyCores : undefined,
    memoryBytes: Number.isFinite(memory) && memory > 0 ? memory : undefined,
    os: product && version ? `${product} ${version}` : `${type()} ${release()}`,
    kernel: kernel || release(),
    machine: arch || "unknown",
  };
}

export async function collectToolchains(): Promise<Record<LanguageId, ToolchainInfo>> {
  const bloodEnv = languageEnv("blood");
  const [clang, clangxx, rustc, blood, go, python, bun] = await Promise.all([
    runText(["clang", "--version"]),
    runText(["clang++", "--version"]),
    runText(["rustc", "--version"]),
    runText([`${bloodPath()}/blood`, "--version"], bloodEnv),
    runText(["go", "version"], languageEnv("go")),
    runText(["python3", "--version"], languageEnv("python")),
    Promise.resolve(`bun ${Bun.version}`),
  ]);
  const first = (s: string) => s.split("\n")[0]?.trim() || "unavailable";
  return {
    c: { version: first(clang), note: "Apple Clang provides both the C and C++ compilers on this host." },
    cpp: { version: first(clangxx), note: "Standard library threads (std::thread)." },
    rust: { version: first(rustc), note: "Direct rustc build; no Cargo dependencies." },
    blood: { version: first(blood), note: `Installed under ${homedir()}/.blood; early pre-alpha compiler. Pool width set with BLOOD_THREADS.` },
    go: { version: first(go), note: "CGO disabled; goroutines with GOMAXPROCS matched to requested workers." },
    python: { version: first(python), note: "CPython standard library only; multi-core uses forked worker processes (GIL)." },
    typescript: { version: first(bun), note: "TypeScript 5 bundled by Bun 1.5 / JavaScriptCore JIT (not Node/V8)." },
  };
}

export function currentLoad(): number[] {
  try {
    return loadavg();
  } catch {
    return [];
  }
}
