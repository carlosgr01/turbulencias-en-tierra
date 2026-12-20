/* Turbulencias en tierra — Carlos Gracia Ruiz (UOC, Visualización de datos). Licencia MIT. */
"use strict";

const C = { MET: "#257de0", APT: "#f47230", ATC: "#00b894", OTH: "#9c9b94", ink: "#1d1d1b", ink2: "#55544f", grid: "#ecebe5", muted: "#c9c8c1", spain: "#c0262d" };
const GL = { MET: "Meteorología", APT: "Capacidad del aeropuerto", ATC: "Control aéreo", OTH: "Disrupciones y otros" };
const GROUPS = ["MET", "APT", "ATC", "OTH"];
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const loc = d3.formatLocale({ decimal: ",", thousands: ".", grouping: [3], currency: ["", " €"] });
const fInt = loc.format(",.0f"), f1 = loc.format(",.1f"), f2 = loc.format(",.2f"), fPct = (v) => f1(v) + " %";
const fMill = (v) => f1(v / 1e6) + " M";
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const CFG = { displayModeBar: false, responsive: true };
const AX = (o = {}) => Object.assign({ gridcolor: C.grid, zeroline: false, linecolor: "#bdbcb5", tickfont: { size: 13, color: C.ink2 }, title: { font: { size: 13, color: C.ink2 } } }, o);
const LAY = (o = {}) => Object.assign({
  font: { family: '"Segoe UI", system-ui, sans-serif', size: 14, color: C.ink }, separators: ",.",
  paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", margin: { l: 60, r: 20, t: 10, b: 50 },
  hoverlabel: { bgcolor: "#fff", bordercolor: "#cfcec8", font: { color: C.ink } }, showlegend: false
}, o);
const typoKey = (t) => !t ? null : t.includes("Meteo") || t.includes("Tormentas") ? "MET" : t.includes("Capacidad") ? "APT" : t.includes("Control") ? "ATC" : "OTH";
const tip = document.getElementById("tip");
function showTip(ev, html) { tip.innerHTML = html; tip.hidden = false; const w = tip.offsetWidth; tip.style.left = Math.min(ev.clientX + 14, innerWidth - w - 10) + "px"; tip.style.top = (ev.clientY + 14) + "px"; }
function hideTip() { tip.hidden = true; }
function table(id, head, rows) {
  document.getElementById(id).innerHTML = "<table><thead><tr>" + head.map(h => `<th scope="col">${h}</th>`).join("") + "</tr></thead><tbody>" +
    rows.map(r => "<tr>" + r.map(c => `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody></table>";
}
document.querySelectorAll(".tbtn").forEach(b => b.addEventListener("click", () => {
  const t = document.getElementById(b.dataset.table + "-table"); t.hidden = !t.hidden;
  b.textContent = t.hidden ? "Ver los datos en tabla" : "Ocultar la tabla"; b.setAttribute("aria-expanded", String(!t.hidden));
}));

Promise.all(["airports", "network_monthly", "airport_year", "airport_monthly", "calendar", "concentration", "congestion"].map(n => fetch(`data/${n}.json`).then(r => r.json()))
  .concat([fetch("data/europe.geojson").then(r => r.json())]))
  .then(([airports, net, ay, am, cal, conc, cong, geo]) => {
    const A = Object.fromEntries(airports.map(a => [a.icao, a]));
    const rows = (o) => o.rows.map(r => Object.fromEntries(o.cols.map((c, i) => [c, r[i]])));
    const NET = rows(net), AY = rows(ay);
    const ctx = { A, airports, NET, AY, am, cal, conc, cong, geo };
    kpis(ctx); o1(ctx); o2(ctx); o3(ctx); o4(ctx); o5(ctx); explorer(ctx);
  })
  .catch(e => { document.querySelector("main").insertAdjacentHTML("afterbegin", `<p class="chapter">No se han podido cargar los datos (${e}). Si abres el fichero en local, usa un servidor web: <code>python -m http.server</code>.</p>`); });

function yearly(NET) {
  const y = d3.rollup(NET, v => ({ arr: d3.sum(v, d => d.arr), dly: d3.sum(v, d => d.dly), ...Object.fromEntries(GROUPS.map(g => [g, d3.sum(v, d => d[g])])) }), d => d.year);
  return [...y].sort((a, b) => a[0] - b[0]).map(([year, v]) => ({ year, ...v, rate: v.dly / v.arr }));
}

function kpis({ NET }) {
  const Y = yearly(NET), y19 = Y.find(d => d.year === 2019), y25 = Y.find(d => d.year === 2025);
  document.getElementById("k1").textContent = fMill(y25.dly);
  document.getElementById("k2").textContent = f2(y25.rate);
  document.getElementById("k3").textContent = "+" + fInt(100 * (y25.rate / y19.rate - 1)) + " %";
}

/* ---------------- O1 ---------------- */
function o1({ NET, AY, A }) {
  const Y = yearly(NET), y19 = Y[0];
  const big = d3.groups(AY.filter(d => d.year === 2019 || d.year === 2025), d => d.icao)
    .map(([icao, v]) => ({ icao, a: v.find(d => d.year === 2019), b: v.find(d => d.year === 2025) }))
    .filter(d => d.a && d.b && d.a.arr >= 36500 && d.b.arr >= 36500)
    .map(d => ({ icao: d.icao, name: A[d.icao]?.name || d.icao, r19: d.a.dly / d.a.arr, r25: d.b.dly / d.b.arr, t19: d.a.arr, t25: d.b.arr }));
  big.forEach(d => d.flag = d.t25 < d.t19 && d.r25 > d.r19);
  document.getElementById("o1-n").textContent = big.length;
  document.getElementById("o1-less").textContent = big.filter(d => d.t25 < d.t19).length;
  document.getElementById("o1-lm").textContent = big.filter(d => d.flag).length;
  document.getElementById("o1-idx").textContent = fInt(100 * Y.at(-1).rate / y19.rate);

  const views = {
    line() {
      const x = NET.map(d => `${d.year}-${String(d.month).padStart(2, "0")}-01`), y = NET.map(d => d.dly / d.arr);
      const im = d3.maxIndex(y);
      return { t: "Minutos de retraso ATFM de llegada por vuelo, por mes", s: "Conjunto de aeropuertos de la red EUROCONTROL",
        n: "Fuente: EUROCONTROL, APT-DLY 2019–2025. Retraso por vuelo = minutos totales ÷ llegadas.",
        data: [{ type: "scatter", mode: "lines", x, y, line: { color: C.MET, width: 2.5 }, customdata: NET.map(d => [d.arr, d.dly]),
          hovertemplate: "%{x|%B %Y}<br>%{y:.2f} min por vuelo<br>%{customdata[0]:,} llegadas<extra></extra>" }],
        layout: LAY({ xaxis: AX({ type: "date", tickformat: "%Y" }), yaxis: AX({ title: { text: "min / vuelo" }, rangemode: "tozero" }),
          annotations: [{ x: x[im], y: y[im], text: "Mayo 2023: " + f2(y[im]), showarrow: true, arrowhead: 0, ax: 50, ay: -24, font: { size: 13 } },
            { x: "2020-06-01", y: 0.05, text: "COVID-19", showarrow: false, font: { size: 13, color: C.ink2 } }] }),
        table: [["Mes", "Llegadas", "Minutos", "Min/vuelo"], NET.map(d => [`${MES[d.month - 1]} ${d.year}`, fInt(d.arr), fInt(d.dly), f2(d.dly / d.arr)])] };
    },
    index() {
      const yrs = Y.map(d => d.year);
      return { t: "Llegadas y retraso por vuelo respecto a 2019 (índice 2019 = 100)", s: "Totales anuales de la red",
        n: "Los dos índices comparten eje porque ambos se expresan respecto a 2019.",
        data: [
          { type: "scatter", mode: "lines+markers+text", name: "Llegadas", x: yrs, y: Y.map(d => 100 * d.arr / y19.arr), line: { color: C.OTH, width: 2.5 }, marker: { size: 8 },
            text: Y.map((d, i) => i === Y.length - 1 ? "Llegadas " + f1(100 * d.arr / y19.arr) : ""), textposition: "bottom right", hovertemplate: "%{x}: %{y:.1f}<extra>Llegadas</extra>" },
          { type: "scatter", mode: "lines+markers+text", name: "Retraso por vuelo", x: yrs, y: Y.map(d => 100 * d.rate / y19.rate), line: { color: C.MET, width: 2.5 }, marker: { size: 8 },
            text: Y.map((d, i) => i === Y.length - 1 ? "Retraso por vuelo " + f1(100 * d.rate / y19.rate) : ""), textposition: "top right", hovertemplate: "%{x}: %{y:.1f}<extra>Retraso por vuelo</extra>" }],
        layout: LAY({ xaxis: AX({ tickvals: [2019, 2020, 2021, 2022, 2023, 2024, 2025], range: [2018.7, 2027.2] }), yaxis: AX({ title: { text: "índice (2019 = 100)" }, range: [0, 130] }),
          shapes: [{ type: "line", x0: 2019, x1: 2025, y0: 100, y1: 100, line: { color: "#bdbcb5", dash: "dot", width: 1 } }] }),
        table: [["Año", "Llegadas", "Min/vuelo", "Índice llegadas", "Índice retraso por vuelo"], Y.map(d => [d.year, fInt(d.arr), f2(d.rate), f1(100 * d.arr / y19.arr), f1(100 * d.rate / y19.rate)])] };
    },
    slope() {
      const data = big.sort((a, b) => a.flag - b.flag).map(d => ({ type: "scatter", mode: "lines+markers", x: ["2019", "2025"], y: [d.r19, d.r25],
        line: { color: d.flag ? C.APT : C.muted, width: d.flag ? 2.5 : 1.5 }, marker: { size: 7 }, opacity: d.flag ? 1 : .8,
        hovertemplate: `<b>${d.name}</b><br>%{x}: %{y:.2f} min por vuelo<br>Llegadas 2019: ${fInt(d.t19)} · 2025: ${fInt(d.t25)}<extra></extra>` }));
      return { t: "Retraso por vuelo en 2019 y 2025 en los aeropuertos con más de 100 llegadas diarias", s: "En naranja: menos tráfico que en 2019 y más retraso por vuelo",
        n: "Pasa el ratón por una línea para ver el aeropuerto. Eje en escala logarítmica para que se distingan los aeropuertos con poco retraso.",
        data, layout: LAY({ xaxis: AX({ type: "category" }), yaxis: AX({ type: "log", title: { text: "min / vuelo (escala log.)" }, tickvals: [0.01, 0.1, 0.5, 1, 2, 5], ticktext: ["0,01", "0,1", "0,5", "1", "2", "5"] }), margin: { l: 70, r: 20, t: 10, b: 40 } }),
        table: [["Aeropuerto", "Min/vuelo 2019", "Min/vuelo 2025", "Llegadas 2019", "Llegadas 2025"], [...big].sort((a, b) => b.r25 - a.r25).map(d => [d.name, f2(d.r19), f2(d.r25), fInt(d.t19), fInt(d.t25)])] };
    }
  };
  big.forEach(d => { d.r19 = Math.max(d.r19, 0.005); d.r25 = Math.max(d.r25, 0.005); });
  let cur = null;
  function show(v) {
    if (v === cur) return; cur = v; const f = views[v]();
    document.getElementById("o1-title").textContent = f.t; document.getElementById("o1-sub").textContent = f.s; document.getElementById("o1-desc").textContent = f.n;
    document.getElementById("o1-chart").setAttribute("aria-label", f.t);
    Plotly.react("o1-chart", f.data, f.layout, CFG); table("o1-table", f.table[0], f.table[1]);
  }
  show("line");
  const sc = scrollama();
  sc.setup({ step: "#o1 .step", offset: 0.55 }).onStepEnter(({ element }) => {
    document.querySelectorAll("#o1 .step").forEach(s => s.classList.remove("on")); element.classList.add("on"); show(element.dataset.view);
  });
  document.querySelector("#o1 .step").classList.add("on");
  addEventListener("resize", () => sc.resize());
}

/* ---------------- O2 ---------------- */
function recentByAirport(AY) {
  return d3.rollups(AY.filter(d => d.year >= 2023), v => ({ arr: d3.sum(v, d => d.arr), dly: d3.sum(v, d => d.dly), ...Object.fromEntries(GROUPS.map(g => [g, d3.sum(v, d => d[g])])) }), d => d.icao)
    .map(([icao, v]) => ({ icao, ...v }));
}
function o2({ AY, A, airports, geo }) {
  const R = recentByAirport(AY).filter(d => d.dly > 0);
  function draw() {
    const n = +document.getElementById("o2-n").value, key = document.getElementById("o2-sort").value;
    let sel = [...R].sort((a, b) => b.dly - a.dly).slice(0, n);
    if (key !== "dly") sel.sort((a, b) => b[key] / b.dly - a[key] / a.dly);
    sel = sel.reverse();
    const names = sel.map(d => `${A[d.icao]?.name || d.icao}${A[d.icao]?.spain ? " ●" : ""}`);
    const data = GROUPS.map(g => ({ type: "bar", orientation: "h", name: GL[g], y: names, x: sel.map(d => 100 * d[g] / d.dly), marker: { color: C[g], line: { color: "#fff", width: 1 } },
      customdata: sel.map(d => [d[g], d.dly]), text: sel.map(d => 100 * d[g] / d.dly >= 12 ? fInt(100 * d[g] / d.dly) + " %" : ""), textposition: "inside", insidetextanchor: "middle",
      textfont: { color: g === "MET" ? "#fff" : C.ink, size: 12 }, hovertemplate: "<b>%{y}</b><br>" + GL[g] + ": %{x:.1f} %<br>%{customdata[0]:,} de %{customdata[1]:,} min<extra></extra>" }));
    document.getElementById("o2-chart").style.height = (n === 15 ? 560 : 900) + "px";
    Plotly.react("o2-chart", data, LAY({ barmode: "stack", bargap: 0.25, showlegend: true, legend: { orientation: "h", y: 1.06, x: 0, traceorder: "normal" },
      xaxis: AX({ range: [0, 100], ticksuffix: " %", title: { text: "% de los minutos 2023–2025" } }), yaxis: AX({ automargin: true, tickfont: { size: 13, color: C.ink } }), margin: { l: 10, r: 10, t: 30, b: 50 } }), CFG);
    table("o2-table", ["Aeropuerto", "Minutos 2023–2025", ...GROUPS.map(g => "% " + GL[g])], [...sel].reverse().map(d => [A[d.icao]?.name || d.icao, fInt(d.dly), ...GROUPS.map(g => f1(100 * d[g] / d.dly))]));
  }
  ["o2-sort", "o2-n"].forEach(id => document.getElementById(id).addEventListener("change", draw)); draw();

  // tipologías
  const typed = R.filter(d => A[d.icao]?.typology);
  document.getElementById("o2-nt").textContent = typed.length;
  const T = d3.groups(typed, d => A[d.icao].typology).sort((a, b) => b[1].length - a[1].length);
  document.getElementById("o2-typos").innerHTML = T.map(([t, v]) => {
    const s = Object.fromEntries(GROUPS.map(g => [g, d3.sum(v, d => d[g]) / d3.sum(v, d => d.dly)]));
    const ex = [...v].sort((a, b) => b.dly - a.dly).slice(0, 3).map(d => A[d.icao].name).join(", ");
    return `<li><i class="sw" style="background:${C[typoKey(t)]}"></i><b>${t}</b> (${v.length} aeropuertos): ${GROUPS.filter(g => s[g] >= 0.15).map(g => `${fInt(100 * s[g])} % ${GL[g].toLowerCase()}`).join(", ")}. Ej.: ${ex}.</li>`;
  }).join("");
  smallMap("o2-map", geo, typed.map(d => ({ ...A[d.icao], v: d.dly, col: C[typoKey(A[d.icao].typology)],
    html: `<b>${A[d.icao].name}</b><br>${A[d.icao].typology}<br>${fInt(d.dly)} min (2023–2025)` })), 26);
}

function projection(geo, w, h) {
  return d3.geoConicConformal().parallels([35, 65]).rotate([-10, 0]).fitExtent([[6, 6], [w - 6, h - 6]],
    { type: "MultiPoint", coordinates: [[-17, 35], [38, 35], [-12, 63], [32, 69]] });
}
function smallMap(id, geo, pts, rmax) {
  const el = document.getElementById(id); el.innerHTML = "";
  const w = el.clientWidth || 500, h = el.clientHeight || 420;
  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%").attr("height", "100%");
  const p = projection(geo, w, h), path = d3.geoPath(p);
  svg.append("g").selectAll("path").data(geo.features).join("path").attr("class", "map-country").attr("d", path);
  const r = d3.scaleSqrt().domain([0, d3.max(pts, d => d.v)]).range([0, rmax]);
  svg.append("g").selectAll("circle").data(pts.filter(d => d.lat != null).sort((a, b) => b.v - a.v)).join("circle")
    .attr("class", "map-dot").attr("cx", d => p([d.lon, d.lat])[0]).attr("cy", d => p([d.lon, d.lat])[1]).attr("r", d => Math.max(2, r(d.v)))
    .attr("fill", d => d.col).attr("fill-opacity", .85).attr("tabindex", 0).attr("aria-label", d => d.html.replace(/<[^>]+>/g, " "))
    .on("mousemove focus", (ev, d) => showTip(ev.type === "focus" ? { clientX: ev.target.getBoundingClientRect().x, clientY: ev.target.getBoundingClientRect().y } : ev, d.html)).on("mouseleave blur", hideTip);
}

/* ---------------- O3 ---------------- */
function o3({ conc, cal, A }) {
  const st = conc.stats;
  document.getElementById("o3-pct").textContent = fPct(st.pct_days_with_delay);
  document.getElementById("o3-top").textContent = fInt(st.top1_share.dly) + " %";
  document.getElementById("o3-met").textContent = fInt(st.top1_share.MET) + " %";
  const ser = [["dly", "Todas las causas", C.ink], ["MET", GL.MET, C.MET], ["ATC", GL.ATC, C.ATC], ["APT", GL.APT, C.APT]];
  Plotly.react("o3-lorenz", ser.map(([k, n, col]) => ({ type: "scatter", mode: "lines", name: n, x: [0, ...conc.lorenz[k].map(p => 100 * p[0])], y: [0, ...conc.lorenz[k].map(p => 100 * p[1])],
    line: { color: col, width: k === "dly" ? 3 : 2 }, hovertemplate: "El %{x:.1f} % de días con más retraso<br>acumula el %{y:.0f} % de los minutos<extra>" + n + "</extra>" })),
    LAY({ showlegend: true, legend: { orientation: "h", y: 1.12, x: 0 }, xaxis: AX({ range: [0, 6], ticksuffix: " %", title: { text: "% de días-aeropuerto (de más a menos retraso)" } }),
      yaxis: AX({ range: [0, 101], ticksuffix: " %", title: { text: "% acumulado de minutos" } }),
      shapes: [{ type: "line", x0: 1, x1: 1, y0: 0, y1: 100, line: { color: "#bdbcb5", dash: "dot", width: 1 } }],
      annotations: [{ x: 1, y: 8, text: "1 %", showarrow: false, xanchor: "left", font: { size: 12, color: C.ink2 } }] }), CFG);

  const sel = document.getElementById("o3-apt");
  sel.innerHTML = cal.airports.map(i => `<option value="${i}"${i === "LEPA" ? " selected" : ""}>${A[i]?.name || i}</option>`).join("");
  const start = new Date(cal.start + "T00:00:00Z");
  function draw() {
    const icao = sel.value, mode = document.getElementById("o3-color").value, s = cal.series[icao];
    const el = document.getElementById("o3-cal"); el.innerHTML = "";
    const cell = Math.max(7, Math.floor(((el.clientWidth || 520) - 60) / 54)), w = 60 + cell * 54, hy = cell * 7 + 26;
    const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${hy * 3 + 30}`).attr("width", "100%");
    const max = d3.max(s.dly) || 1, col = d3.scaleSequentialSqrt([0, max], t => d3.interpolateBlues(0.15 + 0.85 * t));
    const days = s.dly.map((v, i) => { const d = new Date(start.getTime() + i * 864e5); const grp = { MET: s.MET[i], APT: s.APT[i], ATC: s.ATC[i] }; grp.OTH = Math.max(0, v - grp.MET - grp.APT - grp.ATC);
      return { d, v, arr: s.arr[i], main: v > 0 ? GROUPS.reduce((a, b) => grp[a] >= grp[b] ? a : b) : null }; });
    [2023, 2024, 2025].forEach((y, yi) => {
      const g = svg.append("g").attr("transform", `translate(40,${yi * hy + 18})`);
      g.append("text").attr("x", -36).attr("y", cell * 3.5).attr("font-size", 12).attr("fill", C.ink2).text(y);
      const jan1 = new Date(Date.UTC(y, 0, 1)), off = (jan1.getUTCDay() + 6) % 7;
      g.selectAll("rect").data(days.filter(d => d.d.getUTCFullYear() === y)).join("rect")
        .attr("x", d => Math.floor((Math.round((d.d - jan1) / 864e5) + off) / 7) * cell).attr("y", d => ((d.d.getUTCDay() + 6) % 7) * cell)
        .attr("width", cell - 1).attr("height", cell - 1).attr("rx", 1.5)
        .attr("fill", d => d.v === 0 ? "#efeee8" : mode === "dly" ? col(d.v) : C[d.main])
        .on("mousemove", (ev, d) => showTip(ev, `<b>${d.d.getUTCDate()} de ${MES[d.d.getUTCMonth()]} de ${y}</b><br>${fInt(d.v)} min de retraso · ${fInt(d.arr)} llegadas` + (d.main ? `<br>Causa principal: ${GL[d.main]}` : "")))
        .on("mouseleave", hideTip);
      if (yi === 0) MES.forEach((m, mi) => { const first = new Date(Date.UTC(y, mi, 1)); g.append("text").attr("x", Math.floor((Math.round((first - jan1) / 864e5) + off) / 7) * cell).attr("y", -4).attr("font-size", 11).attr("fill", C.ink2).text(m.slice(0, 3)); });
    });
    const tot = d3.sum(s.dly), sorted = [...s.dly].sort((a, b) => b - a), top10 = d3.sum(sorted.slice(0, 10));
    const legend = mode === "dly" ? "Más oscuro = más minutos (máximo del aeropuerto: " + fInt(max) + " min en un día)." : "Color = causa con más minutos ese día; gris claro = sin retraso.";
    const nd = s.dly.filter(v => v > 0).length;
    document.getElementById("o3-calnote").textContent = `${A[icao]?.name}: retraso en ${fInt(nd)} de ${fInt(s.dly.length)} días; sus 10 peores días suman el ${fInt(100 * top10 / tot)} % de los minutos de 2023–2025. ${legend}`;
    el.setAttribute("aria-label", `Calendario de retraso diario de ${A[icao]?.name}, 2023-2025. Los 10 peores días suman el ${fInt(100 * top10 / tot)} % de los minutos.`);
  }
  sel.addEventListener("change", draw); document.getElementById("o3-color").addEventListener("change", draw); draw();
  addEventListener("resize", debounce(draw, 200));
}
function debounce(f, t) { let h; return () => { clearTimeout(h); h = setTimeout(f, t); }; }

