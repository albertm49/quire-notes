// Lector i editor de PDF: llegeix un PDF de la biblioteca i hi deixa treballar com un editor de PDF: subratllar,
// marcar amb una línia a sota o ratllar el text seleccionat, escriure-hi text, dibuixar a mà i firmar.
// Tot es desa al document de notes del costat («Notes de X.md»): al frontmatter, la posició de cada anotació (per
// tornar-les a pintar) i, al cos, cada cita amb la pàgina, que pots editar com vulguis. «Desa una còpia» escriu les
// anotacions dins d'un PDF nou (l'original no es toca) i «Converteix en document» en fa un .md editable.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import "pdfjs-dist/web/pdf_viewer.css";
import { api, errMsg } from "../lib/api";
import { folderOf, newDocContent, parseDoc, serializeDoc } from "../lib/doc";
import { HL_COLORS, INK_COLORS, LINE_H, TEXT_SIZES, buildAnnotatedPdf, newId, readMarks, simplify, type HlStyle, type Highlight, type Mark, type Rect, type SignMark, type TextMark } from "../lib/pdfMarks";
import { linesToMarkdown, pdfLines } from "../lib/pdfToMd";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { SignatureDialog, type SigResult } from "./SignatureDialog";
import { t } from "../i18n";

export { HL_COLORS };
export type { Highlight };
type Tool = "select" | "text" | "draw";

const b64ToBytes = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const bytesToB64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

export const notesPathFor = (pdf: string) => {
  const dir = folderOf(pdf);
  const name = (pdf.split("/").pop() || "PDF").replace(/\.pdf$/i, "");
  return (dir ? dir + "/" : "") + t("Notes de {name}", { name }) + ".md";
};

/** Llegeix els subratllats del frontmatter, tolerant valors escrits a mà. */
export function readHighlights(raw: unknown): Highlight[] {
  if (!Array.isArray(raw)) return [];
  const out: Highlight[] = [];
  for (const h of raw) {
    if (!h || typeof h !== "object") continue;
    const o = h as Record<string, unknown>;
    const rects = Array.isArray(o.rects) ? o.rects.filter((r): r is Rect => Array.isArray(r) && r.length === 4 && r.every((n) => typeof n === "number" && Number.isFinite(n))) : [];
    const page = Number(o.page);
    if (!rects.length || !Number.isInteger(page) || page < 1) continue;
    const style = o.style === "under" || o.style === "strike" ? (o.style as HlStyle) : undefined;
    const okColor = style ? INK_COLORS.includes(String(o.color)) : HL_COLORS.includes(String(o.color));
    out.push({ id: String(o.id ?? newId()), page, rects, text: String(o.text ?? ""), color: okColor ? String(o.color) : style ? INK_COLORS[1] : HL_COLORS[0], ...(style ? { style } : {}) });
  }
  return out;
}

/** Ajunta els rectangles de la selecció que són a la mateixa línia (el navegador en dona un per tros de text). */
export function mergeRects(rs: Rect[]): Rect[] {
  const sorted = [...rs].filter((r) => r[2] > 0.001 && r[3] > 0.001).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - r[1]) < r[3] * 0.5 && r[0] <= last[0] + last[2] + 0.01) {
      const x2 = Math.max(last[0] + last[2], r[0] + r[2]);
      const y1 = Math.min(last[1], r[1]);
      const y2 = Math.max(last[1] + last[3], r[1] + r[3]);
      out[out.length - 1] = [last[0], y1, x2 - last[0], y2 - y1];
    } else out.push([...r] as Rect);
  }
  return out.map((r) => r.map((n) => Math.round(n * 10000) / 10000) as Rect);
}

type PageSize = { w: number; h: number };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

type PageProps = {
  doc: PDFDocumentProxy;
  n: number;
  size: PageSize;
  width: number;
  highlights: Highlight[];
  marks: Mark[];
  tool: Tool;
  ink: string;
  inkWidth: number;
  images: Map<string, string>;
  selected: string | null;
  editing: string | null;
  onRemoveHl: (id: string) => void;
  onSelect: (id: string | null) => void;
  onEdit: (id: string | null) => void;
  onPlaceText: (page: number, x: number, y: number) => void;
  onInk: (page: number, pts: [number, number][]) => void;
  onChange: (m: Mark, persist: boolean) => void;
};

