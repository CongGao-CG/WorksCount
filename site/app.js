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

function renderRecentPapers(papers, journals) {
  const names = new Map(journals.map(journal => [journal.source_id, journal.name]));
  if (!Array.isArray(papers) || !papers.every(paper =>
    paper && /^W\d+$/.test(paper.id) && typeof paper.title === "string" &&
    names.has(paper.source_id) && /^\d{4}-\d{2}-\d{2}$/.test(paper.publication_date) &&
    Number.isFinite(Date.parse(paper.publication_date)))) return;

  const ordered = [...papers].sort((a, b) =>
    b.publication_date.localeCompare(a.publication_date) || a.title.localeCompare(b.title));
  const days = document.querySelector("#recent-days");
  const status = document.querySelector("#recent-status");
  const list = document.querySelector("#recent-list");
  function update() {
    const windowDays = days.valueAsNumber;
    if (!days.validity.valid || !Number.isInteger(windowDays)) {
      list.replaceChildren();
      list.hidden = true;
      status.textContent = "Enter a whole number of days greater than zero.";
      return;
    }
    const dayMs = 86_400_000;
    const today = Math.floor(Date.now() / dayMs);
    const items = document.createDocumentFragment();
    for (const paper of ordered) {
      const published = Date.parse(paper.publication_date);
      const age = today - published / dayMs;
      if (age < 0 || age >= windowDays) continue;
      const item = document.createElement("li");
      const meta = document.createElement("p");
      meta.className = "paper-meta";
      const date = document.createElement("time");
      date.dateTime = paper.publication_date;
      date.textContent = dateFormat.format(published);
      meta.append(names.get(paper.source_id), " · ", date);
      item.append(openAlexLink(`https://openalex.org/${paper.id}`, paper.title), meta);
      items.append(item);
    }
    const count = items.childElementCount;
    status.textContent = count ? `${numberFormat.format(count)} ${count === 1 ? "paper" : "papers"}` :
      "No cyclone papers published in this period.";
    list.replaceChildren(items);
    list.hidden = !count;
  }
  document.querySelector("#recent-filter").hidden = false;
  days.addEventListener("input", update);
  update();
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
  const hasWorkIds = countries.every(entry => Array.isArray(entry.work_ids) &&
    entry.work_ids.length > 0 && entry.work_ids.every(id => typeof id === "string" && /^W\d+$/.test(id)));
  return { paper_count: paperCount, countries, hasWorkIds };
}

function paperCountLink(ids, text, description) {
  const url = new URL("https://openalex.org/works");
  url.searchParams.set("filter", `ids.openalex:${ids.join("|")}`);
  const link = openAlexLink(url.href, text);
  link.setAttribute("aria-label", description);
  return link;
}

function appendPaperCount(cell, workIds, name, year) {
  const count = workIds.size;
  if (!count) {
    cell.textContent = "0";
    return;
  }
  const ids = [...workIds];
  const description = `${name}, ${year}: ${numberFormat.format(count)} ${count === 1 ? "paper" : "papers"} on OpenAlex`;
  // OpenAlex accepts at most 100 work IDs per filter.
  if (count <= 100) {
    cell.append(paperCountLink(ids, numberFormat.format(count), description));
    return;
  }
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = numberFormat.format(count);
  details.append(summary);
  for (let start = 0; start < count; start += 100) {
    const batch = ids.slice(start, start + 100);
    const range = `${start + 1}–${start + batch.length}`;
    const line = document.createElement("div");
    line.append(paperCountLink(batch, range, `${description}, papers ${range}`));
    details.append(line);
  }
  cell.append(details);
}