/* ---------------- O4 ---------------- */
function o4({ cong }) {
  const D = d3.range(1, 11).map(i => "D" + i);
  function draw() {
    const m = document.getElementById("o4-split").value; let data, head, rows, note;
    if (m === "all") {
      data = [{ type: "bar", x: D, y: cong.all, marker: { color: C.MET }, text: cong.all.map(f2), textposition: "outside", cliponaxis: false, hovertemplate: "%{x}: %{y:.2f} min por vuelo<extra></extra>" }];
      head = ["Decil", "Min/vuelo"]; rows = D.map((d, i) => [d, f2(cong.all[i])]);
      note = `${cong.n_airports} aeropuertos con más de 100 llegadas diarias, años sin COVID. El retraso por vuelo pasa de ${f2(cong.all[0])} min en los días más tranquilos a ${f2(cong.all[9])} en los más cargados. Los viernes son el día con más retraso por vuelo (${f2(cong.weekday[4])}) y los martes el que menos (${f2(cong.weekday[1])}).`;
    } else {
      const src = cong[m], keys = Object.keys(src), col = (k) => m === "season" ? (k.startsWith("Verano") ? C.APT : C.MET) : C[typoKey(k)];
      data = keys.map(k => ({ type: "scatter", mode: "lines+markers", name: k, x: D, y: src[k], line: { color: col(k), width: 2.5 }, marker: { size: 8 }, hovertemplate: k + "<br>%{x}: %{y:.2f} min por vuelo<extra></extra>" }));
      head = ["Decil", ...keys]; rows = D.map((d, i) => [d, ...keys.map(k => f2(src[k][i]))]);
      note = m === "season" ? "El efecto es más fuerte en verano, cuando coinciden más tráfico y tormentas: es una asociación, no una relación causal." : "En los aeropuertos limitados por el control aéreo o por su propia capacidad, el retraso se dispara en los días punta; en los meteorológicos, crece poco con el tráfico.";
    }
    Plotly.react("o4-chart", data, LAY({ showlegend: m !== "all", legend: { orientation: "h", y: 1.12, x: 0 }, xaxis: AX({ title: { text: "Decil de llegadas diarias de cada aeropuerto (D1 = días más tranquilos)" } }), yaxis: AX({ title: { text: "min / vuelo" }, rangemode: "tozero" }) }), CFG);
    document.getElementById("o4-chart").setAttribute("aria-label", "Retraso por vuelo según el decil de tráfico. " + note);
    document.getElementById("o4-note").textContent = note; table("o4-table", head, rows);
  }
  document.getElementById("o4-split").addEventListener("change", draw); draw();
}

