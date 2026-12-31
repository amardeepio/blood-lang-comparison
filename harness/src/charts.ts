import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BenchmarkId, CellResult, LanguageId, RunRecord } from "@bench/core";
import {
  analyzeRun,
  averageSpeedVs,
  symmetricRatioScale,
  BENCHMARK_INFO,
  BENCHMARK_ORDER,
  formatBenchmarkSize,
  LANGUAGE_INFO,
  LANGUAGE_ORDER,
} from "@bench/core";
import { RAW_DIR, RESULTS_DIR, ROOT } from "./config.ts";

const CHART_DIR = join(ROOT, ".github", "assets", "charts");

const SANS = "Archivo, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', SFMono-Regular, Menlo, Consolas, monospace";

const LANG_HEX: Record<LanguageId, string> = {
  c: "#1a56c4",
  cpp: "#5b2fbf",
  rust: "#b84312",
  blood: "#a81034",
  go: "#00857c",
  python: "#8a6a00",
  typescript: "#2f7fc1",
};

const INK = "#0e1923";
const INK_2 = "#263847";
const INK_3 = "#526476";
const RULE = "#c6d2dc";
const RULE_STRONG = "#8fa2b3";
const RULE_SOFT = "#dbe4eb";
const SURFACE = "#fbfcfd";
const PAPER = "#edf2f6";
const ACCENT = "#0b6157";
const WARN = "#815000";

function esc(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmtMs(ns: number): string {
  if (!Number.isFinite(ns)) return "—";
  if (ns >= 1_000_000_000) return `${(ns / 1_000_000_000).toFixed(2)} s`;
  if (ns >= 1_000_000) return `${(ns / 1_000_000).toFixed(1)} ms`;
  return `${(ns / 1_000).toFixed(1)} µs`;
}

function fmtRatio(ratio: number): string {
  if (ratio >= 100) return `${ratio.toFixed(0)}×`;
  if (ratio >= 10) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 1.5 ? 1.5 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 3 ? 3 : fraction <= 4 ? 4 : fraction <= 5 ? 5 : fraction <= 6 ? 6 : fraction <= 8 ? 8 : 10;
  return nice * 10 ** exponent;
}

function relativeDomain(maxRatio: number): number {
  const steps = [2, 3, 5, 10, 20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000, 100000, 1000000];
  return steps.find((s) => s >= maxRatio) ?? 10 ** Math.ceil(Math.log10(maxRatio));
}

function relativeTicks(domain: number): number[] {
  return [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000, 100000, 1000000].filter(
    (tick) => tick <= domain,
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })} · ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
}

function captureLine(run: RunRecord): string {
  const tiers = run.tiers ?? ["native"];
  const mode = run.quick ? "QUICK CAPTURE" : tiers.length > 1 ? "NATIVE + SCALED" : tiers[0] === "scaled" ? "SCALED · ALL 7" : "NATIVE FULL";
  return `${mode} · ${run.maxThreads} WORKERS · ${run.samplesRequested} SAMPLES`;
}

function captureColor(run: RunRecord): string {
  return run.quick ? WARN : ACCENT;
}

function backgroundDefs(): string {
  return `<defs>
    <pattern id="grid-s" width="22" height="22" patternUnits="userSpaceOnUse">
      <path d="M22 0H0V22" fill="none" stroke="${INK}" stroke-opacity=".035"/>
    </pattern>
    <pattern id="grid-l" width="110" height="110" patternUnits="userSpaceOnUse">
      <path d="M110 0H0V110" fill="none" stroke="${INK}" stroke-opacity=".055"/>
    </pattern>
  </defs>`;
}

function chrome(width: number, height: number): string {
  return `<rect width="${width}" height="${height}" fill="${PAPER}"/>
  <rect width="${width}" height="${height}" fill="url(#grid-s)"/>
  <rect width="${width}" height="${height}" fill="url(#grid-l)"/>
  <rect width="${width}" height="4" fill="${ACCENT}"/>`;
}

function cellFor(run: RunRecord, benchmark: BenchmarkId, language: LanguageId, threads: number): CellResult | undefined {
  return run.cells.find(
    (cell) => cell.benchmark === benchmark && cell.language === language && cell.threads === threads,
  );
}

