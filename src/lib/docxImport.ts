// Importar documents de Word (.docx). El .docx es converteix en un document de Quire Notes (Markdown):
// mammoth en treu l'HTML (títols, paràgrafs, negreta i cursiva, llistes, taules, enllaços, imatges i
// notes al peu) i turndown el passa a Markdown, amb unes regles pròpies per a les taules i les notes.
// L'original no es toca: el .md es crea al costat.
import JSZip from "jszip";
import mammoth from "mammoth";
import TurndownService from "turndown";

export type DocxImage = { name: string; data: string; mime: string };
/** Configuració de pàgina treta del Word (mateixes claus que `page:` del frontmatter). */
export type DocxPage = {
  size: "A4" | "Carta" | "A5";
  orient: "v" | "h";
  m: { t: number; b: number; l: number; r: number };
  font?: string;
  hfont?: string;
  pt?: number;
  lh?: number;
  header?: string;
  footer?: string;
  firstNoHeader?: boolean;
  /** Color dels títols (el de l'estil «Títol 1» de Word). */
  hcolor?: string;
  /** Color del títol del document, si al Word tot el títol en tenia un. */
  tcolor?: string;
  /** Fons de la fila de capçalera de les taules (el més habitual al document). */
  thbg?: string;
};

export type DocxImport = {
  /** Mida del full, marges, tipografia, capçalera i peu del Word. */
  page: DocxPage | null;
  /** Markdown del cos; les imatges hi surten com a `inkfold-img:N` fins que es desen. */
  markdown: string;
  /** Títol (de l'estil «Títol» de Word), si n'hi ha. */
  title: string | null;
  images: DocxImage[];
  warnings: string[];
};

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/bmp": "bmp", "image/tiff": "tif", "image/x-emf": "emf", "image/x-wmf": "wmf" };

const cellText = (s: string) => s.replace(/\n+/g, " ").replace(/\|/g, "\\|").trim();

/** El que mammoth no conserva i llegim directament del document.xml: alineació i salts de pàgina de cada paràgraf. */
export type ParaLayout = {
  text: string;
  align: "center" | "right" | "justify" | "left" | null;
  breakBefore: boolean;
  breakAfter: boolean;
  image: boolean;
  /** Mida de la lletra respecte del text normal del document (1 = igual). */
  size: number;
};

const norm = (t: string) => t.replace(/\s+/g, " ").trim();

/** Paràgrafs de primer nivell del cos del document (els de dins de les taules no), en ordre. */
export async function readLayout(buf: ArrayBuffer): Promise<ParaLayout[]> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return [];
    const d = new DOMParser().parseFromString(xml, "application/xml");
    const body = d.getElementsByTagName("w:body")[0];
    if (!body) return [];
    const out: ParaLayout[] = [];
    const kids = (el: Element) => [...el.children];
    const attr = (el: Element | undefined, n: string) => el?.getAttribute("w:" + n) ?? el?.getAttribute(n) ?? null;
    const child = (el: Element | undefined, tag: string) => (el ? kids(el).find((x) => x.tagName === tag) : undefined);
    const szOf = (rPr: Element | undefined) => {
      const v = parseInt(attr(child(rPr, "w:sz"), "val") ?? "", 10);
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    // Mides dels estils (en mitjos punts), seguint «basat en», i la del text normal.
    const styleSz = new Map<string, number | null>();
    const styleBase = new Map<string, string>();
    let defSz = 22;
    const stylesXml = await zip.file("word/styles.xml")?.async("string");
    if (stylesXml) {
      const sd = new DOMParser().parseFromString(stylesXml, "application/xml");
      const dd = sd.getElementsByTagName("w:rPrDefault")[0];
      defSz = szOf(child(dd, "w:rPr")) ?? defSz;
      for (const st of [...sd.getElementsByTagName("w:style")]) {
        if (attr(st, "type") !== "paragraph") continue;
        const id = attr(st, "styleId") ?? "";
        styleSz.set(id, szOf(child(st, "w:rPr")));
        const b = attr(child(st, "w:basedOn"), "val");
        if (b) styleBase.set(id, b);
      }
    }
    const sizeOfStyle = (id: string | null, depth = 0): number | null => {
      if (!id || depth > 10) return null;
      return styleSz.get(id) ?? sizeOfStyle(styleBase.get(id) ?? null, depth + 1);
    };
    const normal = sizeOfStyle("Normal") ?? defSz;
    const walk = (el: Element) => {
      for (const c of kids(el)) {
        if (c.tagName === "w:sdt") {
          const content = kids(c).find((x) => x.tagName === "w:sdtContent");
          if (content) walk(content);
        } else if (c.tagName === "w:p") {
          const pPr = kids(c).find((x) => x.tagName === "w:pPr");
          const jc = attr(pPr ? kids(pPr).find((x) => x.tagName === "w:jc") : undefined, "val");
          const ind = pPr ? kids(pPr).find((x) => x.tagName === "w:ind") : undefined;
          const indLeft = parseInt(attr(ind, "left") ?? attr(ind, "start") ?? "0", 10) || 0;
          let align: ParaLayout["align"] = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" || jc === "distribute" ? "justify" : jc === "left" || jc === "start" ? "left" : null;
          // Un bloc molt sagnat (com l'autor i el tutor d'una portada) es veu a la dreta del full.
          if (!align && indLeft >= 3500) align = "right";
          let text = "";
          let seenText = false;
          let breakBefore = !!(pPr && kids(pPr).some((x) => x.tagName === "w:pageBreakBefore" && attr(x, "val") !== "0" && attr(x, "val") !== "false"));
          let breakAfter = !!(pPr && kids(pPr).some((x) => x.tagName === "w:sectPr"));
          for (const n of c.getElementsByTagName("*")) {
            if (n.tagName === "w:t") {
              text += n.textContent ?? "";
              if ((n.textContent ?? "").trim()) seenText = true;
            } else if (n.tagName === "w:tab") text += " ";
            else if (n.tagName === "w:br" && attr(n, "type") === "page") {
              if (seenText) breakAfter = true;
              else breakBefore = true;
            }
          }
          // La mida més gran del text del paràgraf (format directe), o la del seu estil, o la normal.
          // El text sense mida pròpia té la del paràgraf (la seva marca o el seu estil).
          const paraSz = szOf(child(pPr, "w:rPr")) ?? sizeOfStyle(attr(child(pPr, "w:pStyle"), "val")) ?? normal;
          let sz: number | null = null;
          for (const r of kids(c).flatMap((x) => (x.tagName === "w:r" ? [x] : x.tagName === "w:hyperlink" ? kids(x).filter((y) => y.tagName === "w:r") : []))) {
            if (![...r.getElementsByTagName("w:t")].some((t) => (t.textContent ?? "").trim())) continue;
            const v = szOf(child(r, "w:rPr")) ?? paraSz;
            if (!sz || v > sz) sz = v;
          }
          sz ??= paraSz;
          out.push({ text: norm(text), align, breakBefore, breakAfter, image: c.getElementsByTagName("w:drawing").length > 0 || c.getElementsByTagName("w:pict").length > 0, size: sz / normal });
        }
      }
    };
    walk(body);
    return out;
  } catch {
    return [];
  }
}

