// Diagrames escrits amb text (Mermaid): diagrames de flux, UML, entitat-relació, Gantt…
// Es dibuixen sense etiquetes HTML (només SVG) perquè també es puguin passar a imatge per a Word.
import { t } from "../i18n";

type M = typeof import("mermaid").default;
let mm: Promise<M> | null = null;
let n = 0;

function lib(): Promise<M> {
  mm ??= import("mermaid").then((m) => {
    m.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "neutral",
      htmlLabels: false,
      flowchart: { htmlLabels: false, useMaxWidth: true },
      fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
    });
    return m.default;
  });
  return mm;
}

const cache = new Map<string, Promise<{ svg: string } | { error: string }>>();

/** L'SVG d'un diagrama (o el missatge d'error, si el text no és vàlid). */
export function renderDiagram(code: string): Promise<{ svg: string } | { error: string }> {
  const key = code.trim();
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      if (!key) return { error: t("El diagrama és buit.") };
      const m = await lib();
      try {
        await m.parse(key);
        const { svg } = await m.render(`qn-diagram-${++n}`, key);
        return { svg };
      } catch (e) {
        document.getElementById(`dqn-diagram-${n}`)?.remove();
        const msg = e instanceof Error ? e.message : String(e);
        return { error: msg.split("\n").slice(0, 3).join(" ") };
      }
    })();
    cache.set(key, p);
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
  }
  return p;
}

/** El diagrama com a PNG (per a Word), amb l'amplada en px donada. */
export async function diagramPng(code: string, maxW: number): Promise<{ data: Uint8Array; type: "png"; w: number; h: number } | null> {
  const r = await renderDiagram(code);
  return "svg" in r ? svgPng(r.svg, maxW) : null;
}

/** Un SVG com a PNG sobre blanc (per a Word), amb l'amplada en px donada com a màxim. */
export async function svgPng(svgText: string, maxW: number): Promise<{ data: Uint8Array; type: "png"; w: number; h: number } | null> {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
  const w0 = vb.length === 4 && vb[2] > 0 ? vb[2] : parseFloat(svg.getAttribute("width") || "600");
  const h0 = vb.length === 4 && vb[3] > 0 ? vb[3] : parseFloat(svg.getAttribute("height") || "400");
  const w = Math.min(maxW, w0);
  const h = (w * h0) / w0;
  svg.setAttribute("width", String(w0));
  svg.setAttribute("height", String(h0));
  svg.style.removeProperty("max-width");
  const scale = 2.5;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  try {
    await img.decode();
  } catch {
    return null;
  }
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * scale);
  c.height = Math.round(h0 * scale);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const bin = atob(c.toDataURL("image/png").split(",")[1]);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  return { data, type: "png", w, h };
}

/** Exemples per començar cada tipus de diagrama. */
export const DIAGRAM_SAMPLES = (): { id: string; label: string; code: string }[] => [
  { id: "flow", label: t("Diagrama de flux"), code: `flowchart TD\n  A[${t("Inici")}] --> B{${t("Funciona?")}}\n  B -- ${t("Sí")} --> C[${t("Publica")}]\n  B -- ${t("No")} --> D[${t("Arregla")}]\n  D --> B` },
  { id: "seq", label: t("Diagrama de seqüència"), code: `sequenceDiagram\n  actor U as ${t("Usuari")}\n  participant A as App\n  participant S as ${t("Servidor")}\n  U->>A: ${t("Inicia sessió")}\n  A->>S: POST /login\n  S-->>A: token\n  A-->>U: ${t("Benvinguda")}` },
  { id: "class", label: t("Diagrama de classes (UML)"), code: `classDiagram\n  class Usuari {\n    +String nom\n    +String correu\n    +iniciaSessio()\n  }\n  class Reserva {\n    +Date data\n    +confirma()\n  }\n  Usuari "1" --> "*" Reserva` },
  { id: "er", label: t("Diagrama entitat-relació"), code: `erDiagram\n  USUARI ||--o{ RESERVA : fa\n  RESERVA }o--|| HOTEL : "és a"\n  USUARI {\n    int id\n    string nom\n  }` },
  { id: "gantt", label: t("Diagrama de Gantt (planificació)"), code: `gantt\n  title ${t("Planificació del TFG")}\n  dateFormat YYYY-MM-DD\n  section ${t("Anàlisi")}\n    ${t("Requeriments")} :a1, 2026-02-01, 14d\n    ${t("Disseny")} :a2, after a1, 10d\n  section ${t("Desenvolupament")}\n    ${t("Implementació")} :b1, after a2, 30d\n    ${t("Proves")} :b2, after b1, 10d\n  section ${t("Memòria")}\n    ${t("Redacció")} :c1, 2026-03-15, 60d` },
  { id: "state", label: t("Diagrama d'estats"), code: `stateDiagram-v2\n  [*] --> ${t("Esborrany")}\n  ${t("Esborrany")} --> ${t("Revisió")}\n  ${t("Revisió")} --> ${t("Esborrany")}: ${t("canvis")}\n  ${t("Revisió")} --> ${t("Publicat")}\n  ${t("Publicat")} --> [*]` },
  { id: "pie", label: t("Gràfic de sectors"), code: `pie title ${t("Hores per fase")}\n  "${t("Anàlisi")}" : 40\n  "${t("Desenvolupament")}" : 120\n  "${t("Memòria")}" : 60` },
];