function okCell(cell: CellResult | undefined): cell is CellResult & { summary: NonNullable<CellResult["summary"]> } {
  return Boolean(cell && cell.status === "ok" && cell.summary);
}

/* ------------------------------------------------------------------ */
/*  Chart 1 — multi-core scoreboard (small multiples)                  */
/* ------------------------------------------------------------------ */

function buildScoreboard(run: RunRecord): string {
  const count = BENCHMARK_ORDER.length;
  const columns = count > 6 ? 3 : 2;
  const W = columns === 3 ? 1200 : 1000;
  const M = 28;
  const GAP = 16;
  const TOP = 66;
  const PANEL_H = 238;
  const ROW_STEP = 252;
  const spanLast = count > 1 && count % columns === 1;
  const gridCount = spanLast ? count - 1 : count;
  const gridRows = Math.ceil(gridCount / columns);
  const totalRows = gridRows + (spanLast ? 1 : 0);
  const H = TOP + (totalRows - 1) * ROW_STEP + PANEL_H + 18;
  const panelW = (W - M * 2 - GAP * (columns - 1)) / columns;
  const threads = run.maxThreads;
  const parts: string[] = [];

  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Multi-core benchmark scoreboard">`);
  parts.push(`<title>Multi-core scoreboard — ${esc(run.host.cpu)}</title>`);
  parts.push(`<desc>Median speed relative to the fastest language per kernel at ${threads} workers, linear scale, higher is better, with 95% bootstrap intervals. ${captureLine(run)}.</desc>`);
  parts.push(backgroundDefs());
  parts.push(chrome(W, H));

  parts.push(`<text x="${M}" y="30" font-family="${SANS}" font-size="21" font-weight="800" letter-spacing="-0.5" fill="${INK}">Multi-core scoreboard</text>`);
  parts.push(`<text x="${M}" y="48" font-family="${SANS}" font-size="11.5" fill="${INK_3}">Median speed relative to the fastest language per kernel · linear scale · higher is better</text>`);
  parts.push(`<text x="${W - M}" y="30" text-anchor="end" font-family="${MONO}" font-size="10.5" font-weight="600" letter-spacing=".6" fill="${captureColor(run)}">${esc(captureLine(run))}</text>`);
  parts.push(`<text x="${W - M}" y="48" text-anchor="end" font-family="${MONO}" font-size="9.5" fill="${INK_3}">${esc(`${run.host.cpu} · ${run.host.logicalCores} logical cores · ${fmtDate(run.startedAt)}`)}</text>`);

  BENCHMARK_ORDER.forEach((benchmark, index) => {
    const span = spanLast && index === count - 1;
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = span ? M : M + col * (panelW + GAP);
    const y = TOP + row * ROW_STEP;
    const w = span ? W - M * 2 : panelW;
    const info = BENCHMARK_INFO[benchmark];

    const cells = LANGUAGE_ORDER.map((language) => ({
      language,
      info: LANGUAGE_INFO[language],
      cell: cellFor(run, benchmark, language, threads),
    })).filter((entry) => entry.cell !== undefined);

    const ok = cells.filter((entry) => okCell(entry.cell));
    const fastestNs = ok.length > 0 ? Math.min(...ok.map((entry) => entry.cell!.summary!.medianNs)) : 0;
    const relative = ok.map((entry) => {
      const summary = entry.cell!.summary!;
      return {
        language: entry.language,
        median: fastestNs / summary.medianNs,
        low: fastestNs / summary.ciHighNs,
        high: fastestNs / summary.ciLowNs,
      };
    });
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const tickLabel = (t: number) => `${t === 0 ? "0" : t.toFixed(2)}×`;
    const scale = (speed: number) => Math.max(0, Math.min(1, speed));

    parts.push(`<g>`);
    parts.push(`<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${PANEL_H}" fill="${SURFACE}" stroke="${RULE}"/>`);
    parts.push(`<text x="${(x + 16).toFixed(1)}" y="${y + 24}" font-family="${SANS}" font-size="14.5" font-weight="760" letter-spacing="-0.2" fill="${INK}">${esc(info.name)}</text>`);
    if (ok.length > 0) {
      const fastest = [...ok].sort((a, b) => a.cell!.summary!.medianNs - b.cell!.summary!.medianNs)[0];
      parts.push(`<text x="${(x + w - 16).toFixed(1)}" y="${y + 24}" text-anchor="end" font-family="${MONO}" font-size="9.2" fill="${INK_3}">fastest <tspan fill="${LANG_HEX[fastest.language]}" font-weight="700">${esc(fastest.info.name)}</tspan> · ${esc(fmtMs(fastest.cell!.summary!.medianNs))}</text>`);
    } else {
      parts.push(`<text x="${(x + w - 16).toFixed(1)}" y="${y + 24}" text-anchor="end" font-family="${MONO}" font-size="9.2" fill="#9c1c1c">no successful cells</text>`);
    }
    parts.push(`<path d="M${(x + 16).toFixed(1)} ${y + 34}H${(x + w - 16).toFixed(1)}" stroke="${RULE}" stroke-width="1"/>`);

    const trackStart = x + 72;
    const valueCol = 78;
    const trackEnd = x + w - 16 - valueCol;
    const trackW = trackEnd - trackStart;
    const rowTop = y + 48;
    const rowGap = 23;
    const axisY = rowTop + rowGap * (LANGUAGE_ORDER.length - 1) + 12;
    const tickX = (tick: number) => trackStart + tick * trackW;

    for (const tick of ticks) {
      const tx = tickX(tick);
      parts.push(`<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${y + 38}" y2="${axisY}" stroke="${RULE_SOFT}" stroke-width="1"/>`);
    }
    parts.push(`<line x1="${trackStart.toFixed(1)}" x2="${trackEnd.toFixed(1)}" y1="${axisY}" y2="${axisY}" stroke="${RULE}" stroke-width="1"/>`);
    ticks.forEach((tick, i) => {
      const tx = tickX(tick);
      const anchor = i === 0 ? "start" : i === ticks.length - 1 && tx > trackEnd - 12 ? "end" : "middle";
      parts.push(`<text x="${tx.toFixed(1)}" y="${axisY + 14}" text-anchor="${anchor}" font-family="${MONO}" font-size="8.8" fill="${INK_3}">${tickLabel(tick)}</text>`);
    });

    cells.forEach(({ language, info: lang, cell }, i) => {
      const cy = rowTop + rowGap * i;
      const rgb = LANG_HEX[language];
      parts.push(`<rect x="${(x + 16).toFixed(1)}" y="${cy - 4}" width="8" height="8" fill="${rgb}"/>`);
      parts.push(`<text x="${(x + 29).toFixed(1)}" y="${cy + 4}" font-family="${SANS}" font-size="10.6" font-weight="650" fill="${INK}">${esc(lang.name)}</text>`);
      if (!okCell(cell)) {
        parts.push(`<text x="${trackStart.toFixed(1)}" y="${cy + 4}" font-family="${MONO}" font-size="9.2" fill="#9c1c1c">failed — excluded</text>`);
        return;
      }
      const rel = relative.find((r) => r.language === language)!;
      const width = Math.max(2, scale(rel.median) * trackW);
      parts.push(`<rect x="${trackStart.toFixed(1)}" y="${cy - 6}" width="${trackW.toFixed(1)}" height="12" fill="#e9eff4"/>`);
      parts.push(`<rect x="${trackStart.toFixed(1)}" y="${cy - 6}" width="${width.toFixed(1)}" height="12" fill="${rgb}"/>`);
      const lowX = trackStart + scale(rel.low) * trackW;
      const highX = trackStart + scale(rel.high) * trackW;
      if (highX - lowX >= 1.5) {
        parts.push(`<line x1="${lowX.toFixed(1)}" x2="${highX.toFixed(1)}" y1="${cy}" y2="${cy}" stroke="${INK}" stroke-width="1"/>`);
        parts.push(`<line x1="${lowX.toFixed(1)}" x2="${lowX.toFixed(1)}" y1="${cy - 3.5}" y2="${cy + 3.5}" stroke="${INK}" stroke-width="1"/>`);
        parts.push(`<line x1="${highX.toFixed(1)}" x2="${highX.toFixed(1)}" y1="${cy - 3.5}" y2="${cy + 3.5}" stroke="${INK}" stroke-width="1"/>`);
      }
      const isFastest = Math.abs(rel.median - 1) < 1e-9;
      parts.push(`<text x="${(trackEnd + 10).toFixed(1)}" y="${cy + 4}" font-family="${MONO}" font-size="9.6" font-weight="${isFastest ? 800 : 600}" fill="${INK}">${fmtRatio(rel.median)}</text>`);
    });
    parts.push(`</g>`);
  });

  parts.push(`<text x="${M}" y="${H - 6}" font-family="${MONO}" font-size="9" fill="${INK_3}">Bars: median speed vs fastest (1.00× = fastest) · whiskers: 95% bootstrap CI · higher is better · generated from results/latest.json</text>`);
  parts.push(`</svg>`);
  return parts.join("\n");
}