export function htmlToMarkdown(html: string, layout: ParaLayout[] = []): { markdown: string; title: string | null; titleColor?: string } {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const body = doc.body;

  // Alineació, salts de pàgina i línies buides (com les que fan servir les portades per espaiar):
  // s'aparella cada paràgraf de l'HTML amb el seu del document.xml pel text, en ordre.
  if (layout.length) {
    let cur = 0;
    const blocks = [...body.children].filter((el) => /^(P|H[1-6])$/.test(el.tagName));
    for (const el of blocks) {
      const t = norm(plainOf(el.textContent ?? ""));
      const img = !!el.querySelector("img");
      let k = -1;
      for (let i = cur; i < Math.min(layout.length, cur + 60); i++) {
        const L = layout[i];
        if (L.text === t || (t.length > 12 && L.text.startsWith(t.slice(0, 40))) || (img && !t && L.image)) {
          k = i;
          break;
        }
      }
      if (k < 0) continue;
      cur = k + 1;
      const L = layout[k];
      if (L.align && L.align !== "left") el.setAttribute("data-align", L.align);
      // Text més gran o més petit que el normal (només paràgrafs: els títols ja tenen la seva mida).
      if (el.tagName === "P" && t && (L.size >= 1.15 || L.size <= 0.87)) {
        const span = doc.createElement("span");
        span.setAttribute("data-fs", String(Math.round(Math.min(4, Math.max(0.5, L.size)) * 20) / 20));
        span.append(...el.childNodes);
        el.append(span);
      }
      if (img && L.align) el.querySelectorAll("img").forEach((i) => i.setAttribute("data-align", L.align!));
      if (L.breakBefore) el.before(Object.assign(doc.createElement("p"), { textContent: "INKFOLDPAGEBREAK" }));
      if (L.breakAfter) el.after(Object.assign(doc.createElement("p"), { textContent: "INKFOLDPAGEBREAK" }));
    }
  }
  for (const el of [...body.querySelectorAll(":scope > p")]) if (!el.textContent?.trim() && !el.querySelector("img")) el.textContent = "INKFOLDEMPTY";

  // El títol del document (estil «Títol» de Word) va al títol de Quire Notes, no dins del text.
  let title: string | null = null;
  let titleColor: string | undefined;
  const t = body.querySelector("h1.doc-title");
  // Alguns documents (sobretot els de Google Docs) fan servir l'estil «Títol» per a «Índex»: això no és el títol,
  // es queda al text com un títol normal (i el document es diu com el fitxer).
  const tocWord = /^(índex|index|índice|sumari|sumario|contents|table of contents|taula de continguts|tabla de contenidos)$/i;
  if (t && tocWord.test(t.textContent?.trim() ?? "")) t.classList.remove("doc-title");
  else if (t) {
    // Un salt de línia dins del títol de Word («…con IA⏎De Almacén…») és un espai, no res.
    t.querySelectorAll("br").forEach((br) => br.replaceWith(" "));
    title = t.textContent?.replace(/\s+/g, " ").trim() || null;
    // Si tot el títol té un mateix color, es conserva com a color del títol.
    const cs = new Set([...t.querySelectorAll("span[class^='ink-c-']")].map((s) => s.className.split(" ")[0].slice(6)));
    const colored = [...t.querySelectorAll("span[class^='ink-c-']")].map((s) => s.textContent ?? "").join("").replace(/\s+/g, "");
    if (cs.size === 1 && colored === (title ?? "").replace(/\s+/g, "")) titleColor = "#" + [...cs][0];
    t.remove();
  }

  // Notes al peu i notes finals: mammoth les posa en una llista al final, amb un enllaç de tornada.
  const notes = new Map<string, string>();
  const td = makeTurndown();
  for (const li of [...body.querySelectorAll<HTMLElement>('li[id^="footnote-"], li[id^="endnote-"]')]) {
    li.querySelectorAll('a[href^="#footnote-ref-"], a[href^="#endnote-ref-"]').forEach((a) => a.remove());
    notes.set(li.id, td.turndown(li.innerHTML).replace(/\s*\n+\s*/g, " ").trim());
    const ol = li.parentElement;
    li.remove();
    if (ol && !ol.children.length) ol.remove();
  }
  const ids = [...notes.keys()];
  // Les crides: «[^1]», amb el número segons l'ordre de les notes.
  for (const a of [...body.querySelectorAll<HTMLAnchorElement>('a[href^="#footnote-"], a[href^="#endnote-"]')]) {
    const id = a.getAttribute("href")!.slice(1);
    const n = ids.indexOf(id) + 1;
    const ref = doc.createTextNode(n > 0 ? `INKFOLDFNREF${n}END` : "");
    const sup = a.closest("sup");
    (sup ?? a).replaceWith(ref);
  }

  // Índex de Word: paràgrafs seguits que només tenen un enllaç intern («Introducció 1»). Es canvia pel
  // bloc d'índex de Quire Notes, que es fa sol amb els títols (i el títol «Índex» de sobre ja no cal).
  const onlyAnchor = (el: Element | null) =>
    !!el && el.tagName === "P" && el.children.length === 1 && el.firstElementChild!.tagName === "A" && (el.firstElementChild!.getAttribute("href") || "").startsWith("#") && el.textContent!.trim() === el.firstElementChild!.textContent!.trim();
  for (const p of [...body.querySelectorAll("p")]) {
    if (!p.isConnected || !onlyAnchor(p) || !onlyAnchor(p.nextElementSibling)) continue;
    const run: Element[] = [p];
    while (onlyAnchor(run[run.length - 1].nextElementSibling)) run.push(run[run.length - 1].nextElementSibling!);
    const prev = p.previousElementSibling;
    if (prev && /^(índex|index|contents|table of contents|contenido|índice|sumari|sumario)$/i.test(prev.textContent?.trim() || "")) prev.remove();
    const marker = doc.createElement("p");
    marker.textContent = "INKFOLDTOCMARKER";
    p.before(marker);
    run.forEach((x) => x.remove());
  }
  // Els altres enllaços interns (a marcadors de Word) no porten enlloc fora de Word: es queda el text.
  for (const a of [...body.querySelectorAll('a[href^="#"]')]) if (!/^#(footnote|endnote)/.test(a.getAttribute("href")!)) a.replaceWith(...a.childNodes);
  // Els marcadors buits de Word (<a id="_Toc…"></a>) tampoc.
  for (const a of [...body.querySelectorAll("a[id]:not([href])")]) a.replaceWith(...a.childNodes);

  let md = td.turndown(body.innerHTML);
  // Salts de pàgina; les línies buides just abans d'un salt (que a Word omplien el full) fora, i mai més de 8 seguides.
  md = md.replace(/^INKFOLDPAGEBREAK$/gm, "---pagebreak---");
  md = md.replace(/(?:^INKFOLDEMPTY\n+)+(?=---pagebreak---)/gm, "");
  md = md.replace(/---pagebreak---\n+(?:INKFOLDEMPTY(?:\n+|$))+/g, "---pagebreak---\n\n");
  md = md.replace(/(?:^INKFOLDEMPTY\n+){9,}/gm, "INKFOLDEMPTY\n\n".repeat(8));
  md = md.replace(/^(?:INKFOLDEMPTY\n+)+/, "").replace(/(?:\n+INKFOLDEMPTY)+\s*$/, "");
  md = md.replace(/^INKFOLDEMPTY$/gm, "&nbsp;");
  md = md.replace(/(?:---pagebreak---\n+){2,}/g, "---pagebreak---\n\n").replace(/^---pagebreak---\n+/, "");
  md = md.replace(/^INKFOLDTOCMARKER$/m, "::: toc\n:::");
  md = md.replace(/INKFOLDFNREF(\d+)END/g, "[^$1]");
  // Massa línies buides seguides (paràgrafs buits de Word).
  md = md.replace(/\n{3,}/g, "\n\n").trim();
  if (ids.length) md += "\n\n" + ids.map((id, i) => `[^${i + 1}]: ${notes.get(id) || " "}`).join("\n");
  return { markdown: md + "\n", title, titleColor };
}

function makeTurndown() {
  const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*", strongDelimiter: "**", hr: "---" });
  // Taules: Markdown de GitHub, amb la primera fila com a capçalera (Word no sempre la marca).
  td.addRule("table", {
    filter: "table",
    replacement: (_c, node) => {
      const rows = [...(node as HTMLElement).querySelectorAll("tr")].filter((r) => r.closest("table") === node);
      if (!rows.length) return "";
      const cells = rows.map((r) => [...r.children].filter((c) => c.tagName === "TD" || c.tagName === "TH").map((c) => cellText(td.turndown((c as HTMLElement).innerHTML))));
      const n = Math.max(...cells.map((r) => r.length), 1);
      const line = (r: string[]) => `| ${Array.from({ length: n }, (_, i) => r[i] || " ").join(" | ")} |`;
      return `\n\n${line(cells[0])}\n| ${Array.from({ length: n }, () => "---").join(" | ")} |\n${cells.slice(1).map(line).join("\n")}\n\n`;
    },
  });
  // Paràgrafs i títols alineats (centrats a la portada, per exemple): bloc `::: align=…` de Quire Notes.
  td.addRule("aligned", {
    filter: (node) => /^(P|H[1-6])$/.test(node.nodeName) && !!(node as HTMLElement).getAttribute("data-align") && !(node as HTMLElement).querySelector("img"),
    replacement: (content, node) => {
      const el = node as HTMLElement;
      const c = content.trim();
      if (!c) return "";
      const md = /^H[1-6]$/.test(el.nodeName) ? `${"#".repeat(+el.nodeName[1])} ${c}` : c;
      return `\n\n::: align=${el.getAttribute("data-align")}\n${md}\n:::\n\n`;
    },
  });
  // Subratllat i ratllat: el subratllat no és Markdown; es deixa el text. El ratllat, amb ~~.
  // Llistes: un sol espai després del guió o del número.
  td.addRule("li", {
    filter: "li",
    replacement: (content, node, opts) => {
      const parent = node.parentNode as HTMLElement;
      let prefix = `${opts.bulletListMarker} `;
      if (parent.nodeName === "OL") {
        const start = parseInt(parent.getAttribute("start") || "1", 10);
        prefix = `${start + [...parent.children].indexOf(node as HTMLElement)}. `;
      }
      const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, `\n${" ".repeat(prefix.length)}`);
      return prefix + body + (node.nextSibling && !/\n$/.test(body) ? "\n" : "");
    },
  });
  td.addRule("fontsize", {
    filter: (node) => node.nodeName === "SPAN" && (node as HTMLElement).hasAttribute("data-fs"),
    replacement: (c, node) => (c.trim() ? `<span style="font-size:${(node as HTMLElement).getAttribute("data-fs")}em">${c}</span>` : c),
  });
  // Colors i ressaltats de Word (vegeu `markColors`): com els desa Quire Notes, HTML en línia.
  td.addRule("inkcolor", {
    filter: (node) => node.nodeName === "SPAN" && /\bink-c-[0-9a-f]{6}\b/i.test((node as HTMLElement).className),
    // Dins d'un enllaç, el color és el de l'enllaç: no es desa.
    replacement: (c, node) => (c.trim() && !(node as HTMLElement).closest?.("a") ? `<span style="color:#${/ink-c-([0-9a-f]{6})/i.exec((node as HTMLElement).className)![1].toLowerCase()}">${c}</span>` : c),
  });
  td.addRule("inkmark", {
    filter: (node) => node.nodeName === "MARK",
    replacement: (c, node) => (c.trim() ? `<mark style="background:${HIGHLIGHT[/ink-h-(\w+)/.exec((node as HTMLElement).className)?.[1] ?? ""] ?? "#f3de9c"}">${c}</mark>` : c),
  });
  td.addRule("strike", { filter: ["s", "del"], replacement: (c) => (c.trim() ? `~~${c}~~` : c) });
  // Imatges: la ruta definitiva es posa quan s'han desat.
  td.addRule("img", {
    filter: "img",
    replacement: (_c, node) => {
      const el = node as HTMLImageElement;
      const alt = (el.getAttribute("alt") || "").replace(/[[\]\\\n]/g, " ").trim();
      // Alineació del paràgraf de Word (a Quire Notes, una imatge va centrada si no es diu res).
      const al = el.getAttribute("data-align");
      const title = al === "right" ? ' "dreta"' : al === "left" ? ' "esquerra"' : "";
      return `\n\n![${alt}](${el.getAttribute("src") || ""}${title})\n\n`;
    },
  });
  return td;
}