function countryRow({ name, color, workIds }, charts) {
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
    if (chart?.hasWorkIds) {
      appendPaperCount(cell, workIds[index], name, years[index]);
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
  scope.textContent = numberFormat.format(chart.paper_count);
  scope.title = `${scope.textContent} cyclone ${papers} with a recorded first-author country`;
  figure.setAttribute("aria-label", `${years[index]}: ${scope.title}`);
  if (chart.paper_count === 0) return;

  const pie = figure.querySelector(".country-pie");
  const disc = document.createElement("div");
  disc.className = "pie-disc";
  const leaders = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  leaders.classList.add("pie-leaders");
  const columns = ["left", "right"].map(side => {
    const column = document.createElement("div");
    column.className = `pie-labels ${side}`;
    return column;
  });
  const stops = [];
  const labels = [];
  let start = 0;
  const active = slices.filter(slice => slice.weights[index] > 0);
  for (const { name, color, weights } of active) {
    const end = start + 100 * weights[index] / chart.paper_count;
    const angle = (start + end) / 200 * Math.PI * 2 - Math.PI / 2;
    const label = document.createElement("span");
    label.className = "pie-label";
    label.textContent = name;
    const line = document.createElementNS(leaders.namespaceURI, "polyline");
    leaders.append(line);
    labels.push({ label, line, dx: Math.cos(angle), dy: Math.sin(angle) });
    stops.push(`${color} ${start}% ${end}%`);
    start = end;
  }
  labels.sort((a, b) => a.dy - b.dy);
  for (const { label, dx } of labels) columns[dx < 0 ? 0 : 1].append(label);
  disc.style.background = active.length === 1 ? active[0].color : `conic-gradient(${stops.join(", ")})`;
  pie.replaceChildren(columns[0], disc, columns[1], leaders);
  pie.hidden = false;

  function positionLeaders() {
    const box = pie.getBoundingClientRect();
    const circle = disc.getBoundingClientRect();
    const radius = circle.width / 2;
    const cx = circle.left - box.left + radius;
    const cy = circle.top - box.top + radius;
    for (const { label, line, dx, dy } of labels) {
      const text = label.getBoundingClientRect();
      const side = dx < 0 ? -1 : 1;
      const x = (dx < 0 ? text.right + 2 : text.left - 2) - box.left;
      const y = text.top - box.top + text.height / 2;
      line.setAttribute("points", `${cx + radius * dx},${cy + radius * dy} ${cx + side * (radius + 3)},${cy + radius * dy} ${x},${y}`);
    }
  }
  const observer = new ResizeObserver(positionLeaders);
  observer.observe(pie);
  for (const { label } of labels) observer.observe(label);
}

function collectCountries(charts) {
  const regionNames = new Intl.DisplayNames("en", { type: "region" });
  const byCountry = new Map();
  for (const [index, chart] of charts.entries()) {
    for (const { code, weight, work_ids } of chart?.countries ?? []) {
      if (!byCountry.has(code)) {
        const name = code === "HK" ? "Hong Kong" : regionNames.of(code);
        byCountry.set(code, { name, total: 0, weights: [0, 0], workIds: [new Set(), new Set()] });
      }
      const country = byCountry.get(code);
      country.weights[index] += weight;
      country.total += weight;
      if (chart.hasWorkIds) {
        for (const id of work_ids) country.workIds[index].add(id);
      }
    }
  }

  return byCountry;
}

function renderCountryCharts(charts, byCountry) {
  const countries = [...byCountry.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const colors = ["#067763", "#4776a0", "#cd8452", "#82679d", "#ac9a43", "#97b9ac"];
  const separateCount = countries.length > colors.length ? colors.length - 1 : countries.length;
  const slices = countries.slice(0, separateCount).map((country, index) => ({ ...country, color: colors[index] }));
  const others = countries.slice(separateCount);
  if (others.length) {
    slices.push({
      name: "Other countries", color: colors.at(-1),
      weights: years.map((_, index) => others.reduce((sum, country) => sum + country.weights[index], 0)),
      workIds: years.map((_, index) => new Set(others.flatMap(country => [...country.workIds[index]]))),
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
    const response = await fetch("./data.json?schema=cyclone-papers", { cache: "no-cache" });
    if (!response.ok) throw new Error("Missing count data");
    const { updated_at, journals, country_charts, country_chart, cyclone_papers } = await response.json();
    const date = new Date(updated_at);
    if (typeof updated_at !== "string" || Number.isNaN(date.getTime()) ||
        !Array.isArray(journals) || journals.length === 0 ||
        !journals.every(journal => journal && typeof journal.name === "string" &&
          hasCounts(journal, "articles"))) {
      throw new Error("Invalid count data");
    }
    renderRows(document.querySelector("#rows"), journals);
    renderRecentPapers(cyclone_papers, journals);
    const updated = document.querySelector("#updated");
    updated.dateTime = updated_at;
    updated.textContent = dateFormat.format(date) + " UTC";
    document.querySelector(".snapshot").hidden = false;
    document.querySelector(".dashboard").hidden = false;
    status.hidden = true;
    const chartsByYear = country_charts ?? { 2026: country_chart };
    const charts = years.map(year => knownCountryChart(chartsByYear[year]));
    const byCountry = collectCountries(charts);
    renderCountryCharts(charts, byCountry);
    renderCountryMap(charts, byCountry);
  } catch {
    status.textContent = "Article counts are currently unavailable. Please check again after the next update.";
  }
}

loadCounts();
