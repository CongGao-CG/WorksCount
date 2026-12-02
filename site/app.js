const numberFormat = new Intl.NumberFormat("en-US");
const percentFormat = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
});
const years = [2025, 2026];

function hasCounts(journal, field) {
  return years.every(year => {
    const count = journal[`${field}_${year}`];
    return Number.isSafeInteger(count) && count >= 0;
  });
}

function openAlexLink(href, text) {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = text;
  return link;
}

function appendYearCounts(row, journal, field) {
  for (const year of years) {
    const cell = document.createElement("td");
    cell.className = "numeric";
    const count = journal[`${field}_${year}`];
    if (!Number.isSafeInteger(count) || count < 0) {
      cell.textContent = "Unavailable";
      row.append(cell);
      continue;
    }
    const filters = ["type:article", `primary_location.source.id:${journal.source_id}`, `publication_year:${year}`];
    if (field === "cyclone_articles") filters.push("topics.id:T11483");
    const url = new URL("https://openalex.org/works");
    url.searchParams.set("filter", filters.join(","));
    cell.append(openAlexLink(url.href, numberFormat.format(count)));
    if (year === 2026) {
      const previous = journal[`${field}_2025`];
      const ratio = Number.isSafeInteger(previous) && previous > 0 ? percentFormat.format(count / previous) : "N/A";
      cell.append(` (${ratio})`);
    }
    row.append(cell);
  }
}

function renderRows(rows, journals) {
  const fragment = document.createDocumentFragment();
  for (const journal of journals) {
    const row = document.createElement("tr");
    const label = document.createElement("th");
    label.scope = "row";
    label.append(openAlexLink(`https://openalex.org/sources/${journal.source_id}`, journal.name));
    row.append(label);
    appendYearCounts(row, journal, "articles");
    appendYearCounts(row, journal, "cyclone_articles");
    fragment.append(row);
  }
  rows.replaceChildren(fragment);
}

function knownCountryChart(chart) {
  if (!chart || !Number.isSafeInteger(chart.paper_count) || chart.paper_count < 0 ||
      !Array.isArray(chart.countries) || Boolean(chart.paper_count) !== Boolean(chart.countries.length)) return null;

  const countries = [];
  let paperCount = chart.paper_count;
  for (const entry of chart.countries) {
    if (!entry || !Number.isFinite(entry.weight) || entry.weight <= 0) return null;
    if (entry.code === null) {
      paperCount -= entry.weight;
    } else if (typeof entry.code === "string" && /^[A-Z]{2}$/.test(entry.code)) {
      countries.push(entry);
    } else {
      return null;
    }
  }
  if (!Number.isSafeInteger(paperCount) || paperCount < 0 || Boolean(paperCount) !== Boolean(countries.length)) return null;
  return { paper_count: paperCount, countries };
}

function countryRow({ name, color, weights }, charts) {
  const row = document.createElement("tr");
  const label = document.createElement("th");
  label.scope = "row";
  if (color) {
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.backgroundColor = color;
    label.append(swatch);
  }
  label.append(name);
  row.append(label);
  for (const [index, chart] of charts.entries()) {
    const cell = document.createElement("td");
    cell.className = "numeric";
    if (chart?.paper_count) {
      const share = weights[index] / chart.paper_count;
      cell.textContent = share > 0 && share < 0.0005 ? "<0.1%" : percentFormat.format(share);
    } else {
      cell.textContent = "—";
    }
    row.append(cell);
  }
  return row;
}

function renderPie(figure, chart, slices, index) {
  if (!chart) return;
  const scope = figure.querySelector(".country-scope");
  const papers = chart.paper_count === 1 ? "paper" : "papers";
  scope.textContent = `${numberFormat.format(chart.paper_count)} cyclone ${papers} with a recorded country`;
  if (chart.paper_count === 0) return;

  let start = 0;
  const stops = [];
  const active = slices.filter(slice => slice.weights[index] > 0);
  for (const { color, weights } of active) {
    const end = start + 100 * weights[index] / chart.paper_count;
    stops.push(`${color} ${start}% ${end}%`);
    start = end;
  }
  const pie = figure.querySelector(".country-pie");
  pie.style.background = active.length === 1 ? active[0].color : `conic-gradient(${stops.join(", ")})`;
  pie.hidden = false;
}

function renderCountryCharts(chartsByYear) {
  const charts = years.map(year => knownCountryChart(chartsByYear[year]));
  const regionNames = new Intl.DisplayNames("en", { type: "region" });
  const byCountry = new Map();
  for (const [index, chart] of charts.entries()) {
    for (const { code, weight } of chart?.countries ?? []) {
      if (!byCountry.has(code)) {
        byCountry.set(code, { name: regionNames.of(code), total: 0, weights: [0, 0] });
      }
      const country = byCountry.get(code);
      country.weights[index] += weight;
      country.total += weight;
    }
  }

  const countries = [...byCountry.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const colors = ["#067763", "#4776a0", "#cd8452", "#82679d", "#ac9a43", "#97b9ac"];
  const separateCount = countries.length > colors.length ? colors.length - 1 : countries.length;
  const slices = countries.slice(0, separateCount).map((country, index) => ({ ...country, color: colors[index] }));
  const others = countries.slice(separateCount);
  if (others.length) {
    slices.push({
      name: "Other countries", color: colors.at(-1),
      weights: years.map((_, index) => others.reduce((sum, country) => sum + country.weights[index], 0)),
    });
    document.querySelector("#country-others tbody").replaceChildren(...others.map(country => countryRow(country, charts)));
    const details = document.querySelector("#country-details");
    details.querySelector("summary").textContent = `Other countries (${others.length})`;
    details.hidden = false;
  }
  years.forEach((year, index) => renderPie(document.querySelector(`#country-${year}`), charts[index], slices, index));
  if (slices.length) {
    document.querySelector("#country-legend tbody").replaceChildren(...slices.map(country => countryRow(country, charts)));
    document.querySelector("#country-distribution").hidden = false;
  }
}

async function loadCounts() {
  const status = document.querySelector("#status");
  try {
    const response = await fetch("./data.json?schema=country-charts", { cache: "no-cache" });
    if (!response.ok) throw new Error("Missing count data");
    const { updated_at, journals, country_charts, country_chart } = await response.json();
    const date = new Date(updated_at);
    if (typeof updated_at !== "string" || Number.isNaN(date.getTime()) ||
        !Array.isArray(journals) || journals.length === 0 ||
        !journals.every(journal => journal && typeof journal.name === "string" &&
          hasCounts(journal, "articles"))) {
      throw new Error("Invalid count data");
    }
    renderRows(document.querySelector("#rows"), journals);
    const updated = document.querySelector("#updated");
    updated.dateTime = updated_at;
    updated.textContent = dateFormat.format(date) + " UTC";
    document.querySelector(".snapshot").hidden = false;
    document.querySelector(".dashboard").hidden = false;
    status.hidden = true;
    renderCountryCharts(country_charts ?? { 2026: country_chart });
  } catch {
    status.textContent = "Article counts are currently unavailable. Please check again after the next update.";
  }
}

loadCounts();