/** Tipografies de Word → la més semblant de les de Quire Notes (amb serifa o sense). */
export function closestFont(name: string | null | undefined): string | null {
  const n = (name ?? "").toLowerCase();
  if (!n) return null;
  if (/literata/.test(n)) return "Literata";
  // Les de Word tenen un equivalent amb les mateixes mides: el document ocupa les mateixes pàgines.
  if (/times new roman|^times$|tinos|liberation serif/.test(n)) return "Times New Roman";
  if (/^arial|helvetica|arimo|liberation sans/.test(n)) return "Arial";
  if (/calibri|carlito/.test(n)) return "Calibri";
  if (/cambria|caladea/.test(n)) return "Cambria";
  if (/garamond/.test(n)) return "EB Garamond";
  if (/baskerville/.test(n)) return "Libre Baskerville";
  for (const f of ["Lora", "Merriweather", "Crimson Pro", "Playfair Display", "Montserrat", "Open Sans", "Roboto", "Poppins", "Nunito", "Work Sans", "DM Sans", "Fraunces"]) if (n.includes(f.toLowerCase())) return f;
  if (/source serif/.test(n)) return "Source Serif 4";
  if (/plex/.test(n)) return "IBM Plex Sans";
  if (/instrument/.test(n)) return "Instrument Sans";
  if (/times|cambria|georgia|garamond|book antiqua|palatino|constantia|baskerville|minion|charter|merriweather|serif|libre|bodoni|didot|century|caslon/.test(n) && !/sans/.test(n)) return "Source Serif 4";
  return "Inter";
}