/* ------------------------------------------------------------------ */
/*  Chart 2 — single → multi-core speedup (small multiples)            */
/* ------------------------------------------------------------------ */

function buildScaling(run: RunRecord): string {
  const count = BENCHMARK_ORDER.length;
  const columns = count > 4 ? 3 : 2;
  const W = columns === 3 ? 1200 : 1000;
  const M = 28;
  const GAP = 16;
  const TOP = 64;
  const PANEL_H = 168;
  const ROW_GAP = 14;
  const rows = Math.ceil(count / columns);
  const panelW = (W - M * 2 - GAP * (columns - 1)) / columns;
  const H = TOP + rows * PANEL_H + (rows - 1) * ROW_GAP + 24;
  const threads = run.maxThreads;

  const groups = BENCHMARK_ORDER.map((benchmark) => {
    const values = LANGUAGE_ORDER.map((language) => {
      const one = cellFor(run, benchmark, language, 1);
      const many = cellFor(run, benchmark, language, threads);
      const speedup =
        okCell(one) && okCell(many) && threads !== 1
          ? one.summary.medianNs / many.summary.medianNs
          : threads === 1 && okCell(many)
            ? 1
            : undefined;
      return { language, speedup };
    });
    return { benchmark, values };
  });

  const allValues = groups.flatMap((g) => g.values.map((v) => v.speedup ?? 0));
  const maxValue = Math.max(1, ...allValues);
  const yMax = Math.max(2, niceCeil(maxValue * 1.12));
  const fmtTick = (v: number) => (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1));

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Single-core to multi-core speedup by kernel and language">`);
  parts.push(`<title>Single to multi-core speedup — ${threads} workers</title>`);
  parts.push(`<desc>Median one-worker time divided by median ${threads}-worker time for each kernel and language, on one shared linear scale. ${captureLine(run)}.</desc>`);
  parts.push(backgroundDefs());
  parts.push(chrome(W, H));

  parts.push(`<text x="${M}" y="30" font-family="${SANS}" font-size="21" font-weight="800" letter-spacing="-0.5" fill="${INK}">Single → multi-core speedup</text>`);
  parts.push(`<text x="${M}" y="48" font-family="${SANS}" font-size="11.5" fill="${INK_3}">Median one-worker time ÷ median ${threads}-worker time · higher is better · bars share one linear scale</text>`);
  parts.push(`<text x="${W - M}" y="30" text-anchor="end" font-family="${MONO}" font-size="10.5" font-weight="600" letter-spacing=".6" fill="${captureColor(run)}">${esc(captureLine(run))}</text>`);

  const legendItems = LANGUAGE_ORDER.map((language) => ({ language, name: LANGUAGE_INFO[language].name }));
  const itemWidth = (name: string) => 8 + 5 + name.length * 6.1 + 15;
  const legendW = legendItems.reduce((acc, item) => acc + itemWidth(item.name), 0) - 15;
  let lx = W - M - legendW;
  for (const item of legendItems) {
    parts.push(`<rect x="${lx.toFixed(1)}" y="40" width="8" height="8" fill="${LANG_HEX[item.language]}"/>`);
    parts.push(`<text x="${(lx + 13).toFixed(1)}" y="48" font-family="${SANS}" font-size="10.5" font-weight="650" fill="${INK_2}">${esc(item.name)}</text>`);
    lx += itemWidth(item.name);
  }

  groups.forEach((group, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = M + col * (panelW + GAP);
    const y = TOP + row * (PANEL_H + ROW_GAP);
    const info = BENCHMARK_INFO[group.benchmark];
    const baseY = y + 136;
    const plotTop = y + 46;
    const plotH = baseY - plotTop;
    const barW = 22;
    const barGap = 8;
    const setW = barW * LANGUAGE_ORDER.length + barGap * (LANGUAGE_ORDER.length - 1);
    const startX = x + (panelW - setW) / 2;

    parts.push(`<g>`);
    parts.push(`<rect x="${x.toFixed(1)}" y="${y}" width="${panelW.toFixed(1)}" height="${PANEL_H}" fill="${SURFACE}" stroke="${RULE}"/>`);
    parts.push(`<text x="${(x + 14).toFixed(1)}" y="${y + 23}" font-family="${SANS}" font-size="14.5" font-weight="760" letter-spacing="-0.2" fill="${INK}">${esc(info.name)}</text>`);

    group.values.forEach((value, vi) => {
      const bx = startX + vi * (barW + barGap);
      const rgb = LANG_HEX[value.language];
      if (value.speedup === undefined) {
        parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${baseY - 6}" text-anchor="middle" font-family="${MONO}" font-size="8" fill="#9c1c1c">n/a</text>`);
      } else {
        const h = Math.max(2, (value.speedup / yMax) * plotH);
        const top = baseY - h;
        parts.push(`<rect x="${bx.toFixed(1)}" y="${top.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="${rgb}"/>`);
        parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${(top - 5).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="8.6" font-weight="650" fill="${INK}">${esc(fmtRatio(value.speedup))}</text>`);
      }
      parts.push(`<text x="${(bx + barW / 2).toFixed(1)}" y="${baseY + 16}" text-anchor="middle" font-family="${MONO}" font-size="8.6" font-weight="600" fill="${INK_3}">${esc(LANGUAGE_INFO[value.language].short)}</text>`);
    });
    parts.push(`<line x1="${(startX - 8).toFixed(1)}" x2="${(startX + setW + 8).toFixed(1)}" y1="${baseY}" y2="${baseY}" stroke="${INK}" stroke-width="1.1"/>`);
    parts.push(`</g>`);
  });

  parts.push(`<text x="${M}" y="${H - 8}" font-family="${MONO}" font-size="9" fill="${INK_3}">${esc(`${run.host.cpu} · ${run.host.logicalCores} logical cores · one worker vs ${threads} workers · shared linear scale, max tick ${fmtTick(yMax)}× · checksum-gated CLI capture`)}</text>`);
  parts.push(`</svg>`);
  return parts.join("\n");
}

/* ------------------------------------------------------------------ */
/*  Chart 0 — overall average speed vs Rust (higher is better)         */
/* ------------------------------------------------------------------ */

const AVERAGE_BASELINE: LanguageId = "rust";

function buildAverage(run: RunRecord): string {
  const W = 1200;
  const H = 436;
  const M = 28;
  const LEFT = 74;
  const GAP = 16;
  const TOP = 84;
  const PANEL_H = 326;
  const panelW = (W - LEFT - M - GAP) / 2;
  const centerOffset = 164;
  const halfH = 82;
  const baselineName = LANGUAGE_INFO[AVERAGE_BASELINE].name;
  const modes: { label: string; threads: number }[] = [
    { label: "Single core · 1 worker", threads: 1 },
    { label: `Multi core · ${run.maxThreads} workers`, threads: run.maxThreads },
  ];

  const rawPanels = modes.map((mode) => {
    const rows = LANGUAGE_ORDER.map((language) => ({
      language,
      info: LANGUAGE_INFO[language],
      avg: averageSpeedVs(run, language, AVERAGE_BASELINE, mode.threads),
    }));
    const total = rows.find((row) => row.avg)?.avg?.total ?? 0;
    return { ...mode, rows, total };
  });
  const allValues = rawPanels.flatMap((panel) => panel.rows.map((row) => row.avg?.value ?? 1));
  const maxDeviation = Math.max(0.02, ...allValues.map((value) => Math.abs(value - 1)));
  const scale = symmetricRatioScale(maxDeviation);
  const yAt = (value: number, panelY: number) =>
    panelY + centerOffset - ((Math.min(scale.bound, Math.max(-scale.bound, value - 1)) / scale.bound) * halfH);
  const axisLabel = (tick: number) => `${tick.toFixed(2)}×`;

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Overall average speed compared with ${esc(baselineName)}, higher is better, diverging scale around 1.00">`);
  parts.push(`<title>Overall average vs ${esc(baselineName)} — ${esc(run.host.cpu)}</title>`);
  parts.push(`<desc>Geometric mean of per-kernel median speedups versus ${esc(baselineName)} at one worker and ${run.maxThreads} workers. Vertical bars rise above the dashed 1.00× baseline when faster than ${esc(baselineName)} and fall below it when slower. The axis is zoomed symmetrically around 1.00×. ${captureLine(run)}.</desc>`);
  parts.push(backgroundDefs());
  parts.push(chrome(W, H));

  parts.push(`<text x="${M}" y="30" font-family="${SANS}" font-size="21" font-weight="800" letter-spacing="-0.5" fill="${INK}">Overall average vs ${esc(baselineName)}</text>`);
  parts.push(`<text x="${M}" y="48" font-family="${SANS}" font-size="11.5" fill="${INK_3}">Geometric mean of per-kernel median speedups vs ${esc(baselineName)} · higher is better · ${fmtRatio(1 - scale.bound)} to ${fmtRatio(1 + scale.bound)} zoomed scale around 1.00×</text>`);
  parts.push(`<text x="${W - M}" y="30" text-anchor="end" font-family="${MONO}" font-size="10.5" font-weight="600" letter-spacing=".6" fill="${captureColor(run)}">${esc(captureLine(run))}</text>`);

  const legendItems = LANGUAGE_ORDER.map((language) => ({ language, name: LANGUAGE_INFO[language].name }));
  const itemWidth = (name: string) => 8 + 5 + name.length * 6.1 + 15;
  const legendW = legendItems.reduce((acc, item) => acc + itemWidth(item.name), 0) - 15;
  let lx = W - M - legendW;
  for (const item of legendItems) {
    parts.push(`<rect x="${lx.toFixed(1)}" y="40" width="8" height="8" fill="${LANG_HEX[item.language]}"/>`);
    parts.push(`<text x="${(lx + 13).toFixed(1)}" y="48" font-family="${SANS}" font-size="10.5" font-weight="650" fill="${INK_2}">${esc(item.name)}</text>`);
    lx += itemWidth(item.name);
  }

  rawPanels.forEach((_, index) => {
    const x = LEFT + index * (panelW + GAP);
    parts.push(`<rect x="${x}" y="${TOP}" width="${panelW}" height="${PANEL_H}" fill="${SURFACE}"/>`);
  });

  const gridLeft = LEFT;
  const gridRight = W - M;
  for (const tick of scale.ticks) {
    const ty = yAt(tick, TOP);
    const isBaseline = Math.abs(tick - 1) < 1e-9;
    if (!isBaseline) {
      parts.push(`<line x1="${gridLeft}" x2="${gridRight}" y1="${ty.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${RULE_SOFT}" stroke-width="1"/>`);
    }
    parts.push(`<text x="${LEFT - 10}" y="${(ty + 3.4).toFixed(1)}" text-anchor="end" font-family="${MONO}" font-size="9.3" font-weight="${isBaseline ? 700 : 400}" fill="${isBaseline ? INK : INK_3}">${axisLabel(tick)}</text>`);
  }
  const baselineY = yAt(1, TOP);
  parts.push(`<line x1="${gridLeft}" x2="${gridRight}" y1="${baselineY.toFixed(1)}" y2="${baselineY.toFixed(1)}" stroke="${INK}" stroke-width="1.3" stroke-dasharray="5 5" opacity=".6"/>`);
  parts.push(`<text x="${gridRight - 4}" y="${(baselineY - 6).toFixed(1)}" text-anchor="end" font-family="${MONO}" font-size="8.8" fill="${INK_3}">${esc(baselineName)} baseline · 1.00×</text>`);

  rawPanels.forEach((panel, index) => {
    const x = LEFT + index * (panelW + GAP);
    const y = TOP;
    parts.push(`<rect x="${x}" y="${y}" width="${panelW}" height="${PANEL_H}" fill="none" stroke="${RULE}"/>`);
    parts.push(`<text x="${x + 18}" y="${y + 29}" font-family="${SANS}" font-size="16" font-weight="760" letter-spacing="-0.2" fill="${INK}">${esc(panel.label)}</text>`);
    parts.push(`<text x="${x + panelW - 18}" y="${y + 29}" text-anchor="end" font-family="${MONO}" font-size="9.3" fill="${INK_3}">${panel.total} kernel${panel.total === 1 ? "" : "s"} · ${esc(baselineName)} = 1.00×</text>`);

    const barW = 26;
    const barGap = 12;
    const setW = barW * LANGUAGE_ORDER.length + barGap * (LANGUAGE_ORDER.length - 1);
    const startX = x + (panelW - setW) / 2;
    const centerY = y + centerOffset;
    const bottomPlot = centerY + halfH;
    const leader = [...panel.rows]
      .filter((row) => row.avg !== undefined)
      .sort((a, b) => b.avg!.value - a.avg!.value)[0];

    panel.rows.forEach((row, i) => {
      const bx = startX + i * (barW + barGap);
      const rgb = LANG_HEX[row.language];
      const labelX = bx + barW / 2;
      if (row.avg === undefined) {
        parts.push(`<text x="${labelX.toFixed(1)}" y="${centerY - 8}" text-anchor="middle" font-family="${MONO}" font-size="9" fill="#9c1c1c">no data</text>`);
      } else {
        const deviation = row.avg.value - 1;
        const h = Math.max(2, Math.min(1, Math.abs(deviation) / scale.bound) * halfH);
        const isLeader = leader !== undefined && leader.language === row.language;
        let valueY: number;
        if (deviation >= -1e-12) {
          const top = centerY - h;
          parts.push(`<rect x="${bx.toFixed(1)}" y="${top.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="${rgb}"/>`);
          valueY = top - 7;
        } else {
          const top = centerY;
          parts.push(`<rect x="${bx.toFixed(1)}" y="${top.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" fill="${rgb}"/>`);
          valueY = top + h + 14;
        }
        parts.push(`<text x="${labelX.toFixed(1)}" y="${valueY.toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="10.3" font-weight="${isLeader ? 800 : 650}" fill="${INK}">${fmtRatio(row.avg.value)}</text>`);
      }
      parts.push(`<line x1="${(bx - 6).toFixed(1)}" x2="${(bx + barW + 6).toFixed(1)}" y1="${bottomPlot}" y2="${bottomPlot}" stroke="${RULE_STRONG}" stroke-width="1"/>`);
      parts.push(`<text x="${labelX.toFixed(1)}" y="${bottomPlot + 42}" text-anchor="middle" font-family="${SANS}" font-size="10" font-weight="650" fill="${INK}">${esc(row.info.short)}</text>`);
      if (row.avg !== undefined && row.avg.count < row.avg.total) {
        parts.push(`<text x="${labelX.toFixed(1)}" y="${bottomPlot + 55}" text-anchor="middle" font-family="${MONO}" font-size="8" fill="${INK_3}">n=${row.avg.count}/${row.avg.total}</text>`);
      }
    });
  });

  parts.push(`<text x="${M}" y="${H - 8}" font-family="${MONO}" font-size="9" fill="${INK_3}">Score = (Π ${esc(baselineName)} median ÷ language median)^(1/n) over successful kernels · bars up are faster than ${esc(baselineName)}, bars down are slower · axis zoomed around 1.00×</text>`);
  parts.push(`</svg>`);
  return parts.join("\n");
}

async function loadLatest(): Promise<RunRecord> {
  const latestPath = join(RESULTS_DIR, "latest.json");
  let latest: RunRecord;
  try {
    latest = JSON.parse(await readFile(latestPath, "utf8")) as RunRecord;
  } catch {
    throw new Error("No results/latest.json found. Run `bun run bench` first.");
  }
  const rawPath = join(RAW_DIR, `${latest.runId}.json`);
  let record = latest;
  try {
    record = JSON.parse(await readFile(rawPath, "utf8")) as RunRecord;
  } catch {
    // Fall back to the already-normalized latest receipt.
  }
  return analyzeRun(record);
}


const README_PATH = join(ROOT, "README.md");
const CHART_BLOCK_START = "<!-- charts:start -->";
const CHART_BLOCK_END = "<!-- charts:end -->";

function readmeChartBlock(run: RunRecord): string {
  const threads = [...run.threads].sort((a, b) => a - b);
  const tiers = run.tiers ?? ["native"];
  const mode = tiers.length > 1 ? "native + scaled" : tiers[0] === "scaled" ? "scaled seven-language" : "native full-size";
  const receipt = run.quick
    ? `**Current receipt: quick capture.** ${run.samplesRequested} samples per cell, worker counts ${threads.join(", ")}, smaller inputs. These charts exercise the pipeline and are not headline results. Run \`bun run bench && bun run bench:charts\` to replace them with a full capture.`
    : `**Current receipt: ${mode} capture.** ${run.samplesRequested} samples per cell, worker counts ${threads.join(", ")}, captured ${fmtDate(run.startedAt)} on ${run.host.cpu}. Native full-size workloads: \`bun run bench -- --tier native\`.`;
  return [
    CHART_BLOCK_START,
    `> ${receipt}`,
    "",
    '<p align="center">',
    '  <img src=".github/assets/charts/average.svg" alt="Overall average speed vs Rust: geometric mean of per-kernel speedups, higher is better" width="100%" />',
    "</p>",
    '<p align="center"><sub>Overall average vs Rust · geometric mean of per-kernel median speedups · higher is better · dashed baseline is Rust at 1.00×; the diverging axis is zoomed symmetrically around it.</sub></p>',
    "",
    '<p align="center">',
    '  <img src=".github/assets/charts/scoreboard.svg" alt="Multi-core scoreboard: median wall time relative to the fastest language per kernel" width="100%" />',
    "</p>",
    '<p align="center"><sub>Multi-core scoreboard · relative median wall time on a log scale · lower is better · whiskers are 95% bootstrap intervals.</sub></p>',
    "",
    '<p align="center">',
    '  <img src=".github/assets/charts/scaling.svg" alt="Single-core to multi-core speedup by kernel and language" width="100%" />',
    "</p>",
    '<p align="center"><sub>Scaling · one-worker median time divided by multi-worker median time · higher is better.</sub></p>',
    CHART_BLOCK_END,
  ].join("\n");
}

async function updateReadmeChartBlock(run: RunRecord): Promise<boolean> {
  let readme: string;
  try {
    readme = await readFile(README_PATH, "utf8");
  } catch {
    return false;
  }
  const start = readme.indexOf(CHART_BLOCK_START);
  const end = readme.indexOf(CHART_BLOCK_END);
  if (start === -1 || end === -1 || end < start) return false;
  const next = `${readme.slice(0, start)}${readmeChartBlock(run)}${readme.slice(end + CHART_BLOCK_END.length)}`;
  await writeFile(README_PATH, next, "utf8");
  return true;
}

export interface GeneratedCharts {
  average: string;
  scoreboard: string;
  scaling: string;
  readmeUpdated: boolean;
  run: RunRecord;
}

export async function generateReadmeCharts(): Promise<GeneratedCharts> {
  const run = await loadLatest();
  const errors: string[] = [];
  for (const benchmark of new Set(run.cells.filter((c) => c.status === "ok").map((c) => c.benchmark))) {
    const checksums = new Set(
      run.cells.filter((c) => c.benchmark === benchmark && c.status === "ok").map((c) => c.checksum),
    );
    if (checksums.size !== 1) errors.push(`${benchmark}: checksum mismatch`);
  }
  if (errors.length > 0) {
    throw new Error(`Refusing to draw charts from an inconsistent receipt: ${errors.join("; ")}`);
  }
  await mkdir(CHART_DIR, { recursive: true });
  const average = join(CHART_DIR, "average.svg");
  const scoreboard = join(CHART_DIR, "scoreboard.svg");
  const scaling = join(CHART_DIR, "scaling.svg");
  await writeFile(average, `${buildAverage(run)}\n`, "utf8");
  await writeFile(scoreboard, `${buildScoreboard(run)}\n`, "utf8");
  await writeFile(scaling, `${buildScaling(run)}\n`, "utf8");
  const readmeUpdated = await updateReadmeChartBlock(run);
  return { average, scoreboard, scaling, readmeUpdated, run };
}

export { formatBenchmarkSize };
