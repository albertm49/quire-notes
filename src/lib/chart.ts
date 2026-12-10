// Gràfics a partir de dades: barres, barres horitzontals, línies, sectors i anell. Al fitxer és un bloc de codi
// «chart» amb unes quantes opcions i una taula (separada per tabuladors, punts i comes o comes):
//   ```chart
//   type: bar
//   title: Hores per fase
//   y: Hores
//   Fase	2025	2026
//   Anàlisi	40	35
//   Desenvolupament	120	100
//   ```
// La primera columna són les categories; cada columna següent, una sèrie. L'SVG es fa aquí mateix (sense
// biblioteques ni DOM), sempre sobre blanc perquè és una figura del full (PDF i Word el reben igual).
import { t } from "../i18n";

export type ChartType = "bar" | "hbar" | "line" | "pie" | "donut";
export const CHART_TYPES: ChartType[] = ["bar", "hbar", "line", "pie", "donut"];
export type Series = { name: string; values: (number | null)[] };
export type ChartSpec = { type: ChartType; title: string; x: string; y: string; labels: string[]; series: Series[] };

export const isChartLang = (l: unknown) => typeof l === "string" && /^chart$/i.test(l.trim());

// Paleta categòrica validada (ordre fix, mai cíclic): segura per a daltonisme entre veïns.
export const CHART_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const INK = "#191919";
const INK2 = "#666666";
const GRID = "#e6e6e6";
const FONT = "'Inter Variable', Inter, system-ui, sans-serif";
export const MAX_SERIES = CHART_COLORS.length;

const TYPE_ALIASES: Record<string, ChartType> = {
  bar: "bar", bars: "bar", column: "bar", columns: "bar", barres: "bar", columnes: "bar",
  hbar: "hbar", horizontal: "hbar", "barres horitzontals": "hbar",
  line: "line", lines: "line", línies: "line", linies: "line", línia: "line",
  pie: "pie", sectors: "pie", formatge: "pie", pastís: "pie",
  donut: "donut", doughnut: "donut", anell: "donut",
};