const mmOf = (tw: string | null) => {
  const v = parseInt(tw ?? "", 10);
  return Number.isFinite(v) ? Math.round((v / 1440) * 25.4) : null;
};

/** Si un element és dins d'un altre amb aquesta etiqueta (`closest` no serveix: «w:…» no és un selector vàlid). */
function inside(el: Element, tag: string) {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === tag) return true;
  return false;
}

/** Text d'una capçalera o d'un peu de Word, amb el número de pàgina i el total com a codis de Quire Notes. */
function headerFooterText(xml: string): string {
  const d = new DOMParser().parseFromString(xml, "application/xml");
  const parts: string[] = [];
  for (const p of [...d.getElementsByTagName("w:p")]) {
    let t = "";
    let inField = 0;
    let skipping = false;
    for (const n of [...p.getElementsByTagName("*")]) {
      if (n.tagName === "w:fldSimple") {
        const ins = (n.getAttribute("w:instr") ?? "").trim().toUpperCase();
        t += /^NUMPAGES/.test(ins) ? "{total}" : /^PAGE/.test(ins) ? "{pàgina}" : "";
      } else if (n.tagName === "w:fldChar") {
        const k = n.getAttribute("w:fldCharType");
        if (k === "begin") inField++;
        else if (k === "separate") skipping = true;
        else if (k === "end") {
          inField = Math.max(0, inField - 1);
          skipping = false;
        }
      } else if (n.tagName === "w:instrText") {
        const ins = (n.textContent ?? "").trim().toUpperCase();
        t += /^NUMPAGES/.test(ins) ? "{total}" : /^PAGE/.test(ins) ? "{pàgina}" : "";
      } else if (n.tagName === "w:t" && !skipping && !inside(n, "w:fldSimple")) t += n.textContent ?? "";
      else if (n.tagName === "w:tab") t += "   ";
    }
    if (t.trim()) parts.push(norm(t));
  }
  return parts.join(" · ");
}

