// Construeix els fulls reals (per imprimir a PDF o exportar a HTML) a partir del mateix
// repartiment en pàgines que es veu a la vista de pàgina.
import type { FreeBoxAttrs } from "../editor/freebox";
import { isShape, SHAPE_SIZE, shapeInk, shapeSvg, textAlignOf, isTextBox } from "./shapes";
import { locale, t } from "../i18n";
import { fontStack } from "./fonts";
import { FONTS, MM, footerText, headerText, inkOn, pageBox, type Layout, type PageCfg } from "./page";

export type PageSource = {
  cfg: PageCfg;
  title: string;
  /** Blocs de primer nivell renderitzats per l'editor, en ordre; null per als salts manuals. */
  blocks: (HTMLElement | null)[];
  layout: Layout;
  draft: boolean;
  showHeaders: boolean;
  /** Notes lliures, ancorades a un full. */
  boxes?: (FreeBoxAttrs & { data?: string })[];
  /** Paràgrafs i llistes partits: punt del DOM on comença el tros que continua al full `page`. */
  cuts?: { index: number; page: number; at: { node: Node; offset: number } }[];
  /** Notes al peu: a quin full va cada una, amb el seu número i el seu text. */
  notes?: { page: number; n: number; text: string }[];
  /** Alçada del títol del document (amb columnes, totes les del primer full comencen a sota). */
  titleH?: number;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function pageVars(cfg: PageCfg): Record<string, string> {
  return {
    "--pfont": fontStack(cfg.font),
    "--phfont": fontStack(cfg.hfont),
    "--psize": `${(cfg.pt * 96) / 72}px`,
    "--plh": String(cfg.lh),
    "--pcolor": cfg.color,
    "--phcolor": cfg.hcolor,
    "--ptcolor": cfg.tcolor || cfg.hcolor,
    "--pthbg": cfg.thbg,
    "--pthfg": inkOn(cfg.thbg),
    // Una imatge mai pot ser més alta que l'espai útil del full (si no, no hi cabria enlloc).
    "--pcontenth": `${Math.floor(pageBox(cfg).contentH)}px`,
  };
}

function cleanClone(el: HTMLElement) {
  const c = el.cloneNode(true) as HTMLElement;
  for (const n of [c, ...c.querySelectorAll<HTMLElement>("*")]) {
    n.removeAttribute("contenteditable");
    n.removeAttribute("draggable");
    n.classList.remove("editing", "ProseMirror-selectednode", "is-empty", "is-editor-empty", "flash", "pg-rowcut", "selectedCell", "sp-err", "sp-gram");
    n.removeAttribute("data-sp");
    n.style?.removeProperty("--cut");
    if (n.classList.contains("pg-off")) {
      // Desplaçament de les columnes de diari: a l'exportació cada tros ja va a la seva columna.
      n.classList.remove("pg-off");
      for (const k of ["position", "left", "top"]) n.style.removeProperty(k);
    }
    if (n.getAttribute("style") === "") n.removeAttribute("style");
    if (n.getAttribute("class") === "") n.removeAttribute("class");
  }
  c.querySelectorAll(".ProseMirror-trailingBreak, .ProseMirror-separator, .pg-split, .pg-spacer, .qimg-handle, .qimg-badge, .qtoc-ctl").forEach((b) => b.remove());
  return c;
}

/** Troba, dins d'una còpia, el punt equivalent a un punt de l'original (mateix camí de fills). */
function mapPoint(orig: Node, copy: Node, p: { node: Node; offset: number }): { node: Node; offset: number } | null {
  const path: number[] = [];
  for (let n: Node | null = p.node; n && n !== orig; n = n.parentNode) {
    const parent: Node | null = n.parentNode;
    if (!parent) return null;
    path.unshift([...parent.childNodes].indexOf(n as ChildNode));
  }
  if (p.node !== orig && !orig.contains(p.node)) return null;
  let c: Node = copy;
  for (const i of path) {
    const next = c.childNodes[i];
    if (!next) return null;
    c = next;
  }
  return { node: c, offset: p.offset };
}

/** Torna un element `.print-root` amb un `.pg` per full. */
export function buildPages(src: PageSource): HTMLElement {
  const { cfg, layout } = src;
  const box = pageBox(cfg);
  const root = document.createElement("div");
  root.className = `print-root pflow-root${cfg.hnum ? " hnum" : ""}${src.draft ? " draft" : ""}`;
  for (const [k, v] of Object.entries(pageVars(cfg))) root.style.setProperty(k, v);

  // Amb columnes de diari, `layout` compta franges: `cols` per full. Cada franja és una columna.
  const cols = box.cols;
  const sheets = Math.ceil(layout.pages / cols);
  const titleH = cols > 1 ? (src.titleH ?? 0) : 0;
  const bodies: HTMLElement[] = [];
  for (let i = 0; i < sheets; i++) {
    const pg = document.createElement("section");
    pg.className = "pg";
    pg.style.width = `${box.W}px`;
    pg.style.height = `${box.H}px`;
    if (src.showHeaders) {
      const h = headerText(cfg, i, sheets, src.title);
      const f = footerText(cfg, i, sheets, src.title);
      if (h) pg.insertAdjacentHTML("beforeend", `<div class="pg-head" style="top:${box.m.t * 0.42}px;left:${box.m.l}px;right:${box.m.r}px"><span>${esc(h)}</span></div>`);
      if (f) pg.insertAdjacentHTML("beforeend", `<div class="pg-foot" style="bottom:${box.m.b * 0.38}px;left:${box.m.l}px;right:${box.m.r}px"><span>${esc(f)}</span></div>`);
    }
    for (let c = 0; c < cols; c++) {
      const body = document.createElement("div");
      body.className = "pg-body pflow";
      const top = box.m.t + (i === 0 ? titleH : 0);
      body.style.cssText = `top:${top}px;left:${box.m.l + c * (box.colW + box.cgap)}px;width:${box.colW}px;bottom:${box.m.b}px`;
      const pm = document.createElement("div");
      pm.className = "pm";
      body.appendChild(pm);
      pg.appendChild(body);
      bodies.push(pm);
    }
    root.appendChild(pg);
  }

  // Per ordre de capa (`z`): els de més amunt, després. Els de darrere del text, per sota del cos.
  for (const b of [...(src.boxes ?? [])].sort((p, q) => (p.z ?? 0) - (q.z ?? 0))) {
    const pg = root.children[b.page - 1] as HTMLElement | undefined;
    if (!pg || (!b.text.trim() && !b.src && !isShape(b.shape))) continue;
    const d = document.createElement("div");
    d.className = `free-print pflow${b.back ? " back" : ""}`;
    d.style.cssText = `left:${b.x * MM}px;top:${b.y * MM}px;width:${b.w * MM}px${b.rot ? `;transform:rotate(${b.rot}deg)` : ""}${b.op != null && b.op < 1 ? `;opacity:${b.op}` : ""}`;
    if (isShape(b.shape)) {
      // Forma: el dibuix en SVG i, a sobre, el text centrat.
      const h = b.h || SHAPE_SIZE[b.shape].h;
      d.style.height = `${h * MM}px`;
      d.classList.add("shape");
      d.innerHTML = shapeSvg({ shape: b.shape, w: b.w, h, fill: b.fill, stroke: b.stroke, sw: b.sw });
      if (b.text.trim() && b.shape !== "line") {
        const tx = document.createElement("div");
        tx.className = "free-shape-text";
        const al = textAlignOf(b.ta);
        tx.style.cssText = `color:${shapeInk(b)};font-size:${((b.fs || 18) * 25.4 * MM) / 72}px${b.bold ? ";font-weight:700" : ""};text-align:${al};justify-content:${al === "left" ? "flex-start" : al === "right" ? "flex-end" : "center"}${isTextBox(b) ? ";align-items:flex-start;padding:0.1em 0" : ""}`;
        tx.textContent = b.text;
        d.appendChild(tx);
      }
    } else if (b.src) {
      // Imatge lliure: amb les dades ja llegides (l'HTML exportat la porta a dins).
      const img = document.createElement("img");
      img.src = b.data || b.src;
      img.alt = b.alt || "";
      d.appendChild(img);
    } else d.textContent = b.text;
    pg.appendChild(d);
  }

  // Notes al peu, a baix de l'espai útil de cada full (el mateix lloc que a la vista Pàgina).
  for (let i = 0; i < layout.pages; i++) {
    const mine = (src.notes ?? []).filter((n) => n.page === i);
    if (!mine.length) continue;
    const d = document.createElement("div");
    d.className = "pg-notes";
    d.style.cssText = `left:${box.m.l + (i % cols) * (box.colW + box.cgap)}px;width:${box.colW}px;bottom:${box.m.b}px`;
    d.innerHTML = mine.map((n) => `<div class="pg-note"><b>${n.n}</b><span>${esc(n.text) || "&nbsp;"}</span></div>`).join("");
    (root.children[Math.floor(i / cols)] as HTMLElement).appendChild(d);
  }

  const tbox = document.createElement("div");
  tbox.className = "ptitle-box";
  tbox.innerHTML = `<h1 class="ptitle">${esc(src.title || t("Sense títol"))}</h1>`;
  if (!src.cfg.showTitle) {
    // Sense títol a la primera pàgina (una portada dissenyada): no s'hi posa.
  } else if (cols > 1) {
    // El títol ocupa l'amplada de totes les columnes, a dalt del primer full.
    const tb = document.createElement("div");
    tb.className = "pg-body pflow";
    tb.style.cssText = `top:${box.m.t}px;left:${box.m.l}px;width:${box.contentW}px`;
    tb.appendChild(tbox);
    root.children[0]?.appendChild(tb);
  } else bodies[0].appendChild(tbox);

  src.blocks.forEach((el, i) => {
    if (!el) return;
    const cuts = (src.cuts ?? []).filter((c) => c.index === i);
    if (!cuts.length) {
      const c = cleanClone(el);
      // Els títols porten un ancoratge perquè l'índex hi pugui enllaçar (HTML i PDF).
      if (/^H[1-3]$/.test(c.tagName)) c.id = `sec-${i}`;
      bodies[layout.pageOf[i] ?? 0].appendChild(c);
      return;
    }
    // Bloc partit: cada tros va al seu full, amb el mateix element de base (p, ul, ol).
    const points = [{ node: el as Node, offset: 0 }, ...cuts.map((c) => c.at), { node: el as Node, offset: el.childNodes.length }];
    const pagesFor = [layout.pageOf[i] ?? 0, ...cuts.map((c) => c.page)];
    let before = 0;
    for (let k = 0; k < pagesFor.length; k++) {
      // Es copia el bloc sencer i se n'esborra el que queda fora del tros: així el tros
      // conserva sempre els seus contenidors (taula, cos, llista), encara que els talls siguin a dins.
      const shell = el.cloneNode(true) as HTMLElement;
      const end = mapPoint(el, shell, points[k + 1]);
      const start = mapPoint(el, shell, points[k]);
      if (end && k < pagesFor.length - 1) {
        const tail = document.createRange();
        tail.setStart(end.node, end.offset);
        tail.setEnd(shell, shell.childNodes.length);
        tail.deleteContents();
      }
      if (start && k > 0) {
        const head = document.createRange();
        head.setStart(shell, 0);
        head.setEnd(start.node, start.offset);
        head.deleteContents();
      }
      const part = cleanClone(shell);
      if (part.tagName === "OL") {
        // La numeració continua al full següent.
        const start = parseInt(el.getAttribute("start") || "1", 10);
        if (before) part.setAttribute("start", String(start + before));
      }
      before += part.querySelectorAll(":scope > li").length;
      if (k > 0) {
        part.classList.add("cont");
        // Taula: la capçalera es repeteix a dalt de cada full.
        const head = el.querySelector("tr");
        const tb = part.querySelector("tbody");
        if (head?.querySelector("th") && tb) tb.insertBefore(cleanClone(head as HTMLElement), tb.firstChild);
      }
      if (k < pagesFor.length - 1) part.classList.add("cut");
      bodies[pagesFor[k]].appendChild(part);
    }
  });
  return root;
}

/* ---------- Imprimir (PDF) ---------- */

let printStyle: HTMLStyleElement | null = null;

/** Deixa els fulls preparats al document perquè el diàleg d'impressió els trobi. */
export function mountForPrint(src: PageSource, prebuilt?: HTMLElement) {
  document.querySelectorAll("body > .print-root").forEach((n) => n.remove());
  // La mida de full d'una presentació impresa abans no ha de manar.
  document.querySelectorAll("style[data-slide-page]").forEach((n) => n.remove());
  const root = prebuilt ?? buildPages(src);
  document.body.appendChild(root);
  const box = pageBox(src.cfg);
  if (!printStyle) {
    printStyle = document.createElement("style");
    document.head.appendChild(printStyle);
  }
  const mmW = (box.W * 25.4) / 96;
  const mmH = (box.H * 25.4) / 96;
  printStyle.textContent = `@page { size: ${mmW.toFixed(2)}mm ${mmH.toFixed(2)}mm; margin: 0; }`;
  return root;
}

/* ---------- HTML autònom ---------- */

/** Recull les tipografies que fa servir el document i les incrusta perquè l'HTML es vegi igual a tot arreu. */
async function embeddedFonts(families: string[], raw: string[] = []): Promise<string> {
  const want = new Set([...raw, ...families.flatMap((f) => fontStack(f).split(",").map((x) => x.trim().replace(/['"]/g, "")))]);
  const rules: string[] = [];
  for (const sheet of [...document.styleSheets]) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of [...list]) {
      if (!(r instanceof CSSFontFaceRule)) continue;
      const fam = r.style.getPropertyValue("font-family").replace(/['"]/g, "").trim();
      const range = r.style.getPropertyValue("unicode-range");
      if (!want.has(fam)) continue;
      // Llatí bàsic i ampliat (cal per a la ŀ de la ela geminada); la resta d'alfabets no.
      if (range && !raw.includes(fam) && !/U\+0+(-|,|$)|U\+0?100/i.test(range)) continue;
      const m = /url\(["']?([^"')]+)["']?\)/.exec(r.style.getPropertyValue("src"));
      if (!m) continue;
      try {
        const url = new URL(m[1], sheet.href || location.href).href;
        const buf = await (await fetch(url)).arrayBuffer();
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const fmt = /\.woff2(\?|$)/.test(url) ? "woff2" : "woff";
        rules.push(r.cssText.replace(/src:[^;]+;/, `src: url(data:font/${fmt};base64,${btoa(bin)}) format("${fmt}");`));
      } catch {
        /* sense aquesta tipografia: farà servir la de reserva */
      }
    }
  }
  return rules.join("\n");
}

export async function exportHtml(src: PageSource, pageCss: string, prebuilt?: HTMLElement): Promise<string> {
  const root = prebuilt ?? buildPages(src);
  // Amb equacions, també les lletres i l'estil de KaTeX.
  const hasMath = !!root.querySelector(".katex");
  const katexFamilies = hasMath ? ["KaTeX_Main", "KaTeX_Math", "KaTeX_AMS", "KaTeX_Size1", "KaTeX_Size2", "KaTeX_Size3", "KaTeX_Size4", "KaTeX_Caligraphic", "KaTeX_Fraktur", "KaTeX_SansSerif", "KaTeX_Script", "KaTeX_Typewriter"] : [];
  const fonts = await embeddedFonts([src.cfg.font, src.cfg.hfont, "Instrument Sans"], katexFamilies);
  const katexCss = hasMath ? ((await import("katex/dist/katex.min.css?inline")) as { default: string }).default.replace(/@font-face\{[^}]*\}/g, "") : "";
  return `<!doctype html>
<html lang="${locale()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(src.title || t("Sense títol"))}</title>
<style>
${fonts}
${katexCss}
:root { --f-ui: ${FONTS["Instrument Sans"]}; --f-mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
html { background: #EDE6DA; }
body { margin: 0; }
.print-root { display: flex; flex-direction: column; align-items: center; gap: 28px; padding: 32px 16px; }
.print-root .pg { box-shadow: 0 1px 3px rgba(60,40,20,.16), 0 12px 30px rgba(60,40,20,.10); }
@page { size: ${((pageBox(src.cfg).W * 25.4) / 96).toFixed(2)}mm ${((pageBox(src.cfg).H * 25.4) / 96).toFixed(2)}mm; margin: 0; }
@media print { html { background: none; } .print-root { padding: 0; gap: 0; } .print-root .pg { box-shadow: none; } }
${pageCss}
</style>
</head>
<body>
${root.outerHTML}
</body>
</html>
`;
}
