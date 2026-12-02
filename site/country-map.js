function mapElement(tag, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

async function renderCountryMap(charts, byCountry) {
  const status = document.querySelector("#map-status");
  const available = charts.map(chart => Boolean(chart?.hasWorkIds));
  const haveBothYears = available.every(Boolean);
  if (!available.some(Boolean)) {
    status.textContent = "Country paper counts are unavailable for this snapshot.";
    return;
  }

  try {
    const response = await fetch("./world-map.json?v=2");
    if (!response.ok) throw new Error("Missing world map");
    const geometry = await response.json();
    const svg = document.querySelector("#map-world");
    svg.setAttribute("viewBox", geometry.viewBox);
    const land = mapElement("g", { class: "map-land" });
    if (geometry.contextPath) land.append(mapElement("path", { d: geometry.contextPath }));
    const entries = [];
    const regions = new Map();
    const maxTotal = Math.max(0, ...Array.from(byCountry.values(), country =>
      country.workIds[0].size + country.workIds[1].size));
    const names = new Intl.DisplayNames("en", { type: "region" });
    for (const { code, point, d, small } of geometry.countries) {
      const country = byCountry.get(code);
      const name = country?.name ?? names.of(code);
      const counts = available.map((valid, i) => valid ? country?.workIds[i].size ?? 0 : null);
      const hasPapers = counts.some(count => count > 0);
      const group = mapElement("g", { "data-country": code });
      const title = mapElement("title");
      title.textContent = `${name} · 2025: ${counts[0] ?? "—"} · 2026: ${counts[1] ?? "—"}`;
      if (haveBothYears) {
        const total = counts[0] + counts[1];
        group.dataset.total = total;
        if (total > 0) {
          const intensity = maxTotal === 1 ? 0 : (total - 1) / (maxTotal - 1);
          group.style.setProperty("--map-intensity", `${intensity * 100}%`);
        }
        title.textContent += ` · Total: ${total}`;
      }
      group.append(title);
      if (d) group.append(mapElement("path", { d }));
      if (!d || (small && hasPapers)) group.append(mapElement("circle", { cx: point[0], cy: point[1], r: 2.2 }));
      land.append(group);
      const entry = { code, name, point, counts };
      if (hasPapers) entries.push(entry);
      regions.set(code, { ...entry, group });
    }
    const labels = mapElement("g", { class: "map-label-layer" });
    const grid = mapElement("path", { class: "map-grid", d: geometry.graticulePath });
    svg.replaceChildren(grid, land, labels);
    const viewport = svg.parentElement;
    viewport.hidden = false;
    drawMapLabels(labels, entries);

    const picker = document.querySelector("#map-country");
    for (const { code, name } of [...regions.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      picker.add(new Option(name, code));
    }
    const detail = document.querySelector("#map-detail");
    let selected;
    function selectCountry(code) {
      selected?.group.classList.remove("selected");
      labels.querySelector(".selected")?.classList.remove("selected");
      selected = regions.get(code);
      picker.value = selected?.code ?? "";
      detail.replaceChildren();
      if (!selected) return;
      selected.group.classList.add("selected");
      labels.querySelector(`[data-country-label="${code}"]`)?.classList.add("selected");
      const name = document.createElement("strong");
      name.textContent = selected.name;
      detail.append(name);
      years.forEach((year, index) => {
        const item = document.createElement("div");
        item.append(`${year} · `);
        const number = document.createElement("div");
        if (available[index]) appendPaperCount(number, byCountry.get(code)?.workIds[index] ?? new Set(), selected.name, year);
        else number.textContent = "—";
        item.append(number);
        detail.append(item);
      });
    }
    picker.addEventListener("change", () => {
      selectCountry(picker.value);
      if (!selected || viewport.scrollWidth <= viewport.clientWidth) return;
      const target = labels.querySelector(".selected") ?? selected.group;
      const box = target.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      if (box.left < frame.left || box.right > frame.right) {
        viewport.scrollLeft += (box.left + box.right - frame.left - frame.right) / 2;
      }
    });
    svg.addEventListener("click", event => {
      const target = event.target.closest("[data-country-label], [data-country]");
      if (target) selectCountry(target.dataset.countryLabel ?? target.dataset.country);
    });
    picker.hidden = false;
    if (haveBothYears) {
      const positiveScale = document.querySelector("#map-positive-scale");
      if (maxTotal > 0) {
        positiveScale.classList.toggle("single-value", maxTotal === 1);
        document.querySelector("#map-maximum").textContent = numberFormat.format(maxTotal);
        positiveScale.hidden = false;
      }
      document.querySelector("#map-scale").hidden = false;
    }
    document.querySelector(".map-footer").hidden = false;
    status.hidden = true;
    if (!haveBothYears) document.querySelector("#map-key").append(" · Combined totals unavailable");
  } catch (error) {
    document.querySelector(".map-viewport").hidden = true;
    status.textContent = "The country map could not be loaded.";
    console.error("Country map:", error);
  }
}