/** Mida del full, marges, tipografia, interlineat, capçalera i peu (de l'última secció del document). */
export async function readPageSetup(buf: ArrayBuffer): Promise<DocxPage | null> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return null;
    const d = new DOMParser().parseFromString(xml, "application/xml");
    const sects = d.getElementsByTagName("w:sectPr");
    const sect = sects[sects.length - 1];
    if (!sect) return null;
    const one = (el: Element | undefined, tag: string) => (el ? [...el.children].find((x) => x.tagName === tag) : undefined);
    const pgSz = one(sect, "w:pgSz");
    const pgMar = one(sect, "w:pgMar");
    let w = parseInt(pgSz?.getAttribute("w:w") ?? "11906", 10);
    let h = parseInt(pgSz?.getAttribute("w:h") ?? "16838", 10);
    const orient: "v" | "h" = pgSz?.getAttribute("w:orient") === "landscape" || w > h ? "h" : "v";
    if (w > h) [w, h] = [h, w];
    // La mida més propera de les que té Quire Notes.
    const sizes = { A4: [11906, 16838], Carta: [12240, 15840], A5: [8391, 11906] } as const;
    const size = (Object.keys(sizes) as (keyof typeof sizes)[]).sort((a, b) => Math.abs(sizes[a][0] - w) + Math.abs(sizes[a][1] - h) - (Math.abs(sizes[b][0] - w) + Math.abs(sizes[b][1] - h)))[0];
    const clampM = (v: number | null, dflt: number) => Math.min(60, Math.max(5, v ?? dflt));
    const page: DocxPage = {
      size,
      orient,
      m: { t: clampM(mmOf(pgMar?.getAttribute("w:top") ?? null), 25), b: clampM(mmOf(pgMar?.getAttribute("w:bottom") ?? null), 25), l: clampM(mmOf(pgMar?.getAttribute("w:left") ?? null), 25), r: clampM(mmOf(pgMar?.getAttribute("w:right") ?? null), 25) },
      firstNoHeader: !!one(sect, "w:titlePg"),
    };

    // Tipografia i mida del text normal (estil «Normal» o valors per defecte; els noms del tema, del theme1.xml).
    const stylesXml = await zip.file("word/styles.xml")?.async("string");
    const themeXml = await zip.file("word/theme/theme1.xml")?.async("string");
    const theme = themeXml ? new DOMParser().parseFromString(themeXml, "application/xml") : null;
    const themeFont = (which: "minor" | "major") => theme?.getElementsByTagName(`a:${which}Font`)[0]?.getElementsByTagName("a:latin")[0]?.getAttribute("typeface") ?? null;
    const fontOf = (rFonts: Element | undefined) => {
      if (!rFonts) return null;
      const direct = rFonts.getAttribute("w:ascii") ?? rFonts.getAttribute("w:hAnsi");
      if (direct) return direct;
      const t = rFonts.getAttribute("w:asciiTheme") ?? rFonts.getAttribute("w:hAnsiTheme") ?? "";
      return t ? themeFont(/major/i.test(t) ? "major" : "minor") : null;
    };
    if (stylesXml) {
      const sd = new DOMParser().parseFromString(stylesXml, "application/xml");
      const defR = one(sd.getElementsByTagName("w:rPrDefault")[0], "w:rPr");
      const defP = one(sd.getElementsByTagName("w:pPrDefault")[0], "w:pPr");
      const style = (id: string) => [...sd.getElementsByTagName("w:style")].find((x) => x.getAttribute("w:styleId") === id);
      const normal = style("Normal");
      const nR = one(normal, "w:rPr");
      const nP = one(normal, "w:pPr");
      const body = fontOf(one(nR, "w:rFonts")) ?? fontOf(one(defR, "w:rFonts")) ?? themeFont("minor");
      const h1 = style("Heading1") ?? style("Ttol1") ?? style("Títol1");
      // Color dels títols: el de «Títol 1» (o el del «Títol» del document), si no és l'automàtic.
      const colorOf = (st: Element | undefined) => {
        const v = one(one(st, "w:rPr"), "w:color")?.getAttribute("w:val");
        return v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : null;
      };
      const hc = colorOf(h1) ?? colorOf(style("Title"));
      if (hc) page.hcolor = hc;
      const head = fontOf(one(one(h1, "w:rPr"), "w:rFonts")) ?? themeFont("major") ?? body;
      page.font = closestFont(body) ?? undefined;
      page.hfont = closestFont(head) ?? page.font;
      const sz = parseInt(one(nR, "w:sz")?.getAttribute("w:val") ?? one(defR, "w:sz")?.getAttribute("w:val") ?? "", 10);
      if (Number.isFinite(sz)) page.pt = Math.min(16, Math.max(8, Math.round(sz / 2 * 2) / 2));
      const sp = one(nP, "w:spacing") ?? one(defP, "w:spacing");
      const line = parseInt(sp?.getAttribute("w:line") ?? "", 10);
      const rule = sp?.getAttribute("w:lineRule") ?? "auto";
      // «Interlineat senzill» de Word és una mica més ample que 1 (depèn de la tipografia): 1,15 aprox.
      if (Number.isFinite(line) && rule === "auto") page.lh = Math.min(3, Math.max(1, Math.round((line / 240) * 1.15 * 20) / 20));
    }

    // Fons de la capçalera de les taules: el color de fons més habitual a la primera fila de cada taula.
    const fills = new Map<string, number>();
    for (const tbl of [...d.getElementsByTagName("w:tbl")]) {
      const tr = [...tbl.children].find((x) => x.tagName === "w:tr");
      for (const shd of tr ? [...tr.getElementsByTagName("w:shd")] : []) {
        const f = shd.getAttribute("w:fill");
        if (f && /^[0-9a-f]{6}$/i.test(f) && !/^ffffff$/i.test(f)) fills.set(f.toLowerCase(), (fills.get(f.toLowerCase()) ?? 0) + 1);
      }
    }
    const top = [...fills].sort((a, b) => b[1] - a[1])[0];
    if (top) page.thbg = `#${top[0]}`;

    // Capçalera i peu (els de les pàgines normals).
    const relsXml = await zip.file("word/_rels/document.xml.rels")?.async("string");
    if (relsXml) {
      const rels = new DOMParser().parseFromString(relsXml, "application/xml");
      const target = (id: string | null) => [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Id") === id)?.getAttribute("Target") ?? null;
      const hf = async (tag: string) => {
        const ref = [...sect.children].find((x) => x.tagName === tag && (x.getAttribute("w:type") ?? "default") === "default");
        const t = target(ref?.getAttribute("r:id") ?? null);
        const f = t ? await zip.file("word/" + t.replace(/^\/?word\//, ""))?.async("string") : null;
        return f ? headerFooterText(f) : "";
      };
      page.header = await hf("w:headerReference");
      page.footer = await hf("w:footerReference");
    }
    return page;
  } catch {
    return null;
  }
}

/** Ressaltats de Word → colors de ressaltat de Quire Notes. */
const HIGHLIGHT: Record<string, string> = { yellow: "#f3de9c", green: "#dce7df", brightGreen: "#dce7df", cyan: "#dbe4ef", turquoise: "#dbe4ef", blue: "#dbe4ef", magenta: "#e9dff0", pink: "#f3d9d1", red: "#f3d9d1", darkYellow: "#f3de9c", lightGray: "#e9e4dc" };

/** mammoth no llegeix el color del text: abans de convertir, cada tros amb un color propi rep un estil
 *  inventat (`InkColorRRGGBB`), i el mapa d'estils el torna un <span class="ink-c-rrggbb">. */
export async function markColors(buf: ArrayBuffer): Promise<{ buf: ArrayBuffer; colors: string[] }> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const f = zip.file("word/document.xml");
    if (!f) return { buf, colors: [] };
    const xml = await f.async("string");
    const colors = new Set<string>();
    const out = xml.replace(/<w:rPr>((?:(?!<\/w:rPr>)[\s\S])*?)<\/w:rPr>/g, (m, inner: string) => {
      if (inner.includes("<w:rStyle")) return m;
      const c = /<w:color w:val="([0-9A-Fa-f]{6})"/.exec(inner)?.[1]?.toUpperCase();
      if (!c || c === "000000") return m;
      colors.add(c);
      return `<w:rPr><w:rStyle w:val="InkColor${c}"/>${inner}</w:rPr>`;
    });
    if (!colors.size) return { buf, colors: [] };
    zip.file("word/document.xml", out);
    return { buf: await zip.generateAsync({ type: "arraybuffer" }), colors: [...colors] };
  } catch {
    return { buf, colors: [] };
  }
}