/** Un número escrit a mà: «1.234,5», «1,234.5», «3,5», «40 %», «−2». Si no ho és, `null`. */
export function parseNum(raw: string): number | null {
  let s = raw.trim().replace(/[\s %€$£]/g, "").replace(/^−/, "-");
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function splitRow(line: string, sep: string): string[] {
  if (sep !== ",") return line.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1"));
  // CSV amb cometes: «"Barcelona, ciutat",12».
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') (cur += '"'), i++;
      else q = !q;
    } else if (c === "," && !q) out.push(cur.trim()), (cur = "");
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Llegeix el text del bloc. */
export function parseChart(src: string): ChartSpec | { error: string } {
  const spec: ChartSpec = { type: "bar", title: "", x: "", y: "", labels: [], series: [] };
  const rows: string[] = [];
  for (const line of src.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*(type|title|x|y|tipus|títol|titol)\s*:\s*(.*)$/i.exec(line);
    if (m && !rows.length) {
      const k = m[1].toLowerCase();
      const v = m[2].trim();
      if (k === "type" || k === "tipus") {
        const ty = TYPE_ALIASES[v.toLowerCase()];
        if (!ty) return { error: t("El tipus de gràfic «{t}» no existeix.", { t: v }) };
        spec.type = ty;
      } else if (k === "x") spec.x = v;
      else if (k === "y") spec.y = v;
      else spec.title = v;
    } else rows.push(line);
  }
  if (!rows.length) return { error: t("No hi ha dades.") };
  const sep = rows.some((r) => r.includes("\t")) ? "\t" : rows.some((r) => r.includes(";")) ? ";" : ",";
  const table = rows.map((r) => splitRow(r, sep));
  const cols = Math.max(...table.map((r) => r.length));
  if (cols < 2) return { error: t("Calen almenys dues columnes: el nom i el valor.") };
  // La primera fila és la capçalera si les cel·les de valors no són números.
  // També si són anys («Mes, 2025, 2026») i la resta de valors no ho són, o si la primera cel·la és buida (com a Excel).
  const yearish = (r: string[]) => r.slice(1).every((c) => /^(1[5-9]|2\d)\d\d$/.test(c.trim()));
  const head =
    table[0].slice(1).some((c) => c && parseNum(c) == null) ||
    (table.length > 1 && !table[0][0]?.trim()) ||
    (table.length > 1 && yearish(table[0]) && !table.slice(1).every(yearish));
  const names = head ? table[0].slice(1) : [];
  const body = head ? table.slice(1) : table;
  if (!body.length) return { error: t("No hi ha dades.") };
  spec.labels = body.map((r) => r[0] ?? "");
  for (let c = 1; c < cols; c++) {
    spec.series.push({ name: names[c - 1] || (cols > 2 ? t("Sèrie {n}", { n: c }) : ""), values: body.map((r) => parseNum(r[c] ?? "")) });
  }
  if (!spec.series.some((s) => s.values.some((v) => v != null))) return { error: t("Les dades no tenen cap número.") };
  return spec;
}

/** Torna el text del bloc a partir del gràfic (el que desa el diàleg). Separat per tabuladors. */
export function chartToText(s: ChartSpec): string {
  const cell = (v: string) => v.replace(/[\t\n]/g, " ");
  const lines = [`type: ${s.type}`];
  if (s.title.trim()) lines.push(`title: ${cell(s.title.trim())}`);
  if (s.x.trim()) lines.push(`x: ${cell(s.x.trim())}`);
  if (s.y.trim()) lines.push(`y: ${cell(s.y.trim())}`);
  lines.push([cell(s.x.trim() || t("Categoria")), ...s.series.map((x, i) => cell(x.name.trim() || t("Sèrie {n}", { n: i + 1 })))].join("\t"));
  s.labels.forEach((l, r) => lines.push([cell(l), ...s.series.map((x) => (x.values[r] == null ? "" : String(x.values[r])))].join("\t")));
  return lines.join("\n");
}

/* ---------- Dibuix ---------- */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Amplada aproximada d'un text (no hi ha DOM per mesurar-lo). */
const textW = (s: string, size: number) => [...s].reduce((w, c) => w + (/[ilj.,:;'|!]/.test(c) ? 0.3 : /[mwMW@]/.test(c) ? 0.85 : /[A-Z0-9]/.test(c) ? 0.64 : 0.54), 0) * size;
function fit(s: string, size: number, max: number): string {
  if (textW(s, size) <= max) return s;
  let out = s;
  while (out.length > 1 && textW(out + "…", size) > max) out = out.slice(0, -1);
  return out.trimEnd() + "…";
}

/** Escala amb números rodons (0, 20, 40…) que inclou el zero. */
export function niceScale(min: number, max: number, count = 5): { lo: number; hi: number; step: number } {
  min = Math.min(0, min);
  max = Math.max(0, max);
  if (min === max) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw)!;
  return { lo: Math.floor(min / step + 1e-9) * step, hi: Math.ceil(max / step - 1e-9) * step, step };
}

function fmt(n: number, step = 0): string {
  const abs = Math.abs(n);
  const loc = (() => {
    try {
      return document.documentElement.lang || "ca";
    } catch {
      return "ca";
    }
  })();
  if (abs >= 10000 && step >= 1000) {
    const [d, suf] = abs >= 1e9 ? [1e9, " G"] : abs >= 1e6 ? [1e6, " M"] : [1e3, " k"];
    return (n / d).toLocaleString(loc, { maximumFractionDigits: 2 }) + suf;
  }
  const dec = step && step < 1 ? Math.min(4, Math.ceil(-Math.log10(step))) : abs < 1 && abs > 0 ? 2 : abs < 10 && n % 1 ? 1 : 0;
  return n.toLocaleString(loc, { maximumFractionDigits: Math.max(dec, n % 1 ? 1 : 0) });
}

const txt = (x: number, y: number, s: string, o: { size?: number; fill?: string; anchor?: string; weight?: number; base?: string } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size ?? 12}" fill="${o.fill ?? INK2}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.weight ? ` font-weight="${o.weight}"` : ""}${o.base ? ` dominant-baseline="${o.base}"` : ""}>${esc(s)}</text>`;

/** Barra amb l'extrem de dades arrodonit (4 px) i quadrada a la base. Vertical o horitzontal. */
function barPath(x: number, y: number, w: number, h: number, end: "top" | "bottom" | "right" | "left"): string {
  const r = Math.min(4, (end === "top" || end === "bottom" ? w : h) / 2, end === "top" || end === "bottom" ? h : w);
  if (r <= 0.3) return `M${x},${y}h${w}v${h}h${-w}Z`;
  const f = (n: number) => n.toFixed(2);
  switch (end) {
    case "top":
      return `M${f(x)},${f(y + h)}V${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h)}Z`;
    case "bottom":
      return `M${f(x)},${f(y)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w - r)}Q${f(x + w)},${f(y + h)} ${f(x + w)},${f(y + h - r)}V${f(y)}Z`;
    case "right":
      return `M${f(x)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h - r)}Q${f(x + w)},${f(y + h)} ${f(x + w - r)},${f(y + h)}H${f(x)}Z`;
    default:
      return `M${f(x + w)},${f(y)}H${f(x + r)}Q${f(x)},${f(y)} ${f(x)},${f(y + r)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w)}Z`;
  }
}

/** Títol i llegenda (si hi ha més d'una sèrie): torna l'SVG i l'alçada que ocupen. */
function header(title: string, legend: { name: string; color: string }[], W: number, pad: number): { svg: string; h: number } {
  let svg = "";
  let y = pad;
  if (title) {
    svg += txt(pad, y + 14, fit(title, 15, W - 2 * pad), { size: 15, fill: INK, weight: 600 });
    y += 26;
  }
  if (legend.length > 1) {
    let x = pad;
    y += 2;
    for (const l of legend) {
      const name = fit(l.name, 12, 180);
      const w = 16 + textW(name, 12) + 16;
      if (x + w > W - pad && x > pad) (x = pad), (y += 18);
      svg += `<rect x="${x}" y="${y + 1}" width="10" height="10" rx="2" fill="${l.color}"/>` + txt(x + 15, y + 10, name);
      x += w;
    }
    y += 22;
  }
  return { svg, h: y - pad + (title || legend.length > 1 ? 6 : 0) };
}

const wrap = (W: number, H: number, title: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(H)}" width="${W}" height="${Math.round(H)}" role="img" aria-label="${esc(title || t("Gràfic"))}" font-family="${esc(FONT)}"><rect width="${W}" height="${Math.round(H)}" fill="#fff"/>${body}</svg>`;

