function drawMapLabels(layer, entries) {
  const { x: west, y: north, width, height } = layer.ownerSVGElement.viewBox.baseVal;
  const leaders = mapElement("g");
  const labels = mapElement("g");
  layer.replaceChildren(leaders, labels);
  const labelHeight = 19;
  const gap = 4;
  const rows = Array.from({ length: Math.floor((height - gap) / (labelHeight + gap)) }, () => []);

  const items = entries.map(({ code, name, counts, point }) => {
    const group = mapElement("g", { class: "map-label", "data-country-label": code,
      "font-family": "system-ui, sans-serif", "font-size": 13 });
    const back = mapElement("rect", { class: "map-label-back", height: labelHeight, rx: 2 });
    const text = mapElement("text", { x: 4, y: 14 });
    const nameText = mapElement("tspan", { class: "map-label-name" });
    const countText = mapElement("tspan", { class: "map-label-counts", dx: 6 });
    nameText.textContent = name;
    countText.textContent = " " + counts.map(count => count ?? "—").join(" / ");
    text.append(nameText, countText);
    group.append(back, text);
    labels.append(group);
    const boxWidth = Math.ceil(text.getBBox().width) + 10;
    back.setAttribute("width", boxWidth);
    return { code, point, group, boxWidth };
  });
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const crosses = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
  const closest = (p, box) => [clamp(p[0], box.left, box.right), clamp(p[1], box.top, box.bottom)];
  function cutsBox(a, b, box) {
    const tl = [box.left, box.top], tr = [box.right, box.top];
    const bl = [box.left, box.bottom], br = [box.right, box.bottom];
    return crosses(a, b, tl, tr) || crosses(a, b, tr, br) ||
      crosses(a, b, br, bl) || crosses(a, b, bl, tl);
  }

  // Reserve room for crowded groups first. Each row contains disjoint label boxes.
  for (const item of items) {
    item.neighbors = items.filter(other => distance(item.point, other.point) < 65).length;
  }
  items.sort((a, b) => b.neighbors - a.neighbors || a.code.localeCompare(b.code));
  const placed = [];
  for (const { code, point, group, boxWidth } of items) {
    let best;
    for (const [index, row] of rows.entries()) {
      const top = north + gap + index * (labelHeight + gap);
      const bottom = top + labelHeight;
      if (best && Math.max(top - point[1], point[1] - bottom) > best.score) continue;
      let start = west + gap;
      for (const next of [...row, { left: west + width }]) {
        const end = next.left - gap - boxWidth;
        if (end >= start) {
          for (const desired of [point[0] - boxWidth / 2, point[0] - boxWidth - 7, point[0] + 7]) {
            const left = clamp(desired, start, end);
            const box = { left, right: left + boxWidth, top, bottom };
            const tip = closest(point, box);
            let score = distance(point, tip) + .04 * Math.abs(point[0] - (left + boxWidth / 2));
            if (best && score >= best.score) continue;
            for (const other of items) {
              if (distance(other.point, closest(other.point, box)) < 4) score += 150;
            }
            for (const other of placed) {
              if (cutsBox(point, tip, other.box) || cutsBox(other.point, other.tip, box)) score += 125;
              if (crosses(point, tip, other.point, other.tip)) score += 60;
            }
            if (!best || score < best.score) best = { box, tip, row, score };
          }
        }
        start = next.right + gap;
      }
    }
    if (!best) {
      const left = clamp(point[0] - boxWidth / 2, west + gap, west + width - gap - boxWidth);
      const top = north + gap + rows.length * (labelHeight + gap);
      const box = { left, right: left + boxWidth, top, bottom: top + labelHeight };
      const row = [];
      rows.push(row);
      layer.ownerSVGElement.viewBox.baseVal.height = box.bottom + gap - north;
      best = { box, tip: closest(point, box), row };
    }
    const { box, tip, row } = best;
    row.push(box);
    row.sort((a, b) => a.left - b.left);
    placed.push({ point, tip, box });
    group.setAttribute("transform", `translate(${box.left} ${box.top})`);
    leaders.append(
      mapElement("line", { class: "map-label-line", "data-country-line": code,
        x1: point[0], y1: point[1], x2: tip[0], y2: tip[1] }),
      mapElement("circle", { class: "map-label-dot", "data-country-dot": code, cx: point[0], cy: point[1], r: 1.8 })
    );
  }
}