/* ---------- Comentaris i control de canvis de Word ---------- */

// Marques de pas (caràcters d'ús privat): sobreviuen a mammoth i a turndown i després es tornen CriticMarkup.
const C_OPEN = "\uE010", C_MID = "\uE011", C_CLOSE = "\uE012", C_END = "\uE013";
const INS_A = "\uE020", INS_B = "\uE021", DEL_A = "\uE022", DEL_B = "\uE023";
const mark = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;

/** Abans de mammoth: els comentaris i els canvis de Word es marquen dins del text (mammoth no els llegeix). */
export async function markRevisions(buf: ArrayBuffer): Promise<{ buf: ArrayBuffer; comments: Map<string, string> }> {
  const comments = new Map<string, string>();
  try {
    const zip = await JSZip.loadAsync(buf);
    const f = zip.file("word/document.xml");
    if (!f) return { buf, comments };
    const cx = await zip.file("word/comments.xml")?.async("string");
    if (cx) {
      const d = new DOMParser().parseFromString(cx, "application/xml");
      for (const c of [...d.getElementsByTagName("w:comment")]) {
        const id = c.getAttribute("w:id") ?? "";
        const author = c.getAttribute("w:author") ?? "";
        const text = [...c.getElementsByTagName("w:p")].map((p) => [...p.getElementsByTagName("w:t")].map((x) => x.textContent).join("")).join(" ").trim();
        if (id && text) comments.set(id, author && author !== "Quire Notes" ? `${author}: ${text}` : text);
      }
    }
    let xml = await f.async("string");
    const before = xml;
    xml = xml
      .replace(/<w:commentRangeStart w:id="(\d+)"\/>/g, (_m, id) => (comments.has(id) ? mark(`${C_OPEN}${id}${C_MID}`) : ""))
      .replace(/<w:commentRangeEnd w:id="(\d+)"\/>/g, (_m, id) => (comments.has(id) ? mark(`${C_CLOSE}${id}${C_END}`) : ""))
      // Text esborrat: mammoth se'l salta; es converteix en text normal entre marques.
      .replace(/<w:del\b[^>]*[^/]>([\s\S]*?)<\/w:del>/g, (_m, inner: string) => `${mark(DEL_A)}${inner.replace(/<w:delText\b/g, "<w:t").replace(/<\/w:delText>/g, "</w:t>")}${mark(DEL_B)}`)
      .replace(/<w:ins\b[^>]*[^/]>([\s\S]*?)<\/w:ins>/g, (_m, inner: string) => `${mark(INS_A)}${inner}${mark(INS_B)}`);
    if (xml === before) return { buf, comments };
    zip.file("word/document.xml", xml);
    return { buf: await zip.generateAsync({ type: "arraybuffer" }), comments };
  } catch {
    return { buf, comments };
  }
}