function cartesian(s: ChartSpec, W: number): string {
  const pad = 16;
  const series = s.series.slice(0, MAX_SERIES);
  const head = header(s.title, series.map((x, i) => ({ name: x.name, color: CHART_COLORS[i] })), W, pad);
  const vals = series.flatMap((x) => x.values.filter((v): v is number => v != null));
  const sc = niceScale(Math.min(...vals), Math.max(...vals));
  const ticks: number[] = [];
  for (let v = sc.lo; v <= sc.hi + sc.step / 2; v += sc.step) ticks.push(+v.toPrecision(12));
  const n = s.labels.length;
  const k = series.length;
  const horiz = s.type === "hbar";
  const single = k === 1;
  let out = head.svg;
  const top = pad + head.h;

  if (horiz) {
    const thick = Math.min(24, Math.max(8, 40 / k));
    const band = k * thick + (k - 1) * 2 + 14;
    const labW = Math.min(W * 0.32, Math.max(...s.labels.map((l) => textW(l, 12))) + 8);
    const x0 = pad + labW + 6;
    const valRoom = single ? 44 : 12;
    const x1 = W - pad - valRoom;
    const plotH = n * band;
    const X = (v: number) => x0 + ((v - sc.lo) / (sc.hi - sc.lo)) * (x1 - x0);
    for (const v of ticks) {
      out += `<line x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${top}" y2="${top + plotH}" stroke="${v === 0 ? "#bdbdbd" : GRID}" stroke-width="1"/>`;
      out += txt(X(v), top + plotH + 16, fmt(v, sc.step), { size: 11, anchor: "middle" });
    }
    s.labels.forEach((l, i) => {
      const yb = top + i * band + 7;
      out += txt(x0 - 8, yb + (band - 14) / 2, fit(l, 12, labW), { anchor: "end", base: "central", fill: INK });
      series.forEach((se, j) => {
        const v = se.values[i];
        if (v == null) return;
        const a = X(Math.min(0, v)), b = X(Math.max(0, v));
        const y = yb + j * (thick + 2);
        out += `<path d="${barPath(a, y, Math.max(b - a, 0.5), thick, v < 0 ? "left" : "right")}" fill="${CHART_COLORS[j]}"><title>${esc(`${l}${se.name ? " · " + se.name : ""}: ${fmt(v)}`)}</title></path>`;
        if (single) out += txt(v < 0 ? a - 6 : b + 6, y + thick / 2, fmt(v), { anchor: v < 0 ? "end" : "start", base: "central", fill: INK });
      });
    });
    let H = top + plotH + 24;
    if (s.y) (out += txt((x0 + x1) / 2, H + 6, s.y, { anchor: "middle" })), (H += 14);
    return wrap(W, H + pad - 4, s.title, out);
  }

  // Vertical: columnes o línies.
  const plotH = 240;
  const tickLab = ticks.map((v) => fmt(v, sc.step));
  const yLabW = s.y ? 18 : 0;
  const x0 = pad + yLabW + Math.max(...tickLab.map((l) => textW(l, 11))) + 8;
  const x1 = W - pad;
  const Y = (v: number) => top + plotH - ((v - sc.lo) / (sc.hi - sc.lo)) * plotH;
  const band = (x1 - x0) / Math.max(n, 1);
  ticks.forEach((v, i) => {
    out += `<line x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 0 ? "#bdbdbd" : GRID}" stroke-width="1"/>`;
    out += txt(x0 - 6, Y(v), tickLab[i], { size: 11, anchor: "end", base: "central" });
  });
  if (s.y) out += `<text transform="translate(${pad + 9},${top + plotH / 2}) rotate(-90)" font-size="12" fill="${INK2}" text-anchor="middle">${esc(s.y)}</text>`;
  // Les etiquetes de l'eix X: si no hi caben de costat, es mostren una de cada tantes.
  const maxLab = Math.max(...s.labels.map((l) => textW(l, 11)));
  const every = Math.max(1, Math.ceil(Math.min(maxLab, 110) / Math.max(band - 6, 1)));
  s.labels.forEach((l, i) => {
    if (i % every) return;
    out += txt(x0 + band * (i + 0.5), top + plotH + 16, fit(l, 11, Math.max(band * every - 6, 24)), { size: 11, anchor: "middle", fill: INK });
  });
  if (s.type === "bar") {
    const thick = Math.max(2, Math.min(24, (band * 0.72 - (k - 1) * 2) / k));
    const group = k * thick + (k - 1) * 2;
    s.labels.forEach((l, i) => {
      const gx = x0 + band * i + (band - group) / 2;
      series.forEach((se, j) => {
        const v = se.values[i];
        if (v == null) return;
        const a = Y(Math.max(0, v)), b = Y(Math.min(0, v));
        const x = gx + j * (thick + 2);
        out += `<path d="${barPath(x, a, thick, Math.max(b - a, 0.5), v < 0 ? "bottom" : "top")}" fill="${CHART_COLORS[j]}"><title>${esc(`${l}${se.name ? " · " + se.name : ""}: ${fmt(v)}`)}</title></path>`;
        if (single && textW(fmt(v), 11) < band - 2) out += txt(x + thick / 2, v < 0 ? b + 13 : a - 5, fmt(v), { size: 11, anchor: "middle", fill: INK });
      });
    });
  } else {
    const X = (i: number) => x0 + band * (i + 0.5);
    series.forEach((se, j) => {
      const c = CHART_COLORS[j];
      let d = "";
      se.values.forEach((v, i) => {
        if (v == null) return;
        d += `${d && se.values[i - 1] != null ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
      });
      out += `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      se.values.forEach((v, i) => {
        if (v == null) return;
        const showDot = n <= 24;
        out += `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${showDot ? 4 : 6}" fill="${showDot ? c : "transparent"}" stroke="${showDot ? "#fff" : "none"}" stroke-width="2"><title>${esc(`${s.labels[i]}${se.name ? " · " + se.name : ""}: ${fmt(v)}`)}</title></circle>`;
      });
      // Una sola sèrie: el valor del darrer punt.
      const last = se.values.length - 1;
      if (single && se.values[last] != null) out += txt(X(last), Y(se.values[last]!) - 10, fmt(se.values[last]!), { size: 11, anchor: "middle", fill: INK });
    });
  }
  let H = top + plotH + 24;
  if (s.x) (out += txt((x0 + x1) / 2, H + 14, s.x, { anchor: "middle" })), (H += 22);
  return wrap(W, H + pad - 4, s.title, out);
}

function pie(s: ChartSpec, W: number): string {
  const pad = 16;
  const se = s.series[0];
  let items = s.labels.map((l, i) => ({ name: l, v: se.values[i] ?? 0 })).filter((x) => x.v > 0);
  // Més de 8 sectors: els petits van a «Altres» (cap color inventat).
  if (items.length > MAX_SERIES) {
    const sorted = [...items].sort((a, b) => b.v - a.v);
    const keep = new Set(sorted.slice(0, MAX_SERIES - 1));
    const rest = items.filter((x) => !keep.has(x));
    items = [...items.filter((x) => keep.has(x)), { name: t("Altres"), v: rest.reduce((a, b) => a + b.v, 0) }];
  }
  const head = header(s.title || se.name, [], W, pad);
  let out = head.svg;
  const top = pad + head.h;
  const total = items.reduce((a, b) => a + b.v, 0);
  const R = 110;
  const cx = pad + R + 4;
  const cy = top + R + 4;
  const inner = s.type === "donut" ? R * 0.58 : 0;
  let ang = -Math.PI / 2;
  const P = (a: number, r: number) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  items.forEach((it, i) => {
    const sweep = (it.v / total) * Math.PI * 2;
    const a1 = ang + sweep;
    const big = sweep > Math.PI ? 1 : 0;
    const tip = esc(`${it.name}: ${fmt(it.v)} (${fmt((it.v / total) * 100)} %)`);
    if (items.length === 1) {
      out += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${CHART_COLORS[0]}"><title>${tip}</title></circle>` + (inner ? `<circle cx="${cx}" cy="${cy}" r="${inner}" fill="#fff"/>` : "");
    } else {
      const d = inner
        ? `M${P(ang, R)}A${R},${R} 0 ${big} 1 ${P(a1, R)}L${P(a1, inner)}A${inner},${inner} 0 ${big} 0 ${P(ang, inner)}Z`
        : `M${cx},${cy}L${P(ang, R)}A${R},${R} 0 ${big} 1 ${P(a1, R)}Z`;
      // La vora blanca de 2 px separa els sectors.
      out += `<path d="${d}" fill="${CHART_COLORS[i]}" stroke="#fff" stroke-width="2" stroke-linejoin="round"><title>${tip}</title></path>`;
    }
    ang = a1;
  });
  if (inner) out += txt(cx, cy - 6, fmt(total), { size: 20, anchor: "middle", base: "central", fill: INK, weight: 600 }) + txt(cx, cy + 16, t("total"), { size: 11, anchor: "middle", base: "central" });
  // Llegenda a la dreta, amb el valor i el percentatge (així cap etiqueta no es trepitja).
  const lx = cx + R + 32;
  const rowH = 22;
  const ly = cy - (items.length * rowH) / 2 + rowH / 2;
  const pctW = 52;
  const valW = Math.max(...items.map((x) => textW(fmt(x.v), 12))) + 14;
  const nameW = Math.min(Math.max(...items.map((x) => textW(x.name, 12))) + 8, Math.max(40, W - pad - lx - 16 - valW - pctW));
  const right = lx + 16 + nameW + valW + pctW;
  items.forEach((it, i) => {
    const y = ly + i * rowH;
    out += `<rect x="${lx}" y="${(y - 5).toFixed(1)}" width="10" height="10" rx="2" fill="${CHART_COLORS[i]}"/>`;
    out += txt(lx + 16, y, fit(it.name, 12, nameW), { base: "central", fill: INK });
    out += txt(right - pctW, y, fmt(it.v), { base: "central", anchor: "end" });
    out += txt(right, y, `${fmt((it.v / total) * 100)} %`, { base: "central", anchor: "end", fill: INK, weight: 600 });
  });
  const H = Math.max(cy + R + 4, ly + items.length * rowH) + pad;
  // Sense espai buit a la dreta: així queda centrat al full.
  const W2 = Math.ceil(Math.min(W, Math.max(right + pad, pad + textW(s.title || se.name, 15) + pad)));
  return wrap(W2, H, s.title || se.name, out);
}

/** L'SVG del gràfic (o un error, si el text no es pot llegir). */
export function renderChart(src: string, W = 640): { svg: string } | { error: string } {
  const s = parseChart(src);
  if ("error" in s) return s;
  if ((s.type === "pie" || s.type === "donut") && !s.series[0].values.some((v) => v != null && v > 0)) return { error: t("Un gràfic de sectors necessita valors positius.") };
  return { svg: s.type === "pie" || s.type === "donut" ? pie(s, W) : cartesian(s, W) };
}

/** Gràfic d'exemple per començar. */
export const sampleChart = (): ChartSpec => ({
  type: "bar",
  title: t("Hores per fase"),
  x: t("Fase"),
  y: t("Hores"),
  labels: [t("Anàlisi"), t("Disseny"), t("Desenvolupament"), t("Memòria")],
  series: [{ name: t("Hores"), values: [40, 25, 120, 60] }],
});