/* ---------------- O5 ---------------- */
function o5({ am, A, AY, geo }) {
  const el = document.getElementById("o5-map"), w = el.clientWidth || 900, h = el.clientHeight || 620;
  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%").attr("height", "100%");
  const p = projection(geo, w, h);
  svg.append("g").selectAll("path").data(geo.features).join("path").attr("class", "map-country").attr("d", d3.geoPath(p));
  const pts = Object.keys(am.airports).filter(i => A[i]?.lat != null).map(i => ({ ...A[i], s: am.airports[i], xy: p([A[i].lon, A[i].lat]) }));
  const maxD = d3.max(pts, d => d3.max(d.s.dly)), rD = d3.scaleSqrt([0, maxD], [0, 34]), rR = d3.scaleSqrt([0, 12], [0, 22]).clamp(true);
  const gDots = svg.append("g");
  const leg = svg.append("g").attr("transform", `translate(16,${h - 110})`);
  GROUPS.forEach((g, i) => { leg.append("circle").attr("cx", 6).attr("cy", i * 20).attr("r", 6).attr("fill", C[g]); leg.append("text").attr("x", 18).attr("y", i * 20 + 4).attr("font-size", 13).text(GL[g]); });
  const slider = document.getElementById("o5-month"), label = document.getElementById("o5-label"), sizeSel = document.getElementById("o5-size"), spain = document.getElementById("o5-spain");
  function draw() {
    const m = +slider.value, ym = am.months[m], mode = sizeSel.value;
    label.textContent = `${MES[+ym.slice(5) - 1]} de ${ym.slice(0, 4)}`;
    const data = pts.map(d => { const dly = d.s.dly[m], arr = d.s.arr[m], g = { MET: d.s.MET[m], APT: d.s.APT[m], ATC: d.s.ATC[m] }; g.OTH = Math.max(0, dly - g.MET - g.APT - g.ATC);
      return { ...d, dly, arr, rate: arr ? dly / arr : 0, main: dly > 0 ? GROUPS.reduce((a, b) => g[a] >= g[b] ? a : b) : null }; })
      .filter(d => d.dly > 0 && (mode === "dly" || d.arr >= 300)).sort((a, b) => b.dly - a.dly);
    gDots.selectAll("circle").data(data, d => d.icao).join("circle").attr("class", d => "map-dot" + (spain.checked && d.spain ? " es" : ""))
      .attr("cx", d => d.xy[0]).attr("cy", d => d.xy[1]).attr("fill", d => C[d.main]).attr("fill-opacity", d => spain.checked && !d.spain ? .35 : .85)
      .attr("r", d => Math.max(2.5, mode === "dly" ? rD(d.dly) : rR(d.rate)))
      .on("mousemove", (ev, d) => showTip(ev, `<b>${d.name}</b> (${d.state})<br>${label.textContent}<br>${fInt(d.dly)} min · ${fInt(d.arr)} llegadas<br>${f2(d.rate)} min por vuelo<br>Causa principal: ${GL[d.main]}`)).on("mouseleave", hideTip);
    const tot = d3.sum(data, d => d.dly), top = data.slice(0, 3).map(d => d.name).join(", ");
    el.setAttribute("aria-label", `Mapa de ${label.textContent}: ${fInt(tot)} minutos de retraso; los aeropuertos con más retraso son ${top}.`);
  }
  [slider, sizeSel, spain].forEach(x => x.addEventListener("input", draw)); draw();
  let timer = null; const btn = document.getElementById("o5-play");
  btn.addEventListener("click", () => {
    if (timer) { clearInterval(timer); timer = null; btn.textContent = "▶"; btn.setAttribute("aria-label", "Reproducir la animación por meses"); return; }
    btn.textContent = "❚❚"; btn.setAttribute("aria-label", "Pausar la animación");
    timer = setInterval(() => { slider.value = (+slider.value + 1) % am.months.length; draw(); }, reduceMotion ? 1600 : 650);
  });

  // pasajeros-minuto estimados 2025
  const P = AY.filter(d => d.year === 2025 && d.pax_min_est).sort((a, b) => b.pax_min_est - a.pax_min_est).slice(0, 15).reverse();
  Plotly.react("o5-pax", [{ type: "bar", orientation: "h", y: P.map(d => A[d.icao]?.name || d.icao), x: P.map(d => d.pax_min_est / 1e6),
    marker: { color: P.map(d => A[d.icao]?.spain ? C.spain : C.MET) }, text: P.map(d => f1(d.pax_min_est / 1e6) + " M"), textposition: "outside", cliponaxis: false,
    customdata: P.map(d => [d.dly, d.pax / d.mov]), hovertemplate: "<b>%{y}</b><br>%{x:.1f} millones de pasajeros-minuto<br>%{customdata[0]:,} min de retraso × %{customdata[1]:.0f} pasajeros por movimiento<extra></extra>" }],
    LAY({ xaxis: AX({ title: { text: "millones de pasajeros-minuto (estimación, 2025)" } }), yaxis: AX({ automargin: true, tickfont: { size: 13, color: C.ink } }), margin: { l: 10, r: 60, t: 10, b: 50 } }), CFG);
  document.getElementById("o5-pax").setAttribute("aria-label", "Ranking de pasajeros-minuto estimados en 2025: " + [...P].reverse().slice(0, 5).map(d => A[d.icao]?.name).join(", "));
}