const escCm = (t: string) => t.replace(/\s*\n\s*/g, " ").replace(/<<\}/g, "<< }").trim();

/** Després de turndown: les marques passen a CriticMarkup (comentaris, afegits i esborrats). */
export function revisionsToMarkdown(md: string, comments: Map<string, string>): string {
  const re = (a: string, b: string) => new RegExp(`${a}([\\s\\S]*?)${b}`, "g");
  // Afegits i esborrats dins d'un mateix paràgraf; si n'ocupen més d'un, es queda el text final (acceptat).
  md = md.replace(re(INS_A, INS_B), (_m, x: string) => (!x.trim() ? x : x.includes("\n\n") ? x : `{++${x}++}`));
  md = md.replace(re(DEL_A, DEL_B), (_m, x: string) => (!x.trim() || x.includes("\n\n") ? "" : `{--${x}--}`));
  // Comentaris: el tros comentat entre les dues marques. Si en un sol paràgraf no hi cap, només el primer tros.
  md = md.replace(new RegExp(`${C_OPEN}(\\d+)${C_MID}([\\s\\S]*?)${C_CLOSE}\\1${C_END}`, "g"), (_m, id: string, x: string) => {
    const text = escCm(comments.get(id) ?? "");
    if (!text) return x;
    const cut = x.indexOf("\n\n");
    const head = cut >= 0 ? x.slice(0, cut) : x;
    const rest = cut >= 0 ? x.slice(cut) : "";
    if (!head.trim()) return `${x}`;
    // Els espais de les vores queden fora del comentari (com fa l'editor).
    const lead = /^\s*/.exec(head)![0];
    const trail = /\s*$/.exec(head)![0];
    return `${lead}{==${head.trim()}==}{>>${text}<<}${trail}${rest}`;
  });
  // Comentaris sobre un punt (sense text) o marques que han quedat soles: fora.
  return md.replace(new RegExp(`[${C_OPEN}${C_CLOSE}]\\d+[${C_MID}${C_END}]|[${INS_A}${INS_B}${DEL_A}${DEL_B}]`, "g"), "");
}