function PdfPage(p: PageProps) {
  const { doc, n, size, width } = p;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const height = (width * size.h) / size.w;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    let layer: { cancel: () => void } | null = null;
    void (async () => {
      const { TextLayer } = await import("pdfjs-dist");
      const page = await doc.getPage(n);
      if (cancelled) return;
      const scale = width / page.getViewport({ scale: 1 }).width;
      const vp = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = canvas.current!;
      c.width = Math.floor(vp.width * dpr);
      c.height = Math.floor(vp.height * dpr);
      c.style.width = `${vp.width}px`;
      c.style.height = `${vp.height}px`;
      task = page.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await task.promise.catch(() => undefined);
      if (cancelled || !text.current) return;
      text.current.replaceChildren();
      text.current.style.setProperty("--scale-factor", String(scale));
      const tl = new TextLayer({ textContentSource: page.streamTextContent(), container: text.current, viewport: vp });
      layer = tl;
      await tl.render().catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      layer?.cancel();
    };
  }, [visible, doc, n, width]);

  /** Un punt del ratolí en fracció de la pàgina. */
  const rel = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  };

  // Eines que fan servir tot el full: escriure text i dibuixar.
  const onLayerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    if (p.tool === "text") {
      e.preventDefault();
      const [x, y] = rel(e);
      p.onPlaceText(n, x, y);
    } else if (p.tool === "draw") {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setStroke([rel(e)]);
    } else p.onSelect(null);
  };
  const onLayerMove = (e: React.PointerEvent) => {
    if (!stroke) return;
    const pts = (e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]).map((ev) => rel(ev));
    setStroke((s) => (s ? [...s, ...pts] : s));
  };
  const onLayerUp = () => {
    if (stroke && stroke.length > 1) p.onInk(n, stroke);
    setStroke(null);
  };

  // Moure i canviar la mida d'un text o d'una firma.
  const drag = (e: React.PointerEvent, m: TextMark | SignMark, mode: "move" | "size") => {
    if (e.button !== 0 || p.editing === m.id) return;
    e.preventDefault();
    e.stopPropagation();
    p.onSelect(m.id);
    const r = box.current!.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    const start = { ...m };
    let moved = false;
    let last: Mark = m;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 2) moved = true;
      if (mode === "move") last = { ...start, x: clamp(start.x + dx, -0.05, 0.98), y: clamp(start.y + dy, -0.02, 0.98) } as Mark;
      else if (start.kind === "sign") {
        // La firma manté la proporció.
        const w = clamp(start.w + dx, 0.04, 1);
        last = { ...start, w, h: (start.h * w) / start.w };
      } else last = { ...start, w: clamp(start.w + dx, 0.05, 1) };
      p.onChange(last, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) p.onChange(last, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const drawing = p.tool === "draw" || p.tool === "text";
  const path = (pts: [number, number][]) => pts.map((q, i) => `${i ? "L" : "M"}${(q[0] * width).toFixed(1)},${(q[1] * height).toFixed(1)}`).join("");

  return (
    <div className={`pdf-page tool-${p.tool}`} ref={box} data-page={n} style={{ width, height }}>
      <canvas ref={canvas} />
      <div className="pdf-hls" aria-hidden="true">
        {p.highlights.map((h) =>
          h.rects.map((r, i) => (
            <span
              key={h.id + i}
              className={`pdf-hl ${h.style ?? "hl"}`}
              title={t("Clic per treure-ho")}
              style={{ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%`, ...(h.style ? { color: h.color } : { background: h.color }) }}
              onClick={() => p.onRemoveHl(h.id)}
            />
          )),
        )}
      </div>
      <div className="textLayer" ref={text} />
      <div className={`pdf-marks ${drawing ? "active" : ""}`} onPointerDown={onLayerDown} onPointerMove={onLayerMove} onPointerUp={onLayerUp} onPointerCancel={onLayerUp}>
        <svg className="pdf-ink" width={width} height={height} aria-hidden="true">
          {p.marks.map((m) =>
            m.kind === "ink" ? (
              <path
                key={m.id}
                d={path(m.points)}
                className={p.selected === m.id ? "sel" : ""}
                stroke={m.color}
                strokeWidth={Math.max(1, m.width * width)}
                onPointerDown={(e) => {
                  if (p.tool !== "select") return;
                  e.stopPropagation();
                  p.onSelect(m.id);
                }}
              />
            ) : null,
          )}
          {stroke && <path d={path(stroke)} stroke={p.ink} strokeWidth={Math.max(1, p.inkWidth * width)} />}
        </svg>
        {p.marks.map((m) =>
          m.kind === "text" ? (
            <TextBox key={m.id} m={m} width={width} selected={p.selected === m.id} editing={p.editing === m.id} onDown={(e) => drag(e, m, "move")} onSize={(e) => drag(e, m, "size")} onEdit={p.onEdit} onChange={p.onChange} />
          ) : m.kind === "sign" ? (
            <div
              key={m.id}
              className={`pdf-sign ${p.selected === m.id ? "sel" : ""}`}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }}
              onPointerDown={(e) => drag(e, m, "move")}
            >
              {p.images.get(m.src) ? <img src={p.images.get(m.src)} alt={t("Firma")} draggable={false} /> : null}
              <span className="pdf-grip" onPointerDown={(e) => drag(e, m, "size")} />
            </div>
          ) : null,
        )}
      </div>
      <span className="pdf-pno">{n}</span>
    </div>
  );
}

function TextBox({ m, width, selected, editing, onDown, onSize, onEdit, onChange }: { m: TextMark; width: number; selected: boolean; editing: boolean; onDown: (e: React.PointerEvent) => void; onSize: (e: React.PointerEvent) => void; onEdit: (id: string | null) => void; onChange: (m: Mark, persist: boolean) => void }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [val, setVal] = useState(m.text);
  useEffect(() => setVal(m.text), [m.text]);
  useEffect(() => {
    if (!editing || !ta.current) return;
    ta.current.focus();
    ta.current.setSelectionRange(ta.current.value.length, ta.current.value.length);
  }, [editing]);
  useEffect(() => {
    const el = ta.current;
    if (el) (el.style.height = "0px"), (el.style.height = el.scrollHeight + "px");
  }, [val, editing, width, m.size, m.w]);
  const style = { left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, fontSize: m.size * width, lineHeight: LINE_H, color: m.color };
  const finish = () => {
    onEdit(null);
    if (val !== m.text) onChange({ ...m, text: val }, true);
  };
  return (
    <div className={`pdf-text ${selected ? "sel" : ""} ${editing ? "editing" : ""}`} style={style} onPointerDown={onDown} onDoubleClick={() => onEdit(m.id)}>
      {editing ? (
        <textarea
          ref={ta}
          value={val}
          spellCheck
          aria-label={t("Text de l'anotació")}
          placeholder={t("Escriu…")}
          onChange={(e) => setVal(e.target.value)}
          onBlur={finish}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
              e.preventDefault();
              ta.current?.blur();
            }
          }}
        />
      ) : (
        <div className="pdf-text-v">{m.text || " "}</div>
      )}
      {selected && !editing && <span className="pdf-grip" onPointerDown={onSize} />}
    </div>
  );
}

export function PdfView({ path }: { path: string }) {
  const showToast = useStore((s) => s.showToast);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [avail, setAvail] = useState(800);
  const [page, setPage] = useState(1);
  const [hls, setHls] = useState<Highlight[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [images, setImages] = useState<Map<string, string>>(new Map());
  const [sel, setSel] = useState<{ x: number; y: number; page: number; rects: Rect[]; text: string } | null>(null);
  const [panel, setPanel] = useState(true);
  const [tool, setTool] = useState<Tool>("select");
  const [ink, setInk] = useState(INK_COLORS[0]);
  const [textSize, setTextSize] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [sigOpen, setSigOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const bytes = useRef<Uint8Array | null>(null);
  const state = useRef({ hls, marks });
  state.current = { hls, marks };
  const notesPath = useMemo(() => notesPathFor(path), [path]);
  const name = (path.split("/").pop() || "").replace(/\.pdf$/i, "");
  const inkWidth = 0.0028;

  // Obrir el PDF i les anotacions que ja tingui.
  useEffect(() => {
    let alive = true;
    let pdf: PDFDocumentProxy | null = null;
    setDoc(null);
    setErr(null);
    setHls([]);
    setMarks([]);
    setSelected(null);
    setEditing(null);
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const data = b64ToBytes(await api.readDocx(path));
        bytes.current = data.slice();
        // fontExtraProperties: el nom de cada tipografia, per saber les negretes i cursives en convertir-lo.
        pdf = await pdfjs.getDocument({ data, useSystemFonts: true, fontExtraProperties: true }).promise;
        const ss: PageSize[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const v = (await pdf.getPage(i)).getViewport({ scale: 1 });
          ss.push({ w: v.width, h: v.height });
        }
        if (!alive) return;
        setSizes(ss);
        setDoc(pdf);
      } catch (e) {
        if (alive) setErr(errMsg(e));
      }
      try {
        const front = parseDoc(await api.read(notesPath)).front;
        if (!alive) return;
        setHls(readHighlights(front.highlights));
        const ms = readMarks(front.marks);
        setMarks(ms);
        const imgs = new Map<string, string>();
        for (const m of ms) if (m.kind === "sign" && !imgs.has(m.src)) imgs.set(m.src, await api.readAsset(notesPath, m.src).catch(() => ""));
        if (alive) setImages(imgs);
      } catch {
        /* encara no hi ha notes */
      }
    })();
    return () => {
      alive = false;
      void pdf?.loadingTask.destroy();
    };
  }, [path, notesPath]);

  // Amplada disponible: les pàgines s'ajusten a l'amplada (× zoom).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(Math.max(300, el.clientWidth - 64)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = Math.round(Math.min(avail, 900) * zoom);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const mid = el.getBoundingClientRect().top + el.clientHeight / 3;
    for (const p of el.querySelectorAll<HTMLElement>(".pdf-page")) {
      const r = p.getBoundingClientRect();
      if (r.top <= mid && r.bottom >= mid) {
        setPage(Number(p.dataset.page));
        break;
      }
    }
    setSel(null);
  };

  const goTo = (n: number) => scroller.current?.querySelector(`.pdf-page[data-page="${n}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });

  /** Desa les anotacions al document de notes (i hi afegeix la cita nova, si n'hi ha). */
  const save = useCallback(
    async (next: { hls?: Highlight[]; marks?: Mark[]; added?: Highlight }) => {
      const H = next.hls ?? state.current.hls;
      const M = next.marks ?? state.current.marks;
      if (next.hls) setHls(H);
      if (next.marks) setMarks(M);
      state.current = { hls: H, marks: M };
      try {
        let front: Record<string, unknown>;
        let body: string;
        const existing = await api.read(notesPath).catch(() => null);
        if (existing != null) {
          const d = parseDoc(existing);
          front = d.front;
          body = d.body;
        } else {
          const d = parseDoc(newDocContent(t("Notes de {name}", { name }), "", { pdf: path }));
          front = d.front;
          body = `${t("Subratllats de «{name}». Pots escriure-hi el que vulguis: només es tornen a pintar els subratllats.", { name })}\n\n`;
        }
        const added = next.added;
        if (added) body = `${body.replace(/\s*$/, "")}\n\n> ${added.text.replace(/\s+/g, " ").trim()}\n>\n> — ${t("p. {n}", { n: added.page })}\n`;
        front = {
          ...front,
          pdf: path,
          highlights: H.map((h) => ({ id: h.id, page: h.page, color: h.color, ...(h.style ? { style: h.style } : {}), text: h.text, rects: h.rects })),
          marks: M.map((m) => ({ ...m })),
          updated: new Date().toISOString(),
        };
        if (!M.length) delete front.marks;
        await api.write(notesPath, serializeDoc(front, body));
        if (existing == null) void useStore.getState().refreshTree();
      } catch (e) {
        showToast(t("No s'han pogut desar les notes: {e}", { e: errMsg(e) }), undefined, undefined, true);
      }
    },
    [notesPath, path, name, showToast],
  );

  // En deixar anar el ratolí sobre el text: si hi ha selecció, la barra per subratllar-la.
  const onMouseUp = () => {
    if (tool !== "select") return;
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return setSel(null);
    const range = s.getRangeAt(0);
    const startPage = (range.startContainer.parentElement ?? (range.startContainer as HTMLElement)).closest?.(".pdf-page") as HTMLElement | null;
    if (!startPage) return setSel(null);
    const pr = startPage.getBoundingClientRect();
    const rects = mergeRects(
      [...range.getClientRects()]
        .filter((r) => r.top >= pr.top - 2 && r.bottom <= pr.bottom + 2)
        .map((r) => [(r.left - pr.left) / pr.width, (r.top - pr.top) / pr.height, r.width / pr.width, r.height / pr.height] as Rect),
    );
    const txt = s.toString().replace(/\s+/g, " ").trim();
    if (!rects.length || !txt) return setSel(null);
    const last = range.getBoundingClientRect();
    const host = scroller.current!.getBoundingClientRect();
    setSel({ x: last.left + last.width / 2 - host.left, y: last.bottom - host.top + scroller.current!.scrollTop + 8, page: Number(startPage.dataset.page), rects, text: txt });
  };

  const addHl = (color: string, style?: HlStyle) => {
    if (!sel) return;
    const h: Highlight = { id: newId(), page: sel.page, rects: sel.rects, text: sel.text, color, ...(style ? { style } : {}) };
    void save({ hls: [...hls, h], added: style ? undefined : h });
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };

  const copyQuote = (h: { text: string; page: number }) => {
    void navigator.clipboard?.writeText(`«${h.text}» (${name}, ${t("p. {n}", { n: h.page })})`);
    showToast(t("Cita copiada: enganxa-la al document"));
  };

  const removeHl = (id: string) => {
    if (tool !== "select") return;
    const h = hls.find((x) => x.id === id);
    void save({ hls: hls.filter((x) => x.id !== id) });
    showToast(t("Marca treta"), t("Desfés"), () => h && void save({ hls: [...state.current.hls, h] }));
  };

  /* ---------- Text, dibuix i firmes ---------- */

  const placeText = (pg: number, x: number, y: number) => {
    const size = TEXT_SIZES[textSize];
    const m: TextMark = { kind: "text", id: newId(), page: pg, x, y: Math.max(0, y - size * 0.7 * (sizes[pg - 1] ? sizes[pg - 1].w / sizes[pg - 1].h : 1)), w: Math.min(0.32, 0.99 - x), text: "", size, color: ink };
    setMarks((ms) => [...ms, m]);
    state.current.marks = [...state.current.marks, m];
    setSelected(m.id);
    setEditing(m.id);
    setTool("select");
  };

  const changeMark = (m: Mark, persist: boolean) => {
    if (m.kind === "text" && !m.text.trim() && persist) return removeMark(m.id, false);
    const next = state.current.marks.map((x) => (x.id === m.id ? m : x));
    if (persist) void save({ marks: next });
    else {
      state.current.marks = next;
      setMarks(next);
    }
  };

  const removeMark = (id: string, undo = true) => {
    const m = state.current.marks.find((x) => x.id === id);
    if (!m) return;
    void save({ marks: state.current.marks.filter((x) => x.id !== id) });
    setSelected(null);
    setEditing(null);
    if (undo && !(m.kind === "text" && !m.text.trim())) showToast(t("Anotació esborrada"), t("Desfés"), () => void save({ marks: [...state.current.marks, m] }));
  };

  const addInk = (pg: number, pts: [number, number][]) => {
    const m: Mark = { kind: "ink", id: newId(), page: pg, color: ink, width: inkWidth, points: simplify(pts) };
    void save({ marks: [...state.current.marks, m] });
  };

  const finishSign = async (r: SigResult) => {
    setSigOpen(false);
    if (!r.png) return;
    try {
      const slug = (r.name || "firma").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const src = await api.saveAsset(notesPath, `signatura-${slug || "firma"}.png`, r.png);
      const data = `data:image/png;base64,${r.png}`;
      if (r.save) await api.saveSignature(r.name, r.role, r.place, r.png).catch(() => undefined);
      const img = new Image();
      img.src = data;
      await img.decode().catch(() => undefined);
      const ps = sizes[page - 1] ?? { w: 595, h: 842 };
      const w = 0.28;
      const h = (w * (img.naturalHeight || 1) * ps.w) / ((img.naturalWidth || 3) * ps.h);
      const m: SignMark = { kind: "sign", id: newId(), page, x: 0.5 - w / 2, y: 0.5 - h / 2, w, h, src };
      setImages((im) => new Map(im).set(src, data));
      await save({ marks: [...state.current.marks, m] });
      setSelected(m.id);
      showToast(t("Firma posada a la pàgina {n}. Arrossega-la on vulguis.", { n: page }));
    } catch (e) {
      showToast(t("No s'ha pogut posar la firma: {e}", { e: errMsg(e) }), undefined, undefined, true);
    }
  };

  // Suprimir esborra l'anotació triada; Esc torna a l'eina de seleccionar.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (editing || (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable=true], .modal")) return;
      if ((e.key === "Backspace" || e.key === "Delete") && selected) {
        e.preventDefault();
        removeMark(selected);
      } else if (e.key === "Escape") {
        setTool("select");
        setSelected(null);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const selMark = marks.find((m) => m.id === selected) ?? null;
  const recolor = (c: string) => {
    setInk(c);
    if (selMark && selMark.kind !== "sign") changeMark({ ...selMark, color: c }, true);
  };
  const resize = (i: number) => {
    setTextSize(i);
    if (selMark?.kind === "text") changeMark({ ...selMark, size: TEXT_SIZES[i] }, true);
  };

  /* ---------- Desar una còpia i convertir ---------- */

  const annotated = async () => {
    if (!bytes.current) throw new Error(t("El PDF encara no s'ha carregat"));
    return buildAnnotatedPdf(bytes.current, hls, marks, images);
  };

  const saveCopy = async () => {
    setMenu(false);
    setBusy(t("Desant la còpia…"));
    try {
      const out = await annotated();
      const rel = await api.savePdf(folderOf(path), t("{name} (anotat)", { name }), bytesToB64(out));
      await useStore.getState().refreshTree();
      showToast(t("Desat com a «{f}». L'original no s'ha tocat.", { f: rel.split("/").pop() ?? "" }), t("Obre"), () => useStore.getState().openPdf(rel));
    } catch (e) {
      showToast(t("No s'ha pogut desar el PDF: {e}", { e: errMsg(e) }), undefined, undefined, true);
    } finally {
      setBusy(null);
    }
  };

  const exportCopy = async () => {
    setMenu(false);
    try {
      const dest = await api.pickSave(t("Exporta el PDF"), t("{name} (anotat)", { name }) + ".pdf", "pdf", "PDF");
      if (!dest) return;
      setBusy(t("Desant la còpia…"));
      await api.exportBinary(dest, bytesToB64(await annotated()));
      showToast(t("PDF exportat"));
    } catch (e) {
      showToast(t("No s'ha pogut desar el PDF: {e}", { e: errMsg(e) }), undefined, undefined, true);
    } finally {
      setBusy(null);
    }
  };

  const toMarkdown = async () => {
    setMenu(false);
    if (!doc) return;
    try {
      setBusy(t("Convertint…"));
      const lines = await pdfLines(doc, (n) => setBusy(t("Convertint… pàgina {n} de {total}", { n, total: doc.numPages })));
      const md = linesToMarkdown(lines, doc.numPages);
      if (!md.trim()) {
        showToast(t("Aquest PDF no té text per convertir (potser és una imatge escanejada)."), undefined, undefined, true);
        return;
      }
      const st = useStore.getState();
      const created = await api.createDoc(folderOf(path), name, newDocContent(name, md, { origen: path.split("/").pop() ?? "" }));
      await st.refreshTree();
      await st.openDoc(created);
      showToast(t("Convertit en document editable. Revisa'l: les imatges i les taules no es converteixen."));
    } catch (e) {
      showToast(t("No s'ha pogut convertir el PDF: {e}", { e: errMsg(e) }), undefined, undefined, true);
    } finally {
      setBusy(null);
    }
  };

  const sorted = [...hls].sort((a, b) => a.page - b.page || a.rects[0][1] - b.rects[0][1]);
  const count = hls.length + marks.length;
  const toolBtn = (id: Tool, icon: string, label: string) => (
    <button className={`hbtn ${tool === id ? "on" : ""}`} title={label} aria-label={label} aria-pressed={tool === id} onClick={() => (setTool(id), setSelected(null), setSel(null))}>
      <Icon name={icon} />
    </button>
  );
  const showInk = tool === "draw" || tool === "text" || (selMark != null && selMark.kind !== "sign");
  const showSize = tool === "text" || selMark?.kind === "text";

  return (
    <main id="text" tabIndex={-1} className="main pdf-main">
      <div className="topbar pdf-bar">
        <span className="crumb">
          <Icon name="pdf" /> {name}
        </span>
        <span className="pdf-tools pdf-edit" role="toolbar" aria-label={t("Eines del PDF")}>
          {toolBtn("select", "cursor", t("Selecciona i subratlla text"))}
          {toolBtn("text", "type", t("Escriu text al PDF"))}
          {toolBtn("draw", "pencil", t("Dibuixa a mà"))}
          <button className="hbtn" title={t("Firma")} aria-label={t("Firma")} onClick={() => (setTool("select"), setSigOpen(true))}>
            <Icon name="signature" />
          </button>
          {showInk && (
            <span className="pdf-inks">
              {INK_COLORS.map((c) => (
                <button key={c} className={`pdf-ink-sw ${(selMark && selMark.kind !== "sign" ? selMark.color : ink) === c ? "on" : ""}`} style={{ background: c }} title={t("Color")} aria-label={t("Color")} onClick={() => recolor(c)} />
              ))}
            </span>
          )}
          {showSize && (
            <select className="pdf-size" aria-label={t("Mida del text")} value={selMark?.kind === "text" ? Math.max(0, TEXT_SIZES.indexOf(selMark.size)) : textSize} onChange={(e) => resize(Number(e.target.value))}>
              <option value={0}>{t("Petit")}</option>
              <option value={1}>{t("Normal")}</option>
              <option value={2}>{t("Gran")}</option>
              <option value={3}>{t("Molt gran")}</option>
            </select>
          )}
          {selMark && (
            <button className="hbtn" title={t("Esborra l'anotació")} aria-label={t("Esborra l'anotació")} onClick={() => removeMark(selMark.id)}>
              <Icon name="trash" />
            </button>
          )}
        </span>
        <span className="pdf-nav">{busy ?? (doc && t("Pàgina {n} de {total}", { n: page, total: doc.numPages }))}</span>
        <span className="pdf-tools">
          <button className="hbtn" title={t("Redueix")} aria-label={t("Redueix")} onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))}>
            −
          </button>
          <button className="hbtn zl" title={t("Ajusta a l'amplada")} onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button className="hbtn" title={t("Amplia")} aria-label={t("Amplia")} onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.1) * 10) / 10))}>
            +
          </button>
          <button className={`hbtn ${panel ? "on" : ""}`} title={t("Anotacions")} aria-label={t("Anotacions")} aria-pressed={panel} onClick={() => setPanel(!panel)}>
            <Icon name="highlight" />
            {count > 0 && <span className="pdf-count">{count}</span>}
          </button>
          <button className="btn ghost sm" disabled={!doc || !!busy} onClick={() => void toMarkdown()} title={t("Converteix el PDF en un document que pots editar")}>
            {t("Edita com a document")}
          </button>
          <span className="pdf-menu-wrap">
            <button className="btn sm" disabled={!doc || !!busy} onClick={() => void saveCopy()} title={t("Desa a la biblioteca una còpia del PDF amb les anotacions i les firmes")}>
              {t("Desa una còpia")}
            </button>
            <button className="hbtn" aria-label={t("Més opcions")} title={t("Més opcions")} aria-haspopup="menu" aria-expanded={menu} disabled={!doc || !!busy} onClick={() => setMenu(!menu)}>
              <Icon name="chev" />
            </button>
            {menu && (
              <>
                <div className="menu-catch" onMouseDown={() => setMenu(false)} />
                <div className="menu pdf-menu" role="menu">
                  <button role="menuitem" onClick={() => void saveCopy()}>
                    {t("Desa una còpia amb les anotacions a la biblioteca")}
                  </button>
                  <button role="menuitem" onClick={() => void exportCopy()}>
                    {t("Exporta el PDF anotat…")}
                  </button>
                  <button role="menuitem" onClick={() => void toMarkdown()}>
                    {t("Converteix en document editable (.md)")}
                  </button>
                </div>
              </>
            )}
          </span>
        </span>
      </div>
      <div className="pdf-body">
        <div className="pdf-scroll" ref={scroller} onScroll={onScroll} onMouseUp={onMouseUp}>
          {err && <p className="pdf-err">{t("No s'ha pogut obrir el PDF: {e}", { e: err })}</p>}
          {!doc && !err && <p className="pdf-wait">{t("Obrint el PDF…")}</p>}
          {doc &&
            sizes.map((s, i) => (
              <PdfPage
                key={i}
                doc={doc}
                n={i + 1}
                size={s}
                width={width}
                highlights={hls.filter((h) => h.page === i + 1)}
                marks={marks.filter((m) => m.page === i + 1)}
                tool={tool}
                ink={ink}
                inkWidth={inkWidth}
                images={images}
                selected={selected}
                editing={editing}
                onRemoveHl={removeHl}
                onSelect={(id) => (setSelected(id), id && setTool("select"))}
                onEdit={(id) => (setEditing(id), id && setSelected(id))}
                onPlaceText={placeText}
                onInk={addInk}
                onChange={changeMark}
              />
            ))}
          {sel && (
            <div className="pdf-selbar" style={{ left: sel.x, top: sel.y }} onMouseDown={(e) => e.preventDefault()} onMouseUp={(e) => e.stopPropagation()}>
              {HL_COLORS.map((c) => (
                <button key={c} className="pdf-sw" style={{ background: c }} title={t("Subratlla")} aria-label={t("Subratlla")} onClick={() => addHl(c)} />
              ))}
              <span className="fi-sep" />
              <button className="pdf-cp pdf-u" title={t("Línia a sota")} aria-label={t("Línia a sota")} onClick={() => addHl(INK_COLORS[1], "under")}>
                U
              </button>
              <button className="pdf-cp pdf-s" title={t("Ratlla")} aria-label={t("Ratlla")} onClick={() => addHl(INK_COLORS[1], "strike")}>
                S
              </button>
              <span className="fi-sep" />
              <button className="pdf-cp" onClick={() => (copyQuote(sel), setSel(null))}>
                {t("Copia la cita")}
              </button>
            </div>
          )}
        </div>
        {panel && (
          <aside className="pdf-side" aria-label={t("Anotacions")}>
            <div className="pdf-side-h">
              <b>{t("Anotacions")}</b>
              <button className="btn ghost" onClick={() => void api.read(notesPath).then(() => useStore.getState().openDoc(notesPath), () => showToast(t("Encara no hi ha notes: subratlla algun tros del PDF.")))}>
                {t("Obre les notes")}
              </button>
            </div>
            {!count && <p className="hint">{t("Selecciona text per subratllar-lo, o fes servir les eines de dalt per escriure, dibuixar o firmar. Tot es desa a «{f}»; «Desa una còpia» ho posa dins d'un PDF nou.", { f: notesPath.split("/").pop() ?? "" })}</p>}
            {sorted.map((h) => (
              <div key={h.id} className={`pdf-note ${h.style ?? ""}`} style={{ borderLeftColor: h.color }}>
                <button className="pdf-note-t" onClick={() => goTo(h.page)} title={t("Ves a la pàgina {n}", { n: h.page })}>
                  {h.text}
                </button>
                <div className="pdf-note-a">
                  <span>{t("p. {n}", { n: h.page })}</span>
                  <button className="hbtn" title={t("Copia la cita")} aria-label={t("Copia la cita")} onClick={() => copyQuote(h)}>
                    <Icon name="copy" />
                  </button>
                  <button className="hbtn" title={t("Treu-ho")} aria-label={t("Treu-ho")} onClick={() => removeHl(h.id)}>
                    <Icon name="x" />
                  </button>
                </div>
              </div>
            ))}
            {[...marks].sort((a, b) => a.page - b.page).map((m) => (
              <div key={m.id} className="pdf-note mark" style={{ borderLeftColor: m.kind === "sign" ? "var(--line-2)" : m.color }}>
                <button className="pdf-note-t" onClick={() => (goTo(m.page), setSelected(m.id))}>
                  {m.kind === "text" ? m.text || t("(text buit)") : m.kind === "ink" ? t("Dibuix") : t("Firma")}
                </button>
                <div className="pdf-note-a">
                  <span>{t("p. {n}", { n: m.page })}</span>
                  <button className="hbtn" title={t("Esborra l'anotació")} aria-label={t("Esborra l'anotació")} onClick={() => removeMark(m.id)}>
                    <Icon name="x" />
                  </button>
                </div>
              </div>
            ))}
          </aside>
        )}
      </div>
      {sigOpen && <SignatureDialog initial={null} onClose={() => setSigOpen(false)} onDone={(r) => void finishSign(r)} />}
    </main>
  );
}