/* ---------------- Explorador ---------------- */
function explorer({ A, AY, NET, am }) {
  const list = Object.values(A).filter(a => AY.some(d => d.icao === a.icao && d.arr > 0)).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const label = (a) => `${a.name} (${a.icao}) · ${a.state}`;
  document.getElementById("ex-list").innerHTML = list.map(a => `<option value="${label(a)}"></option>`).join("");
  const inp = document.getElementById("ex-apt"), Y = yearly(NET);
  function draw(icao) {
    const a = A[icao], rows = AY.filter(d => d.icao === icao).sort((x, y) => x.year - y.year), r25 = rows.find(d => d.year === 2025);
    const rank25 = AY.filter(d => d.year === 2025 && d.arr >= 3650).sort((x, y) => y.dly / y.arr - x.dly / x.arr).findIndex(d => d.icao === icao) + 1;
    document.getElementById("ex-head").innerHTML = `<b class="big">${a.name}</b>${a.city ? a.city + " · " : ""}${a.state}${a.typology ? " · Tipología: " + a.typology : ""}<br>` +
      (r25 ? `2025: ${fInt(r25.arr)} llegadas, ${fInt(r25.dly)} min de retraso, <b>${f2(r25.dly / r25.arr)} min por vuelo</b>` + (rank25 ? ` (puesto ${rank25} de ${AY.filter(d => d.year === 2025 && d.arr >= 3650).length} aeropuertos con más de 10 llegadas diarias)` : "") : "Sin datos de 2025.");
    Plotly.react("ex-rate", [
      { type: "scatter", mode: "lines+markers", name: "Red", x: Y.map(d => d.year), y: Y.map(d => d.rate), line: { color: C.OTH, width: 2, dash: "dot" }, hovertemplate: "Red %{x}: %{y:.2f}<extra></extra>" },
      { type: "scatter", mode: "lines+markers", name: a.name, x: rows.map(d => d.year), y: rows.map(d => d.arr ? d.dly / d.arr : null), line: { color: C.MET, width: 2.5 }, hovertemplate: "%{x}: %{y:.2f} min por vuelo<extra></extra>" }],
      LAY({ showlegend: true, legend: { orientation: "h", y: 1.18, x: 0 }, margin: { l: 44, r: 10, t: 30, b: 30 }, xaxis: AX({ dtick: 1 }), yaxis: AX({ rangemode: "tozero", title: { text: "min / vuelo" } }) }), CFG);
    Plotly.react("ex-cause", GROUPS.map(g => ({ type: "bar", name: GL[g], x: rows.map(d => d.year), y: rows.map(d => d[g] / 1000), marker: { color: C[g] }, hovertemplate: GL[g] + " %{x}: %{y:,.0f} mil min<extra></extra>" })),
      LAY({ barmode: "stack", showlegend: true, legend: { orientation: "h", y: 1.25, x: 0, font: { size: 11 } }, margin: { l: 50, r: 10, t: 40, b: 30 }, xaxis: AX({ dtick: 1 }), yaxis: AX({ title: { text: "miles de minutos" } }) }), CFG);
    const s = am.airports[icao];
    if (s) {
      const avg = d3.range(12).map(mi => d3.mean([2023, 2024, 2025].map(y => s.dly[(y - 2019) * 12 + mi])));
      Plotly.react("ex-month", [{ type: "bar", x: MES.map(m => m.slice(0, 3)), y: avg, marker: { color: C.MET }, hovertemplate: "%{x}: %{y:,.0f} min de media<extra></extra>" }],
        LAY({ margin: { l: 50, r: 10, t: 30, b: 30 }, yaxis: AX({ title: { text: "min / mes (media 2023–25)" } }), xaxis: AX() }), CFG);
    } else document.getElementById("ex-month").innerHTML = '<p class="note">Perfil mensual solo para aeropuertos con al menos 10 llegadas diarias.</p>';
    ["ex-rate", "ex-cause", "ex-month"].forEach((id, i) => document.getElementById(id).setAttribute("aria-label", [`Retraso por vuelo de ${a.name} y de la red por año`, `Minutos de retraso de ${a.name} por causa y año`, `Retraso medio por mes de ${a.name}`][i]));
  }
  inp.addEventListener("change", () => { const m = inp.value.match(/\(([A-Z0-9]{4})\)/); if (m && A[m[1]]) draw(m[1]); });
  inp.value = label(A.LEPA); draw("LEPA");
}