/** Text d'un paràgraf sense les marques de pas ni el text esborrat (per aparellar-lo amb el document.xml). */
const plainOf = (t: string) => t.replace(new RegExp(`${DEL_A}[^${DEL_B}]*${DEL_B}`, "g"), "").replace(new RegExp(`[${C_OPEN}${C_CLOSE}]\\d+[${C_MID}${C_END}]|[${INS_A}${INS_B}]`, "g"), "");

/** Converteix un .docx (bytes) en Markdown, amb les imatges a part. */
export async function docxToMarkdown(buf: ArrayBuffer): Promise<DocxImport> {
  const images: DocxImage[] = [];
  const revs = await markRevisions(buf);
  const marked = await markColors(revs.buf);
  const result = await mammoth.convertToHtml(
    // Al navegador (l'app) mammoth llegeix `arrayBuffer`; a Node (les proves), `buffer`.
    { arrayBuffer: marked.buf, buffer: marked.buf } as unknown as { arrayBuffer: ArrayBuffer },
    {
      ignoreEmptyParagraphs: false,
      styleMap: [
        ...marked.colors.map((c) => `r.InkColor${c} => span.ink-c-${c.toLowerCase()}`),
        ...Object.keys(HIGHLIGHT).map((h) => `highlight[color='${h}'] => mark.ink-h-${h}`),"p[style-name='Title'] => h1.doc-title:fresh", "p[style-name='Títol'] => h1.doc-title:fresh", "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh", "r[style-name='Strong'] => strong"],
      convertImage: mammoth.images.imgElement(async (img) => {
        const data = await img.read("base64");
        const mime = img.contentType || "image/png";
        const n = images.length + 1;
        images.push({ name: `imatge-${n}.${EXT[mime] ?? "png"}`, data, mime });
        return { src: `inkfold-img:${n}` };
      }),
    },
  );
  const conv = htmlToMarkdown(result.value, await readLayout(buf));
  const markdown = revisionsToMarkdown(conv.markdown, revs.comments);
  const title = conv.title ? revisionsToMarkdown(conv.title, new Map()) : conv.title;
  const warnings = result.messages.filter((m) => m.type === "warning").map((m) => m.message);
  const page = await readPageSetup(buf);
  if (page && conv.titleColor) page.tcolor = conv.titleColor;
  return { markdown, title, images, warnings, page };
}

/** Posa les rutes reals de les imatges desades (`paths[i]` per a la imatge i+1). */
export function placeImages(md: string, paths: string[]) {
  return md.replace(/inkfold-img:(\d+)/g, (m, n) => {
    const p = paths[+n - 1];
    return p ? p.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29") : m;
  });
}
