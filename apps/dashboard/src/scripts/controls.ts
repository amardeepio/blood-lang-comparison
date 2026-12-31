const scoreboard = document.getElementById("scoreboard");

if (scoreboard) {
  const modes = ["single", "multi"] as const;
  const metrics = ["relative", "time", "throughput"] as const;
  type Mode = (typeof modes)[number];
  type Metric = (typeof metrics)[number];

  const modeButtons = Array.from(
    scoreboard.querySelectorAll<HTMLButtonElement>("[data-mode-btn]"),
  );
  const metricButtons = Array.from(
    scoreboard.querySelectorAll<HTMLButtonElement>("[data-metric-btn]"),
  );
  const variants = Array.from(
    scoreboard.querySelectorAll<HTMLElement>("[data-variant-mode][data-variant-metric]"),
  );

  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get("mode");
  const initialMetric = params.get("metric");
  const state: { mode: Mode; metric: Metric } = {
    mode: modes.includes(initialMode as Mode) ? (initialMode as Mode) : "multi",
    metric: metrics.includes(initialMetric as Metric) ? (initialMetric as Metric) : "relative",
  };

  function syncUrl() {
    const next = new URLSearchParams(window.location.search);
    next.set("mode", state.mode);
    next.set("metric", state.metric);
    window.history.replaceState(null, "", `${window.location.pathname}?${next.toString()}${window.location.hash}`);
  }

  function apply() {
    scoreboard!.dataset.mode = state.mode;
    scoreboard!.dataset.metric = state.metric;
    for (const button of modeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.modeBtn === state.mode));
    }
    for (const button of metricButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.metricBtn === state.metric));
    }
    for (const variant of variants) {
      const matches = variant.dataset.variantMode === state.mode && variant.dataset.variantMetric === state.metric;
      variant.hidden = !matches;
    }
  }

  for (const button of modeButtons) {
    button.addEventListener("click", () => {
      const value = button.dataset.modeBtn as Mode;
      if (!modes.includes(value)) return;
      state.mode = value;
      apply();
      syncUrl();
    });
  }

  for (const button of metricButtons) {
    button.addEventListener("click", () => {
      const value = button.dataset.metricBtn as Metric;
      if (!metrics.includes(value)) return;
      state.metric = value;
      apply();
      syncUrl();
    });
  }

  apply();
}

const averageSection = document.querySelector<HTMLElement>("[data-average-section]");

if (
  averageSection &&
  "IntersectionObserver" in window &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches
) {
  averageSection.classList.add("is-armed");
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          averageSection.classList.add("is-inview");
          observer.disconnect();
        }
      }
    },
    { threshold: 0.15 },
  );
  observer.observe(averageSection);
}

const table = document.querySelector<HTMLTableElement>("[data-results-table]");
const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang-filter]"));

if (table && filterButtons.length > 0) {
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-lang]"));
  let active = "all";

  function applyFilter() {
    for (const row of rows) {
      row.hidden = active !== "all" && row.dataset.lang !== active;
    }
    for (const button of filterButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.langFilter === active));
    }
  }

  for (const button of filterButtons) {
    button.addEventListener("click", () => {
      active = button.dataset.langFilter ?? "all";
      applyFilter();
    });
  }
}
