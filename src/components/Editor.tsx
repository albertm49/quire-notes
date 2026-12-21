import { Extension } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { Plugin, PluginKey, Selection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { loadContent } from "../editor/loadContent";
import { EditorContent, useEditor, useEditorState, type Editor as TEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Tag } from "../editor/tag";
import { DiagramCodeBlock } from "../editor/diagramBlock";
import { Deletion, Insertion } from "../editor/revision";
import { Caption, CaptionList, CrossRef, insertCaptionAfter } from "../editor/caption";
import { MathBlock, MathInline } from "../editor/math";
import { Placeholder } from "@tiptap/extensions";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, errMsg } from "../lib/api";
import { fold, folderOf, nowIso, parseDoc, serializeDoc, STATUSES, titleFromPath, type Front } from "../lib/doc";
import { useStore, type Jump } from "../store";
import { Icon } from "./Icon";
import { Ribbon } from "./Ribbon";
import { setLinkResolver, WikiLink } from "../editor/wikilink";
import { refreshSpellcheck, setSpellcheck, Spellcheck, type SpellHit } from "../editor/spellcheck";
import { ignoreWord } from "../lib/langtool";
import { foldName } from "../lib/links";
import { customProps } from "./PropsTab";
import { PageBreak } from "../editor/pagebreak";
import { setTocPages, Toc } from "../editor/toc";
import { Column, Columns } from "../editor/columns";
import { Comment, commentAt, commentsOf, newCommentId, removeComment, setCommentText } from "../editor/comment";
import { setListCuts } from "../editor/listblock";
import { Bibliography, Citation, citedIds, citeItemsOf, setCiteData } from "../editor/citation";
import { CiteDialog, type CiteResult } from "./CiteDialog";
import { localStamp } from "./VersionsPanel";
import { libraryRefs, readRefs, type CiteItem } from "../lib/cite";
import { measureBlocks, Pagination, resetSpacerCache, setSpacers, type Shift, type Spacer } from "../editor/pagination";
import { footerText, GAP, headerText, layoutBlocks, MM, pageBox, readPage, slotShift, spacersFor, type Layout, type PageCfg } from "../lib/page";
import { buildPages, exportHtml, mountForPrint, pageVars, type PageSource } from "../lib/print";
import { PAGE_CSS } from "../lib/pageCss";
import { ExportDialog, type ExportOpts } from "./ExportDialog";
import { FontSize, Highlight, TextColor } from "../editor/color";
import { SelectionColors } from "./TextColor";
import { cachedAsset, Image, primeAsset, resolveAsset, setAssetResolver, Signature, type ImgAlign, type SigAttrs } from "../editor/media";
import { SignatureDialog, type SigResult } from "./SignatureDialog";
import { docMarkdown, Footnote, FootnoteKeys, footnotesOf, prepareFootnotes } from "../editor/footnote";
import { activeBlock, filterItems, InsertPanel, itemById, parseSlash, sizeLabel, type InsertItem, type TableSize } from "./InsertMenu";
import { AlignBlock, AlignedHeading, AlignedParagraph, columnAlign, setColumnAlign, TextAlign } from "../editor/align";
import { FreeBox, newFreeId } from "../editor/freebox";
import { ALIGN_UI, currentAlign, Inspector } from "./Inspector";
import { addFree, FreeLayer, freeBoxes, pointToPage } from "./FreeLayer";
import { isShape, SHAPE_SIZE } from "../lib/shapes";
import { locale, t } from "../i18n";

/* ---------- Ressaltat temporal (per als salts des de la cerca) ---------- */
const flashKey = new PluginKey<DecorationSet>("flash");
const Flash = Extension.create({
  name: "flash",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: flashKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const m = tr.getMeta(flashKey) as { from: number; to: number } | null | undefined;
            if (m === null) return DecorationSet.empty;
            if (m) return DecorationSet.create(tr.doc, [Decoration.inline(m.from, m.to, { class: "flash" })]);
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: (s) => flashKey.getState(s) },
      }),
    ];
  },
});

/* ---------- Menú «/» ---------- */
type Slash = { from: number; query: string; size: TableSize | null; inline?: boolean; idx: number; x: number; y: number; top: number } | null;
/** Llista de documents que surt en escriure «[[». */
type LinkQ = { from: number; query: string; idx: number; x: number; y: number; top: number } | null;
type LinkOpt = { target: string; title: string; path: string | null };


type SaveState = "saved" | "dirty" | "saving" | "error";

export function Editor() {
  const current = useStore((s) => s.current);
  const reloadSeq = useStore((s) => s.reloadSeq);
  const focusTitleSeq = useStore((s) => s.focusTitleSeq);
  const jump = useStore((s) => s.jump);
  const focus = useStore((s) => s.focus);
  const fail = useStore((s) => s.fail);

  const [front, setFront] = useState<Front>({});
  const [loaded, setLoaded] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("saved");
  const [words, setWords] = useState(0);
  const [slash, setSlash] = useState<Slash>(null);
  const [linkEdit, setLinkEdit] = useState<string | null>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const [tagInput, setTagInput] = useState<string | null>(null);

  const pathRef = useRef<string | null>(null);
  const frontRef = useRef<Front>({});
  const lastKey = useRef("");
  const dirty = useRef(false);
  const timer = useRef<number>(0);
  const skipLoad = useRef<string | null>(null);
  const slashRef = useRef<Slash>(null);
  const slashDismissed = useRef(-1);
  const [linkQ, setLinkQ] = useState<LinkQ>(null);
  const linkQRef = useRef<LinkQ>(null);
  linkQRef.current = linkQ;
  const linkOptsRef = useRef<LinkOpt[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  slashRef.current = slash;

  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const showToast = useStore((s) => s.showToast);
  const inspector = useStore((s) => s.inspector);
  const setInspector = useStore((s) => s.setInspector);
  const exporting = useStore((s) => s.exportOpen);
  const setExporting = (v: boolean) => useStore.setState({ exportOpen: v });
  const panel = inspector != null;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const moreMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (moreOpen) moreMenu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [moreOpen]);
  const [focusFree, setFocusFree] = useState<string | null>(null);
  const clearFocusFree = useCallback(() => setFocusFree(null), []);
  /** Botó «+» al marge de la línia actual, i el menú visual d'inserció que obre. */
  const [plus, setPlus] = useState<{ x: number; y: number; empty: boolean } | null>(null);
  const [insertAt, setInsertAt] = useState<{ x: number; y: number } | null>(null);
  const insertOpenRef = useRef(false);
  insertOpenRef.current = insertAt != null;
  const [pages, setPages] = useState(1);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [fitZ, setFitZ] = useState(1);
  const titleBoxRef = useRef<HTMLDivElement>(null);
  /** Repartiment en fulls (amb columnes, ja convertit de franges a fulls). */
  const layoutRef = useRef<Layout | null>(null);
  const titleHRef = useRef(0);
  /** Talls dels paràgrafs i llistes partits (posició al document i full on continuen), per a l'exportació. */
  const cutsRef = useRef<{ index: number; page: number; pos: number; inner?: number }[]>([]);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  /** Notes al peu de cada full (vista Pàgina). */
  const [pageNotes, setPageNotes] = useState<PageNote[][]>([]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const requestPaginate = useRef<() => void>(() => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        paragraph: false,
        heading: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
        codeBlock: false,
      }),
      DiagramCodeBlock,
      Caption,
      Insertion,
      Deletion,
      CrossRef,
      CaptionList,
      MathInline,
      MathBlock,
      AlignedParagraph,
      AlignedHeading.configure({ levels: [1, 2, 3] }),
      TextAlign,
      AlignBlock,
      FreeBox,
      TableKit.configure({ table: { resizable: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Tag,
      WikiLink,
      TextColor,
      FontSize,
      Spellcheck,
      Highlight,
      Image,
      Signature,
      Footnote,
      FootnoteKeys,
      PageBreak,
      Toc,
      Columns,
      Column,
      Comment,
      Citation,
      Bibliography,
      Pagination,
      Markdown,
      Placeholder.configure({ placeholder: t("Escriu, o prem / per inserir un bloc") }),
      Flash,
    ],
    editorProps: {
      attributes: { spellcheck: "true", lang: "ca", class: "pm", "aria-label": t("Text del document"), "aria-multiline": "true" },
      handleKeyDown: (_view, e) => {
        const lq = linkQRef.current;
        if (lq) {
          const opts = linkOptsRef.current;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (opts.length) setLinkQ({ ...lq, idx: (lq.idx + (e.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length });
            return true;
          }
          if ((e.key === "Enter" || e.key === "Tab") && opts[lq.idx]) {
            pickLink(opts[lq.idx]);
            return true;
          }
          if (e.key === "Escape") {
            setLinkQ(null);
            return true;
          }
        }
        const sl = slashRef.current;
        if (!sl) return false;
        const items = filterItems(sl.query, sl.size, sl.inline);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (items.length) setSlash({ ...sl, idx: (sl.idx + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length });
          return true;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          if (items[sl.idx]) {
            choose(items[sl.idx]);
            return true;
          }
          return false;
        }
        if (e.key === "Escape") {
          // A mitja línia, el «/» es queda com a text i el menú no torna a sortir per a aquest «/».
          if (sl.inline) slashDismissed.current = sl.from;
          setSlash(null);
          return true;
        }
        return false;
      },
      handlePaste: (_view, e) => {
        const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        e.preventDefault();
        void addImageFiles(files, null);
        return true;
      },
      handleDrop: (view, e, _slice, moved) => {
        if (moved) return false;
        const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        e.preventDefault();
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
        void addImageFiles(files, at?.pos ?? null);
        return true;
      },
      handleClickOn: (_view, _pos, node, nodePos) => {
        if (node.type.name === "citation") {
          window.dispatchEvent(new CustomEvent("inkfold:edit-cite", { detail: { pos: nodePos } }));
          return true;
        }
        if (node.type.name !== "footnote") return false;
        window.dispatchEvent(new CustomEvent("inkfold:edit-footnote", { detail: { pos: nodePos } }));
        return true;
      },
      handleClick: (view, pos, e) => {
        if (!(e.metaKey || e.ctrlKey)) {
          const cid = commentAt(view.state.doc, pos);
          if (cid && view.state.selection.empty) {
            window.dispatchEvent(new CustomEvent("inkfold:open-comment", { detail: { id: cid } }));
            return false;
          }
        }
        const a = (e.target as HTMLElement).closest("a");
        if (a && (e.metaKey || e.ctrlKey) && a.getAttribute("href")) {
          // Només enllaços web i de correu: un document no pot fer obrir fitxers ni altres programes de l'ordinador.
          const href = a.getAttribute("href")!.trim();
          if (/^(https?:|mailto:)/i.test(href)) void openUrl(href);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      schedule();
      setWords(countWords(editor.getText()));
      requestPaginate.current();
    },
    onTransaction: ({ editor }) => updateSlash(editor),
  });

  const choose = (b: InsertItem) => {
    const sl = slashRef.current;
    if (!editor || !sl) return;
    editor.chain().focus().deleteRange({ from: sl.from, to: editor.state.selection.from }).run();
    b.run(editor, sl.size ?? undefined);
    setSlash(null);
  };

  /** Insereix l'enllaç triat a la llista de «[[». */
  const pickLink = (o: LinkOpt) => {
    const lq = linkQRef.current;
    if (!editor || !lq) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: lq.from, to: editor.state.selection.from })
      .insertContent([{ type: "wikiLink", attrs: { target: o.target, label: null } }, { type: "text", text: " " }])
      .run();
    setLinkQ(null);
  };

  const updateSlash = (ed: TEditor) => {
    const { selection } = ed.state;
    const { $from, empty } = selection;
    const par = $from.parent;
    // «[[» seguit del que s'escriu (sense tancar): llista de documents.
    if (empty && par.isTextblock && par.type.name !== "codeBlock") {
      const before = par.textBetween(0, $from.parentOffset, undefined, "\ufffc");
      const m = /\[\[([^[\]\n|#\ufffc]{0,80})$/.exec(before);
      if (m) {
        const c = ed.view.coordsAtPos($from.pos);
        const prev = linkQRef.current;
        setLinkQ({ from: $from.pos - m[0].length, query: m[1], idx: prev && prev.query === m[1] ? prev.idx : 0, x: c.left, y: c.bottom, top: c.top });
      } else if (linkQRef.current) setLinkQ(null);
    } else if (linkQRef.current) setLinkQ(null);
    if (empty && par.type.name === "paragraph" && $from.parentOffset === par.content.size) {
      const m = parseSlash(par.textContent);
      if (m) {
        const c = ed.view.coordsAtPos($from.pos);
        const prev = slashRef.current;
        setSlash({ from: $from.start(), query: m.query, size: m.size, idx: prev && prev.query === m.query ? prev.idx : 0, x: c.left, y: c.bottom, top: c.top });
        return;
      }
    }
    // «/» a mitja línia (després d'un espai): només els elements que van dins del text, com la cita o la nota.
    // Si no en coincideix cap, no surt res (així «km /h» o una ruta no molesten).
    if (empty && par.isTextblock && par.type.name !== "codeBlock" && $from.parentOffset > 0) {
      const before = par.textBetween(0, $from.parentOffset, undefined, "\ufffc");
      const m = /(?:^|[\s\ufffc(«"“])\/([\p{L}\d]{0,20})$/u.exec(before);
      const from = m ? $from.pos - m[1].length - 1 : -1;
      if (m && from !== slashDismissed.current && filterItems(m[1], null, true).length) {
        const c = ed.view.coordsAtPos($from.pos);
        const prev = slashRef.current;
        setSlash({ from, query: m[1], size: null, inline: true, idx: prev && prev.query === m[1] ? prev.idx : 0, x: c.left, y: c.bottom, top: c.top });
        return;
      }
    }
    if (slashRef.current) setSlash(null);
  };

  // Col·loca el «+» a l'altura de la primera línia del bloc on hi ha el cursor.
  const updatePlus = useCallback(() => {
    if (!editor || editor.isDestroyed || (!editor.isFocused && !insertOpenRef.current)) return setPlus(null);
    const { $from } = editor.state.selection;
    if ($from.depth < 1) return setPlus(null);
    const pos = $from.before(1);
    const node = $from.node(1);
    const dom = editor.view.nodeDOM(pos);
    const sc = scrollRef.current?.getBoundingClientRect();
    if (!(dom instanceof HTMLElement) || !sc) return setPlus(null);
    const r = dom.getBoundingClientRect();
    let mid = r.top + 14;
    try {
      const c = editor.view.coordsAtPos(Math.min(pos + 1, editor.state.doc.content.size));
      mid = (c.top + c.bottom) / 2;
    } catch {
      /* posició sense coordenades: es queda a dalt del bloc */
    }
    if (mid < sc.top + 8 || mid > sc.bottom - 8) return setPlus(null);
    setPlus({ x: r.left - 36, y: mid - 13, empty: node.type.name === "paragraph" && node.content.size === 0 });
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updatePlus);
    };
    const onBlur = () => setTimeout(later, 120);
    editor.on("selectionUpdate", later);
    editor.on("transaction", later);
    editor.on("focus", later);
    editor.on("blur", onBlur);
    const sc = scrollRef.current;
    sc?.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(raf);
      editor.off("selectionUpdate", later);
      editor.off("transaction", later);
      editor.off("focus", later);
      editor.off("blur", onBlur);
      sc?.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, [editor, updatePlus, view, loaded]);

  /* ---------- Barres flotants ---------- */
  // Les props de BubbleMenu han de ser estables: si canvien d'identitat, el component despatxa una
  // transacció a cada render, i amb el menú «/» (que actualitza l'estat a cada transacció) fa un bucle.
  type ShowArgs = { editor: TEditor; state: EditorState };
  const menus = useMemo(
    () => ({
      sel: {
        options: { placement: "top" as const, offset: 8, onHide: () => setColorOpen(false) },
        shouldShow: ({ editor: e, state }: ShowArgs) => !state.selection.empty && !e.isActive("codeBlock"),
      },
      table: {
        options: { placement: "top-start" as const, offset: 6 },
        shouldShow: ({ editor: e, state }: ShowArgs) => e.isEditable && e.isActive("table") && state.selection.empty,
        anchor: () => {
          if (!editor) return null;
          const at = editor.view.domAtPos(editor.state.selection.from).node;
          const el = (at.nodeType === 1 ? (at as HTMLElement) : at.parentElement)?.closest("table");
          return el ? { getBoundingClientRect: () => el.getBoundingClientRect(), getClientRects: () => el.getClientRects() } : null;
        },
      },
      media: {
        options: { placement: "top" as const, offset: 10, onHide: () => setAltEdit(null) },
        shouldShow: ({ editor: e, state }: ShowArgs) => {
          const n = (state.selection as unknown as { node?: { type: { name: string } } }).node;
          return e.isEditable && !!n && (n.type.name === "image" || n.type.name === "signature");
        },
      },
    }),
    [editor],
  );

  /* ---------- Notes al peu ---------- */
  const [fnEdit, setFnEdit] = useState<{ pos: number; text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const h = (e: Event) => {
      const pos = (e as CustomEvent<{ pos: number }>).detail.pos;
      requestAnimationFrame(() => {
        if (!editor) return;
        const n = editor.state.doc.nodeAt(pos);
        if (n?.type.name !== "footnote") return;
        const c = editor.view.coordsAtPos(pos);
        setFnEdit({ pos, text: String(n.attrs.text ?? ""), x: Math.max(8, Math.min(c.left - 20, window.innerWidth - 348)), y: c.bottom + 8 });
      });
    };
    window.addEventListener("inkfold:edit-footnote", h);
    return () => window.removeEventListener("inkfold:edit-footnote", h);
  }, [editor]);
  /** Desa el text d'una nota; si es tanca buida, la nota es treu. */
  const closeFn = (save: boolean) => {
    const f = fnEdit;
    setFnEdit(null);
    if (!f || !editor) return;
    const n = editor.state.doc.nodeAt(f.pos);
    if (n?.type.name !== "footnote") return;
    const text = f.text.replace(/\s*\n\s*/g, " ").trim();
    if (save && !text && !n.attrs.text) {
      editor.chain().focus().command(({ tr }) => (tr.delete(f.pos, f.pos + n.nodeSize), true)).run();
      return;
    }
    if (save && text !== n.attrs.text) editor.chain().command(({ tr }) => (tr.setNodeMarkup(f.pos, undefined, { text }), true)).run();
    editor.chain().focus().setTextSelection(f.pos + 1).run();
  };

  /** Un clic a la capçalera o al peu d'un full obre la pestanya Pàgina amb el cursor al camp. */
  const editHF = (which: "header" | "footer") => {
    useStore.getState().setInspector("page");
    setTimeout(() => window.dispatchEvent(new CustomEvent("inkfold:edit-hf", { detail: which })), 60);
  };

  /* ---------- Comentaris ---------- */
  const [cmEdit, setCmEdit] = useState<{ id: string; text: string; x: number; y: number; isNew: boolean } | null>(null);
  const openComment = useCallback(
    (id: string, isNew = false) => {
      if (!editor) return;
      const c = commentsOf(editor.state.doc).find((x) => x.id === id);
      if (!c) return;
      const r = editor.view.coordsAtPos(c.to);
      setCmEdit({ id, text: c.text, x: Math.max(8, Math.min(r.left - 20, window.innerWidth - 348)), y: r.bottom + 8, isNew });
    },
    [editor],
  );
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; isNew?: boolean }>).detail;
      openComment(d.id, !!d.isNew);
    };
    window.addEventListener("inkfold:open-comment", h);
    return () => window.removeEventListener("inkfold:open-comment", h);
  }, [openComment]);
  const startComment = () => {
    if (!editor || editor.state.selection.empty) return;
    const id = newCommentId();
    editor.chain().focus().setMark("comment", { id, text: "" }).run();
    requestAnimationFrame(() => openComment(id, true));
  };
  const closeComment = (save: boolean) => {
    const c = cmEdit;
    setCmEdit(null);
    if (!c || !editor) return;
    const text = c.text.replace(/\s*\n\s*/g, " ").trim();
    if (!text && (c.isNew || save)) removeComment(editor, c.id);
    else if (save) setCommentText(editor, c.id, text);
    editor.commands.focus();
  };

  /* ---------- Citacions ---------- */
  /** `pos`: la cita que s'edita (null per a una de nova, que va on hi ha el cursor). */
  const [citeDlg, setCiteDlg] = useState<{ pos: number | null; at: number; items: CiteItem[] | null } | null>(null);
  const openCite = useCallback(
    (pos: number | null) => {
      if (!editor) return;
      const n = pos != null ? editor.state.doc.nodeAt(pos) : null;
      if (pos != null && n?.type.name !== "citation") return;
      setCiteDlg({ pos, at: editor.state.selection.to, items: n ? citeItemsOf(n) : null });
    },
    [editor],
  );
  useEffect(() => {
    const h = (e: Event) => openCite((e as CustomEvent<{ pos: number }>).detail.pos);
    window.addEventListener("inkfold:edit-cite", h);
    return () => window.removeEventListener("inkfold:edit-cite", h);
  }, [openCite]);
  const finishCite = (r: CiteResult) => {
    const d = citeDlg;
    setCiteDlg(null);
    if (!editor || !d) return;
    if (JSON.stringify(r.refs) !== JSON.stringify(frontRef.current.references ?? [])) setF({ references: r.refs.length ? r.refs : undefined });
    if (!r.items.length) return;
    if (d.pos != null) {
      const n = editor.state.doc.nodeAt(d.pos);
      if (n?.type.name === "citation") editor.chain().focus().command(({ tr }) => (tr.setNodeMarkup(d.pos!, undefined, { items: r.items }), true)).run();
      return;
    }
    const at = Math.min(d.at, editor.state.doc.content.size);
    // Un espai abans de la cita si s'enganxaria a una paraula.
    const before = editor.state.doc.textBetween(Math.max(0, at - 1), at, "\n", "\n");
    const space = before && !/\s/.test(before) ? [{ type: "text", text: " " }] : [];
    editor.chain().focus().setTextSelection(at).insertContent([...space, { type: "citation", attrs: { items: r.items } }]).run();
    // La primera cita afegeix la bibliografia al final, si encara no n'hi ha.
    let hasBib = false;
    editor.state.doc.forEach((n) => (hasBib ||= n.type.name === "bibliography"));
    if (!hasBib) {
      const end = editor.state.doc.content.size;
      editor.chain().insertContentAt(end, [{ type: "bibliography" }, { type: "paragraph" }]).run();
      showToast(t("He afegit la bibliografia al final del document"));
    }
  };
  /** Claus citades al document, sense comptar-hi la cita que s'edita. */
  const citedElsewhere = (mine: CiteItem[] | null) => {
    const all = editor ? citedIds(editor.state.doc) : [];
    for (const i of mine ?? []) {
      const k = all.indexOf(i.id);
      if (k >= 0) all.splice(k, 1);
    }
    return new Set(all);
  };
  const removeCite = () => {
    const d = citeDlg;
    setCiteDlg(null);
    if (!editor || d?.pos == null) return;
    const n = editor.state.doc.nodeAt(d.pos);
    if (n?.type.name === "citation") editor.chain().focus().command(({ tr }) => (tr.delete(d.pos!, d.pos! + n.nodeSize), true)).run();
  };

  /* ---------- Imatges i signatures ---------- */
  const [sigDlg, setSigDlg] = useState<{ pos: number | null; attrs: SigAttrs | null; data: string | null } | null>(null);
  const [altEdit, setAltEdit] = useState<string | null>(null);

  /** Posa un bloc a la línia buida actual (o a `at`); si la línia té text, el posa a sota. */
  const insertBlock = useCallback(
    (node: { type: string; attrs: Record<string, unknown> }, at: number | null = null) => {
      if (!editor) return;
      const { state } = editor;
      const $p = at != null ? state.doc.resolve(Math.min(at, state.doc.content.size)) : state.selection.$from;
      if ($p.depth >= 1) {
        const top = $p.node(1);
        const from = $p.before(1);
        if (top.type.name === "paragraph" && top.content.size === 0) {
          editor.chain().focus().insertContentAt({ from, to: from + top.nodeSize }, node).run();
        } else {
          editor.chain().focus().insertContentAt(from + top.nodeSize, node).run();
        }
      } else {
        editor.chain().focus().insertContentAt(state.selection.to, node).run();
      }
    },
    [editor],
  );

  const fileB64 = (f: Blob) =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(f);
    });

  /** Imatges enganxades o arrossegades: es desen a `adjunts/` i s'insereixen com a bloc. */
  const addImageFiles = async (files: File[], at: number | null) => {
    const doc = pathRef.current;
    if (!doc || !editor) return;
    for (const f of files) {
      try {
        const data = await fileB64(f);
        const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
        const base = f.name && f.name !== "image.png" ? f.name.replace(/\.[^.]+$/, "") : "imatge enganxada";
        const src = await api.saveAsset(doc, `${base}.${ext}`, data.split(",")[1]);
        primeAsset(src, data);
        insertBlock({ type: "image", attrs: { src, alt: "" } }, at);
      } catch (e) {
        showToast(t("No s'ha pogut afegir la imatge: {error}", { error: errMsg(e) }), undefined, undefined, true);
      }
    }
  };

  /** Tria una imatge del disc. Amb `replacePos`, substitueix la imatge que hi ha en aquella posició. */
  const pickImage = useCallback(
    async (replacePos: number | null = null) => {
      const doc = pathRef.current;
      if (!doc || !editor) return;
      try {
        const p = await api.pickImage();
        if (!p) return;
        const src = await api.importAsset(doc, p);
        primeAsset(src, await api.readAsset(doc, src));
        if (replacePos != null) {
          const n = editor.state.doc.nodeAt(replacePos);
          if (n?.type.name === "image") editor.chain().focus().command(({ tr }) => (tr.setNodeMarkup(replacePos, undefined, { ...n.attrs, src }), true)).setNodeSelection(replacePos).run();
        } else {
          const name = p.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "");
          insertBlock({ type: "image", attrs: { src, alt: name } });
        }
      } catch (e) {
        showToast(t("No s'ha pogut afegir la imatge: {error}", { error: errMsg(e) }), undefined, undefined, true);
      }
    },
    [editor, insertBlock, showToast],
  );

  const finishSignature = async (r: SigResult) => {
    const doc = pathRef.current;
    const dlg = sigDlg;
    setSigDlg(null);
    if (!doc || !editor || !dlg) return;
    try {
      let src = r.src ?? dlg.attrs?.src ?? "";
      if (r.png) {
        const slug = (r.name || "signatura").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        src = await api.saveAsset(doc, `signatura-${slug || "signatura"}.png`, r.png);
        primeAsset(src, `data:image/png;base64,${r.png}`);
        if (r.save) await api.saveSignature(r.name, r.role, r.place, r.png).catch(() => showToast(t("La signatura s'ha posat al document, però no s'ha pogut desar a la llista")));
      }
      const attrs = { ...(dlg.attrs ?? { width: 40, align: "left" }), src, name: r.name, role: r.role, place: r.place, date: r.date };
      if (dlg.pos != null) {
        editor.chain().focus().command(({ tr }) => (tr.setNodeMarkup(dlg.pos!, undefined, attrs), true)).run();
      } else insertBlock({ type: "signature", attrs });
      if (r.save) showToast(t("Signatura afegida i desada per a altres documents"));
    } catch (e) {
      showToast(t("No s'ha pogut afegir la signatura: {error}", { error: errMsg(e) }), undefined, undefined, true);
    }
  };

  useEffect(() => {
    useStore.setState({
      insertMedia: (k) => (k === "image" ? void pickImage() : k === "cite" ? openCite(null) : setSigDlg({ pos: null, attrs: null, data: null })),
    });
    return () => useStore.setState({ insertMedia: null });
  }, [pickImage]);

  // Quan una imatge acaba de carregar, la seva alçada canvia: cal tornar a paginar.
  useEffect(() => {
    const h = () => requestPaginate.current();
    window.addEventListener("inkfold:media-loaded", h);
    return () => window.removeEventListener("inkfold:media-loaded", h);
  }, []);

  /** Imatge o signatura seleccionada (selecció de node). */
  // La barra de la imatge s'ha de tornar a pintar quan canvia la imatge seleccionada o els seus atributs.
  useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const n = (e?.state.selection as unknown as { node?: { type: { name: string }; attrs: unknown } } | undefined)?.node;
      return n && (n.type.name === "image" || n.type.name === "signature") ? `${e!.state.selection.from}:${JSON.stringify(n.attrs)}` : "";
    },
  });
  const mediaSel = () => {
    if (!editor) return null;
    const sel = editor.state.selection as unknown as { node?: { type: { name: string }; attrs: Record<string, unknown> }; from: number };
    const n = sel.node;
    return n && (n.type.name === "image" || n.type.name === "signature") ? { pos: sel.from, node: n } : null;
  };
  /** Treu una imatge del flux i la deixa lliure al full, al mateix lloc on es veia. */
  const toFreeImage = (pos: number, back = false) => {
    if (!editor) return;
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== "image") return;
    const go = () => {
      const pagesEl = scrollRef.current?.querySelector<HTMLElement>(".pages");
      const el = editor.view.nodeDOM(pos) as HTMLElement | null;
      const img = el?.querySelector("img");
      const b2 = pageBox(cfgRef.current);
      const r = img?.getBoundingClientRect();
      const z = pagesEl ? pagesEl.getBoundingClientRect().width / b2.W || 1 : 1;
      const hit = pagesEl && r ? pointToPage(r.left + 2, r.top + 2, pagesEl, b2, Math.max(1, layoutRef.current?.pages ?? 1)) : null;
      const w = r && r.width > 4 ? r.width / z / MM : (b2.contentW / MM) * ((node.attrs.width as number) || 50) / 100;
      const page = hit?.page ?? 1;
      const x = hit?.x ?? b2.m.l / MM;
      const y = hit?.y ?? b2.m.t / MM;
      const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
      const id = newFreeId();
      tr.insert(tr.doc.content.size, editor.schema.nodes.freeBox.create({ id, page, x, y, w, text: "", src: node.attrs.src, alt: node.attrs.alt, back }));
      editor.view.dispatch(tr);
      // Queda seleccionada, amb la seva barra (transparència, girar, ordre…) a la vista.
      setTimeout(() => window.dispatchEvent(new CustomEvent("inkfold:free-select", { detail: id })), 60);
      showToast(back ? t("La imatge ara és darrere del text: arrossega-la on vulguis del full") : t("La imatge ara és davant del text: arrossega-la on vulguis del full"), t("Desfés"), () => editor.commands.undo());
    };
    if (viewRef.current !== "page") {
      setView("page");
      setTimeout(go, 400);
    } else go();
  };

  const setMediaAttrs = (patch: Record<string, unknown>) => {
    const m = mediaSel();
    if (!m || !editor) return;
    editor.chain().focus().command(({ tr }) => (tr.setNodeMarkup(m.pos, undefined, { ...m.node.attrs, ...patch }), true)).setNodeSelection(m.pos).run();
  };

  /** Insereix des del menú visual: a la línia buida actual o, si té text, en una de nova a sota. */
  const doInsert = (item: InsertItem, size?: TableSize) => {
    setInsertAt(null);
    if (!editor) return;
    if (item.inline) return item.run(editor, size);
    const { $from } = editor.state.selection;
    if ($from.depth >= 1) {
      const top = $from.node(1);
      const empty = top.type.name === "paragraph" && top.content.size === 0;
      if (!empty) {
        const after = $from.before(1) + top.nodeSize;
        editor.chain().focus().insertContentAt(after, { type: "paragraph" }).setTextSelection(after + 1).run();
      }
    }
    item.run(editor, size);
  };

  useEffect(() => {
    if (!insertAt) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setInsertAt(null);
        editor?.commands.focus();
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [insertAt, editor]);

  // Nota lliure sense ratolí: al full que es veu, a dalt a la dreta (al marge).
  useEffect(() => {
    useStore.setState({
      freeNoteHere: () => {
        if (!editor) return;
        if (viewRef.current !== "page") setView("page");
        requestAnimationFrame(() => {
          const sc = scrollRef.current;
          const pagesEl = sc?.querySelector<HTMLElement>(".pages");
          if (!sc || !pagesEl) return;
          const r = sc.getBoundingClientRect();
          const box2 = pageBox(cfgRef.current);
          const hit = pointToPage(r.left + r.width / 2, r.top + 80, pagesEl, box2, Math.max(1, layoutRef.current?.pages ?? 1));
          const page = hit?.page ?? 1;
          setFocusFree(addFree(editor, page, box2.W / MM - box2.m.r / MM - 55, (hit?.y ?? 20) + 4, box2.W / MM));
        });
      },
    });
    return () => useStore.setState({ freeNoteHere: null });
  }, [editor, setView]);

  // Forma nova (portades, dissenys): al mig del full que es veu, seleccionada perquè se'n puguin triar els colors.
  useEffect(() => {
    useStore.setState({
      insertShape: (shape: string) => {
        if (!editor || !isShape(shape)) return;
        const go = () => {
          const sc = scrollRef.current;
          const pagesEl = sc?.querySelector<HTMLElement>(".pages");
          if (!sc || !pagesEl) return;
          const r = sc.getBoundingClientRect();
          const b2 = pageBox(cfgRef.current);
          const hit = pointToPage(r.left + r.width / 2, r.top + r.height / 2, pagesEl, b2, Math.max(1, layoutRef.current?.pages ?? 1));
          const page = hit?.page ?? 1;
          const { w, h } = SHAPE_SIZE[shape];
          const x = Math.round((b2.W / MM - w) / 2);
          const y = Math.round(Math.min(Math.max(10, (hit?.y ?? 100) - h / 2), b2.H / MM - h - 10));
          const z = Math.max(0, ...freeBoxes(editor).map((b) => b.z ?? 0)) + 1;
          const id = newFreeId();
          editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, editor.schema.nodes.freeBox.create({ id, page, x, y, w, h, z, text: "", shape, fill: shape === "line" ? "" : "#3f6656", stroke: shape === "line" ? "#2c2721" : "", sw: shape === "line" ? 0.8 : 0 })));
          setTimeout(() => window.dispatchEvent(new CustomEvent("inkfold:free-select", { detail: id })), 60);
        };
        if (viewRef.current !== "page") {
          setView("page");
          setTimeout(go, 400);
        } else requestAnimationFrame(go);
      },
    });
    return () => useStore.setState({ insertShape: null });
  }, [editor, setView]);

  // Primer cop a la vista Pàgina: un avís, una sola vegada, de l'escriptura lliure.
  useEffect(() => {
    if (view !== "page" || !loaded || exporting) return;
    try {
      if (localStorage.getItem("inkfold.hint.free")) return;
      localStorage.setItem("inkfold.hint.free", "1");
    } catch {
      return;
    }
    showToast(t("Fes doble clic a qualsevol espai buit del full per escriure-hi"));
  }, [view, loaded, exporting, showToast]);

  // Enllaços [[…]]: un clic hi porta; l'índex de la biblioteca diu quins existeixen.
  const linkIdx = useStore((s) => s.links);
  useEffect(() => {
    const h = (e: Event) => void useStore.getState().followLink((e as CustomEvent<{ target: string }>).detail.target);
    window.addEventListener("inkfold:follow-link", h);
    return () => window.removeEventListener("inkfold:follow-link", h);
  }, []);
  useEffect(() => {
    if (!editor) return;
    setLinkResolver(editor, linkIdx ? (t) => linkIdx.resolve(t, pathRef.current ?? undefined) : null);
  }, [editor, linkIdx, loaded]);
  const linkOpts = useMemo<LinkOpt[]>(() => {
    if (!linkQ) return [];
    const q = foldName(linkQ.query);
    const all = linkIdx?.docs ?? [];
    const cur = pathRef.current;
    const recent = useStore.getState().recentDocs;
    // El nom curt si és únic; si n'hi ha dos d'iguals, la ruta.
    const dupe = new Map<string, number>();
    for (const d of all) dupe.set(foldName(d.name), (dupe.get(foldName(d.name)) ?? 0) + 1);
    const scored = all
      .filter((d) => d.path !== cur)
      .map((d) => {
        const names = [d.title, d.name, ...d.aliases].map(foldName);
        const score = !q ? (recent.includes(d.path) ? 10 - recent.indexOf(d.path) : 0) : names.some((n) => n.startsWith(q)) ? 20 : names.some((n) => n.includes(q)) ? 10 : -1;
        return { d, score };
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score || a.d.title.localeCompare(b.d.title, "ca"))
      .slice(0, 8)
      .map(({ d }): LinkOpt => ({ target: (dupe.get(foldName(d.name)) ?? 0) > 1 ? d.path.replace(/\.md$/i, "") : d.name, title: d.title, path: d.path }));
    const exact = linkQ.query.trim() && all.some((d) => foldName(d.name) === q || foldName(d.title) === q);
    if (linkQ.query.trim() && !exact) scored.push({ target: linkQ.query.trim(), title: linkQ.query.trim(), path: null });
    return scored;
  }, [linkQ, linkIdx]);
  linkOptsRef.current = linkOpts;

  // Corrector mentre escrius: s'activa a la pestanya Format; un clic a una paraula subratllada en mostra les propostes.
  // El cursor és (o era, abans d'anar al panell) al títol: la pestanya Format en mostra el color.
  const [titleActive, setTitleActive] = useState(false);
  useEffect(() => {
    if (!editor) return;
    const off = () => setTitleActive(false);
    editor.on("focus", off);
    return () => void editor.off("focus", off);
  }, [editor]);
  const spell = useStore((s) => s.spell);
  const [spellPop, setSpellPop] = useState<{ hit: SpellHit; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const apply = () => {
      // Amb el corrector propi, el del sistema es desactiva (si no, hi hauria dos subratllats).
      (editor.view.dom as HTMLElement).spellcheck = !spell.on;
      let warned = false;
      setSpellcheck(editor, {
        on: spell.on,
        lang: spell.lang,
        onError: (e) => {
          if (warned) return;
          warned = true;
          showToast(e.message, undefined, undefined, e.kind !== "rate");
        },
      });
    };
    // L'editor encara no és a la pàgina (passa amb la biblioteca buida): s'espera que hi sigui.
    if (editor.isInitialized) apply();
    else {
      editor.on("create", apply);
      return () => void editor.off("create", apply);
    }
  }, [editor, spell, loaded, showToast]);
  useEffect(() => {
    const h = (e: Event) => setSpellPop((e as CustomEvent<{ hit: SpellHit; x: number; y: number }>).detail);
    window.addEventListener("inkfold:spell", h);
    return () => window.removeEventListener("inkfold:spell", h);
  }, []);
  const fixSpell = (value: string | null) => {
    const p = spellPop;
    setSpellPop(null);
    if (!editor || !p) return;
    const { from, to } = p.hit;
    if (value == null) {
      ignoreWord(editor.state.doc.textBetween(from, to));
      refreshSpellcheck(editor);
      return;
    }
    editor.chain().focus().insertContentAt({ from, to }, value).run();
  };

  // La paleta d'ordres i l'inspector actuen sobre aquest editor.
  useEffect(() => {
    useStore.setState({ editor: editor ?? null });
    return () => useStore.setState({ editor: null });
  }, [editor]);

  /* ---------- Vista de pàgina ---------- */
  const cfg = useMemo(() => readPage(front.page), [front.page]);
  const refs = useMemo(() => readRefs(front.references), [front.references]);
  useEffect(() => {
    setCiteData(editor, refs, cfg.cite);
    requestPaginate.current();
  }, [editor, refs, cfg.cite]);
  const cfgRef = useRef<PageCfg>(cfg);
  cfgRef.current = cfg;

  const removeBreak = useCallback(
    (pos: number) => {
      if (!editor) return;
      const node = editor.state.doc.nodeAt(pos);
      if (node?.type.name !== "pageBreak") return;
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.delete(pos, pos + node.nodeSize);
          return true;
        })
        .run();
      showToast(t("Salt de pàgina eliminat"), t("Desfés"), () => editor.commands.undo());
    },
    [editor, showToast],
  );

  /** Mesura els blocs i hi posa els espais entre fulls. Torna el repartiment en pàgines. */
  const paginate = useCallback((): Layout | null => {
    if (!editor || editor.isDestroyed || viewRef.current !== "page") return null;
    const origin = scrollRef.current?.querySelector<HTMLElement>(".pages");
    if (!origin) return null;
    const box = pageBox(cfgRef.current);
    // Escala del zoom a partir de l'amplada exacta del full (offsetWidth arrodoneix i desquadraria les mesures).
    const scale = origin.getBoundingClientRect().width / box.W || 1;
    // Els talls antics dins dels paràgrafs en canvien les línies: es mesura sempre sense ells.
    const pmDom = editor.view.dom as HTMLElement;
    const oldCuts = [...pmDom.querySelectorAll<HTMLElement>(".pg-split")];
    const oldRows = [...pmDom.querySelectorAll<HTMLElement>(".pg-rowcut")];
    oldCuts.forEach((c) => (c.style.display = "none"));
    oldRows.forEach((c) => c.classList.remove("pg-rowcut"));
    // Columnes: es mesura sense els desplaçaments (una sola columna, una franja rere l'altra).
    pmDom.classList.add("pg-measure");
    try {
      return paginateMeasured(origin, box, scale);
    } finally {
      pmDom.classList.remove("pg-measure");
      oldCuts.forEach((c) => (c.style.display = ""));
      oldRows.forEach((c) => c.classList.add("pg-rowcut"));
    }
  }, [editor, removeBreak]);

  const paginateMeasured = useCallback((origin: HTMLElement, box: ReturnType<typeof pageBox>, scale: number): Layout | null => {
    if (!editor) return null;
    const r = measureBlocks(editor, origin, scale);
    if (!r) return null;
    // L'espai que ocupa el títol: on comença el primer bloc respecte del marge superior.
    const titleH = r.tops.length ? r.tops[0] - box.m.t : (titleBoxRef.current?.getBoundingClientRect().height ?? 0);
    // Notes al peu: se'n mesura l'alçada i cada una s'associa a la línia del bloc on hi ha la crida.
    const notes = footnotesOf(editor.state.doc);
    let noteSep = 0;
    if (notes.length) {
      const m = measureNotes(origin, notes.map((n) => n.text), box.colW, scale);
      noteSep = m.sep;
      const kids = (editor.view.dom as HTMLElement).children;
      r.positions.forEach((pos, i) => {
        const node = editor.state.doc.nodeAt(pos);
        if (!node) return;
        const mine = notes.map((n, k) => (n.pos > pos && n.pos < pos + node.nodeSize ? k : -1)).filter((k) => k >= 0);
        if (!mine.length) return;
        const el = kids[domIndexOf(editor, pos)] as HTMLElement | undefined;
        const top = el?.getBoundingClientRect().top ?? 0;
        const b = r.blocks[i];
        b.notes = mine.map((k) => {
          const d = editor.view.nodeDOM(notes[k].pos) as HTMLElement | null;
          const y = d ? (d.getBoundingClientRect().bottom - top) / scale : 0;
          let line = b.lines ? b.lines.findIndex((l) => l >= y - 1) : -1;
          if (b.lines && line < 0) line = b.lines.length - 1;
          return { id: k, line, h: m.hs[k] };
        });
      });
    }
    const cols = box.cols;
    const layout = layoutBlocks(r.blocks, box.contentH, titleH, noteSep, cols);
    /** On comença l'espai d'escriptura d'una franja (amb columnes, les del primer full tenen el títol a sobre). */
    const slotTop = (s: number) => s * (box.H + GAP) + box.m.t + (s > 0 && s < cols ? titleH : 0);
    const perPage: PageNote[][] = Array.from({ length: layout.pages }, () => []);
    notes.forEach((n, k) => perPage[layout.notePage[k] ?? 0]?.push({ n: k + 1, text: n.text, pos: n.pos }));
    setPageNotes((old) => (JSON.stringify(old) === JSON.stringify(perPage) ? old : perPage));
    // Cada espai es calcula sobre la posició real del bloc, perquè quedi just al marge del seu full
    // encara que les mides tinguin decimals.
    const planned = new Map(spacersFor(layout, box, r.blocks).map((x) => [x.index, x]));
    const sp: Spacer[] = [];
    const cuts: { index: number; page: number; pos: number; inner?: number }[] = [];
    const listCuts: { pos: number; k: number; height: number; dx?: number; dy?: number }[] = [];
    const heads: Ghost[] = [];
    let shift = 0;
    r.blocks.forEach((b, i) => {
      const x = planned.get(i);
      let blockTop = r.tops[i] + shift;
      if (x) {
        const target = slotTop(layout.pageOf[i]);
        const height = Math.max(0, target - blockTop);
        sp.push({ pos: r.positions[i], height, manual: x.manual, breakPos: x.manual ? r.positions[i - 1] : null });
        blockTop += height;
        shift += height - r.oldSpacer[i];
      } else shift -= r.oldSpacer[i];
      // Talls dins del bloc: la línia (o l'element) que passa de full comença just al marge superior.
      let added = 0;
      for (const c of layout.splits) {
        if (c.index !== i || !b.lines) continue;
        const a = r.anchors[i]?.[c.line];
        if (!a) continue;
        if ("inner" in a) {
          // Índex o bibliografia: l'espai va dins del bloc, abans de l'element que passa de full.
          const lineTop = blockTop + b.lines[c.line - 1] + added;
          const height = Math.max(0, slotTop(c.page) - lineTop);
          const d0 = slotShift(box, layout.pageOf[i]);
          const d1 = slotShift(box, c.page);
          listCuts.push({ pos: r.positions[i], k: a.inner, height, dx: d1.dx - d0.dx, dy: d1.dy - d0.dy });
          cuts.push({ index: i, page: c.page, pos: r.positions[i], inner: a.inner });
          added += height;
          continue;
        }
        const pos = "pos" in a ? a.pos : editor.view.posAtCoords({ left: a.x + 1, top: a.y })?.pos;
        const node = editor.state.doc.nodeAt(r.positions[i]);
        if (pos == null || !node || pos <= r.positions[i] || pos >= r.positions[i] + node.nodeSize) continue;
        const lineTop = blockTop + b.lines[c.line - 1] + added;
        const target = slotTop(c.page);
        const isRow = "row" in a && !!a.row;
        const head = isRow ? (b.repeatHead ?? 0) : 0;
        const height = Math.max(0, target + head - lineTop);
        sp.push({ pos, height, manual: false, breakPos: null, inline: !("pos" in a), inList: "pos" in a && !isRow, row: isRow });
        if (isRow && head) {
          // Capçalera repetida a dalt del full: una còpia que no s'edita.
          const wrap = (editor.view.dom as HTMLElement).children[domIndexOf(editor, r.positions[i])] as HTMLElement | undefined;
          const tbl = wrap?.querySelector("table");
          const first = tbl?.querySelector("tr");
          if (tbl && first) {
            const rr = tbl.getBoundingClientRect();
            const o = origin.getBoundingClientRect();
            const t = tbl.cloneNode(false) as HTMLElement;
            const cg = tbl.querySelector("colgroup");
            if (cg) t.appendChild(cg.cloneNode(true));
            const tb = document.createElement("tbody");
            tb.appendChild(first.cloneNode(true));
            t.appendChild(tb);
            const d = slotShift(box, c.page);
            heads.push({ top: target + d.dy, left: (rr.left - o.left) / scale - slotShift(box, layout.pageOf[i]).dx + d.dx, width: rr.width / scale, html: t.outerHTML });
          }
        }
        cuts.push({ index: i, page: c.page, pos });
        added += height;
      }
      shift += added - r.oldSplit[i];
    });
    // Columnes de diari: cada bloc (i cada tros d'un bloc partit) es desplaça fins a la seva columna.
    const shifts: Shift[] = [];
    if (cols > 1) {
      const doc = editor.state.doc;
      r.blocks.forEach((b, i) => {
        if (b.brk) return;
        const pos = r.positions[i];
        const node = doc.nodeAt(pos);
        if (!node) return;
        const s0 = layout.pageOf[i];
        const d0 = slotShift(box, s0);
        if (d0.dx || d0.dy) shifts.push({ from: pos, to: pos + node.nodeSize, dx: d0.dx, dy: d0.dy, kind: "node" });
        const mine = cuts.filter((c) => c.index === i && c.inner == null).sort((a, b2) => a.pos - b2.pos);
        mine.forEach((c, k) => {
          const end = k + 1 < mine.length ? mine[k + 1].pos : pos + node.nodeSize - 1;
          const d = slotShift(box, c.page);
          const dx = d.dx - d0.dx;
          const dy = d.dy - d0.dy;
          if (!dx && !dy) return;
          if (node.type.name === "paragraph") shifts.push({ from: c.pos, to: end, dx, dy, kind: "inline" });
          else if (node.type.name === "table") {
            // Les files que passen de columna: es desplacen les cel·les.
            node.forEach((row, off) => {
              const rp = pos + 1 + off;
              if (rp < c.pos || rp >= end) return;
              row.forEach((cell, coff) => shifts.push({ from: rp + 1 + coff, to: rp + 1 + coff + cell.nodeSize, dx, dy, kind: "node" }));
            });
          } else
            node.forEach((li, off) => {
              const lp = pos + 1 + off;
              if (lp >= c.pos && lp < end) shifts.push({ from: lp, to: lp + li.nodeSize, dx, dy, kind: "node" });
            });
        });
      });
    }
    cutsRef.current = cuts;
    setGhosts((g) => (JSON.stringify(g) === JSON.stringify(heads) ? g : heads));
    if (import.meta.env.DEV) (window as unknown as { __inkfoldPaging: unknown }).__inkfoldPaging = { layout, r, sp, box };
    setSpacers(editor, sp, removeBreak, shifts);
    setListCuts(listCuts);
    const toPage = (s: number) => Math.floor(s / cols);
    const pageLayout = cols > 1 ? { ...layout, pageOf: layout.pageOf.map(toPage), pages: Math.ceil(layout.pages / cols) } : layout;
    setTocPages(pageLayout.pageOf);
    layoutRef.current = pageLayout;
    setPages(pageLayout.pages);
    titleHRef.current = titleH;
    return layout;
  }, [editor, removeBreak]);

  useEffect(() => {
    let raf = 0;
    requestPaginate.current = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => void paginate());
    };
    return () => cancelAnimationFrame(raf);
  }, [paginate]);

  // Torna a paginar quan canvien la vista, els estils o el document; a Flux, treu els espais.
  useEffect(() => {
    if (!editor) return;
    if (view === "page") requestPaginate.current();
    else {
      resetSpacerCache();
      setSpacers(editor, [], removeBreak);
      setTocPages(null);
      setListCuts([]);
    }
  }, [view, cfg, loaded, editor, removeBreak]);

  // Les tipografies arriben tard la primera vegada: quan carreguen, les alçades canvien.
  useEffect(() => {
    const f = document.fonts;
    if (!f) return;
    const h = () => requestPaginate.current();
    f.addEventListener("loadingdone", h);
    void f.ready.then(h);
    return () => f.removeEventListener("loadingdone", h);
  }, []);

  // Zoom «ajusta a l'amplada».
  const box = pageBox(cfg);
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc || view !== "page") return;
    const upd = () => setFitZ(Math.max(0.3, Math.min(1, (sc.clientWidth - 48) / box.W)));
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(sc);
    return () => ro.disconnect();
  }, [view, box.W, loaded, panel]);
  const z = Math.round((zoom === "fit" ? fitZ : zoom) * 100) / 100;

  /* ---------- Exportació ---------- */
  /** Els fulls del document tal com sortiran (mateix motor que la pantalla). Cal que la vista Pàgina estigui activa. */
  const exportSource = (o: { draft: boolean; headers: boolean }): { src: PageSource; root: HTMLElement } | null => {
    const path = pathRef.current;
    if (!editor || !path) return null;
    const layout = paginate();
    if (!layout) return null;
    const title = (frontRef.current.title || titleFromPath(path)).trim() || t("Sense títol");
    const dom = editor.view.dom as HTMLElement;
    const els = [...dom.children].filter((c) => !c.classList.contains("pg-spacer") && !c.classList.contains("ProseMirror-gapcursor")) as HTMLElement[];
    const blocks: (HTMLElement | null)[] = [];
    editor.state.doc.forEach((n, _o, i) => blocks.push(n.type.name === "pageBreak" || n.type.name === "freeBox" ? null : els[i]));
    const boxes = freeBoxes(editor).map((b) => (b.src ? { ...b, data: cachedAsset(b.src) } : b));
    const cols = pageBox(cfgRef.current).cols;
    // Amb columnes, `layout` compta franges (columnes): n'hi ha `cols` per full.
    const sheets = Math.max(Math.ceil(layout.pages / cols), ...boxes.map((b) => b.page)) * cols;
    const cuts = cutsRef.current.flatMap((c) => {
      if (c.inner == null) return [{ index: c.index, page: c.page, at: editor.view.domAtPos(c.pos) }];
      // Dins d'un bloc generat: just abans de l'element (li) que comença el full.
      const li = els[c.index]?.querySelectorAll("li")[c.inner];
      if (!li?.parentNode) return [];
      return [{ index: c.index, page: c.page, at: { node: li.parentNode, offset: [...li.parentNode.childNodes].indexOf(li) } }];
    });
    const notes = footnotesOf(editor.state.doc).map((n, k) => ({ page: layout.notePage[k] ?? 0, n: k + 1, text: n.text }));
    const src: PageSource = { cfg: cfgRef.current, title, blocks, layout: { ...layout, pages: sheets }, draft: o.draft, showHeaders: o.headers, boxes, cuts, notes, titleH: titleHRef.current };
    // Es construeixen ara, abans que la vista torni a Flux en tancar el diàleg.
    return { src, root: buildPages(src) };
  };

  /** Vista prèvia per al diàleg: espera que la vista Pàgina estigui pintada i torna els fulls. */
  const exportPreview = async () => {
    await frames(3);
    await document.fonts?.ready;
    await frames(1);
    const r = exportSource({ draft: false, headers: true });
    return r ? { root: r.root, pages: r.src.layout.pages / pageBox(r.src.cfg).cols } : null;
  };

  const doExport = async (o: ExportOpts) => {
    const path = pathRef.current;
    if (!editor || !path) return;
    await useStore.getState().flush();
    const title = (frontRef.current.title || titleFromPath(path)).trim() || t("Sense títol");
    const safe = title.replace(/[\\/:*?"<>|]/g, "-");
    try {
      if (o.format === "md") {
        setExporting(false);
        const dest = await api.pickSave(t("Exporta a Markdown"), `${safe}.md`, "md", "Markdown");
        if (!dest) return;
        await api.exportFile(dest, serializeDoc(frontRef.current, docMarkdown(editor)));
        showToast(t("Exportat a Markdown"));
        return;
      }
      if (o.format === "docx") {
        setExporting(false);
        const dest = await api.pickSave(t("Exporta a Word"), `${safe}.docx`, "docx", t("Document de Word"));
        if (!dest) return;
        // La biblioteca de Word és gran: es carrega només quan cal.
        const { buildDocx } = await import("../lib/docx");
        const data = await buildDocx({
          doc: editor.state.doc,
          cfg: cfgRef.current,
          title,
          headers: o.headers,
          pageOf: layoutRef.current?.pageOf ?? null,
          resolve: resolveAsset,
        });
        await api.exportBinary(dest, data);
        showToast(t("Exportat a Word. Si Word et pregunta si vols actualitzar els camps, digues que sí: així l'índex queda amb les pàgines de Word."));
        return;
      }
      await document.fonts?.ready;
      const built = exportSource(o);
      setExporting(false);
      if (!built) throw new Error(t("No s'ha pogut preparar la vista de pàgina"));
      const n = built.src.layout.pages / pageBox(built.src.cfg).cols;
      const what = n === 1 ? t("{n} pàgina {size}", { n, size: built.src.cfg.size }) : t("{n} pàgines {size}", { n, size: built.src.cfg.size });
      if (o.format === "pdf") {
        mountForPrint(built.src, built.root);
        await frames(2);
        if (/Mac/i.test(navigator.userAgent)) await api.printPage();
        else window.print();
        showToast(t("PDF preparat: {what}. Al diàleg, tria «Desa com a PDF».", { what }));
      } else {
        const html = await exportHtml(built.src, PAGE_CSS, built.root);
        const dest = await api.pickSave(t("Exporta a HTML"), `${safe}.html`, "html", t("Pàgina web"));
        if (!dest) return;
        await api.exportFile(dest, html);
        showToast(t("Exportat a HTML: {what}", { what }));
      }
    } catch (e) {
      fail(e);
    }
  };

  // En obrir l'exportació es passa a la vista Pàgina (el que veus és el que sortirà) i, en tancar-la, es torna a la vista d'abans.
  const viewBeforeExport = useRef<"flow" | "page" | null>(null);
  useEffect(() => {
    if (exporting && viewRef.current !== "page") {
      viewBeforeExport.current = viewRef.current;
      setView("page");
    } else if (!exporting && viewBeforeExport.current) {
      setView(viewBeforeExport.current);
      viewBeforeExport.current = null;
    }
  }, [exporting, setView]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p" && pathRef.current) {
        e.preventDefault();
        setExporting(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ---------- Desat ---------- */
  const keyOf = useCallback((f: Front, md: string) => serializeDoc(f, md), []);

  /** Versions automàtiques: el document tal com era en obrir-lo (es desa al primer canvi) i un cop cada deu minuts. */
  const openedSrc = useRef<string | null>(null);
  const lastAuto = useRef(0);
  const [versionSeq, setVersionSeq] = useState(0);
  const autoVersion = (path: string, content: string) =>
    void api
      .saveVersion(path, content, "", localStamp())
      .then((v) => v && setVersionSeq((n) => n + 1))
      .catch(() => {
        /* l'historial no ha de fer fallar mai el desat */
      });

  const doSave = useCallback(async () => {
    const path = pathRef.current;
    if (!editor || !path) return;
    clearTimeout(timer.current);
    const md = docMarkdown(editor);
    const key = keyOf(frontRef.current, md);
    if (key === lastKey.current) {
      dirty.current = false;
      setSave("saved");
      return;
    }
    setSave("saving");
    try {
      const f = { ...frontRef.current, updated: nowIso() };
      if (openedSrc.current != null) {
        autoVersion(path, openedSrc.current);
        openedSrc.current = null;
        lastAuto.current = Date.now();
      }
      const out = serializeDoc(f, md);
      await api.write(path, out);
      // Els backlinks i el graf es posen al dia (amb una mica de retard: s'escriu sovint).
      useStore.getState().refreshLinks();
      if (Date.now() - lastAuto.current > 10 * 60 * 1000) {
        autoVersion(path, out);
        lastAuto.current = Date.now();
      }
      frontRef.current = f;
      lastKey.current = keyOf(f, md);
      dirty.current = false;
      setSave("saved");
    } catch (e) {
      setSave("error");
      useStore.getState().showToast(t("No s'ha pogut desar: {error}. Els canvis continuen aquí.", { error: errMsg(e) }), t("Torna-ho a provar"), () => void doSaveRef.current(), true);
    }
  }, [editor, fail, keyOf]);

  const doSaveRef = useRef(doSave);
  doSaveRef.current = doSave;

  const schedule = () => {
    if (!pathRef.current) return;
    dirty.current = true;
    setSave("dirty");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void doSave(), 600);
  };

  // L'store crida aquesta funció abans de canviar de document, moure o cercar.
  useEffect(() => {
    useStore.setState({
      flush: async () => {
        if (dirty.current) await doSave();
      },
      editorDirty: () => dirty.current,
    });
  }, [doSave]);

  // Desa abans de tancar la finestra.
  useEffect(() => {
    const h = () => {
      if (dirty.current) void doSave();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [doSave]);

  /* ---------- Càrrega ---------- */
  useEffect(() => {
    if (!editor) return;
    if (current && skipLoad.current === current) {
      skipLoad.current = null;
      pathRef.current = current;
      // Reanomenat: mateixa carpeta, però les imatges es llegeixen a partir del nom nou.
      setAssetResolver(current, (src) => api.readAsset(current, src));
      return;
    }
    let alive = true;
    pathRef.current = null;
    setLoaded(null);
    setSlash(null);
    resetSpacerCache();
    if (!current) {
      loadContent(editor, "", false);
      setFront({});
      return;
    }
    api
      .read(current)
      .then((src) => {
        if (!alive) return;
        openedSrc.current = src;
        lastAuto.current = Date.now();
        const d = parseDoc(src);
        const f: Front = { ...d.front, title: d.front.title ?? titleFromPath(current) };
        // Les imatges es llegeixen relatives a aquest document.
        setAssetResolver(current, (src) => api.readAsset(current, src));
        // Les cites es dibuixen amb les fonts i l'estil del document: cal tenir-los abans del contingut.
        setCiteData(null, readRefs(d.front.references), readPage(d.front.page).cite);
        // Abans de canviar el contingut, el cursor va al principi: si es quedés en una posició del document
        // anterior que ara no és dins d'un paràgraf, ProseMirror avisaria («TextSelection endpoint…»).
        editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)).setMeta("addToHistory", false));
        loadContent(editor, prepareFootnotes(d.body));
        // El cursor, a la primera línia de text (no seleccionant un índex o una bibliografia del principi o del final).
        let firstText = -1;
        editor.state.doc.descendants((n, pos) => {
          if (firstText < 0 && n.isTextblock) firstText = pos + 1;
          return firstText < 0;
        });
        if (firstText > 0) editor.commands.setTextSelection(firstText);
        frontRef.current = f;
        setFront(f);
        // Clau normalitzada: no reescrivim el fitxer fins que hi hagi un canvi real.
        lastKey.current = keyOf(f, docMarkdown(editor));
        dirty.current = false;
        pathRef.current = current;
        setSave("saved");
        setWords(countWords(editor.getText()));
        setLoaded(current);
        scrollRef.current?.scrollTo({ top: 0 });
      })
      .catch((e) => alive && fail(e));
    return () => {
      alive = false;
    };
  }, [current, reloadSeq, editor, fail, keyOf]);

  // Canvis externs al fitxer obert.
  useEffect(() => {
    let un: (() => void) | undefined;
    void api
      .onVaultChanged((paths) => {
        const s = useStore.getState();
        void s.refreshTree();
        void s.refreshNotes();
        const p = pathRef.current;
        if (!p || !(paths.includes(p) || paths.includes(""))) return;
        if (dirty.current) {
          s.showToast(t("Aquest document ha canviat fora de Quire Notes"), t("Recarrega"), () => {
            dirty.current = false;
            useStore.setState({ reloadSeq: useStore.getState().reloadSeq + 1 });
          });
        } else {
          useStore.setState({ reloadSeq: s.reloadSeq + 1 });
        }
      })
      .then((u) => (un = u));
    return () => un?.();
  }, []);

  useEffect(() => {
    if (focusTitleSeq && loaded) {
      titleRef.current?.focus();
      titleRef.current?.select();
    }
  }, [focusTitleSeq, loaded]);

  useLayoutEffect(() => {
    const t = titleRef.current;
    if (t) {
      t.style.height = "auto";
      t.style.height = t.scrollHeight + "px";
    }
    requestPaginate.current();
  }, [front.title, loaded, view, cfg]);

  /* ---------- Salt a una coincidència de la cerca ---------- */
  useEffect(() => {
    if (!editor || !jump || jump.path !== loaded) return;
    const r = locate(editor, jump);
    if (!r) return;
    editor.chain().setTextSelection(r).run();
    editor.view.dispatch(editor.state.tr.setMeta(flashKey, r));
    const sc = scrollRef.current;
    if (sc) {
      const c = editor.view.coordsAtPos(r.from);
      const b = sc.getBoundingClientRect();
      sc.scrollTop += c.top - b.top - b.height / 3;
    }
    const t = setTimeout(() => editor.view.dispatch(editor.state.tr.setMeta(flashKey, null)), 2300);
    return () => clearTimeout(t);
  }, [jump, loaded, editor]);

  /* ---------- Títol i propietats ---------- */
  const setF = (patch: Partial<Front>) => {
    const f = { ...frontRef.current, ...patch };
    frontRef.current = f;
    setFront(f);
    schedule();
  };

  const commitTitle = async () => {
    const p = pathRef.current;
    const t = (frontRef.current.title || "").trim();
    if (!p || !t || titleFromPath(p) === t) return;
    try {
      await doSave();
      const np = await api.rename(p, t);
      if (np !== p) {
        skipLoad.current = np;
        pathRef.current = np;
        useStore.setState({ current: np });
        await useStore.getState().refreshTree();
      }
    } catch (e) {
      fail(e);
    }
  };

  if (!current) {
    return (
      <div className="main">
        <div className="empty" style={{ margin: "auto" }}>
          <b>{t("Cap document obert")}</b>
          {t("Tria'n un a la barra lateral o crea'n un de nou amb ⌘N.")}
        </div>
      </div>
    );
  }

  const folder = folderOf(current);
  const status = String(front.status || "idea");
  const tags = Array.isArray(front.tags) ? front.tags.map(String) : [];
  const items = slash ? filterItems(slash.query, slash.size, slash.inline) : [];

  const paged = view === "page";
  const maxFreePage = editor ? Math.max(0, ...freeBoxes(editor).map((b) => b.page)) : 0;
  // Una nota lliure ancorada a un full posterior manté aquell full encara que el text sigui més curt.
  const sheets = Math.max(pages, maxFreePage);
  const totalH = sheets * box.H + (sheets - 1) * GAP;
  const title = front.title || titleFromPath(current);

  /** Doble clic a un espai buit del full (marges inclosos): hi crea una nota lliure. */
  function onSheetDoubleClick(e: React.MouseEvent) {
    if (!editor) return;
    const t = e.target as HTMLElement;
    if (t.closest(".freebox, textarea, input, button")) return;
    const pm = editor.view.dom as HTMLElement;
    if (pm.contains(t)) {
      // Dins del text: el doble clic selecciona paraules com sempre, excepte als espais entre fulls.
      let top: HTMLElement | null = t;
      while (top && top.parentElement !== pm) top = top.parentElement;
      if (!top || !top.classList.contains("pg-spacer")) return;
    }
    const pagesEl = scrollRef.current?.querySelector<HTMLElement>(".pages");
    if (!pagesEl) return;
    const hit = pointToPage(e.clientX, e.clientY, pagesEl, box, sheets);
    if (!hit) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    // El cursor queda just on has clicat: la primera línia comença una mica per sobre del punter.
    const lineMm = (cfg.pt * cfg.lh * 0.3528) / 2;
    setFocusFree(addFree(editor, hit.page, hit.x, Math.max(0, hit.y - lineMm), box.W / MM));
  }

  const titleField = (
    <textarea
      ref={titleRef}
      className={paged ? "ptitle" : "doc-title"}
      onFocus={() => setTitleActive(true)}
      aria-label={t("Títol del document")}
      rows={1}
      value={front.title ?? ""}
      placeholder={t("Sense títol")}
      spellCheck={false}
      onChange={(e) => setF({ title: e.target.value.replace(/\n/g, " ") })}
      onBlur={commitTitle}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          editor?.commands.focus("start");
        }
      }}
    />
  );

  return (
    <main id="text" tabIndex={-1} className={`main ${panel ? "with-ctx" : ""}`}>
      <div className="topbar">
        <div className="crumbs">
          {folder.split("/").filter(Boolean).map((p, i) => (
            <span key={i}>
              {p}{" "}
              <span className="sep" aria-hidden="true">
                /
              </span>
            </span>
          ))}
          <b>{title}</b>
        </div>
        <span className={`saved ${save === "saving" || save === "dirty" ? "busy" : ""} ${save === "error" ? "error" : ""}`} role="status" aria-live="polite">
          <i />
          {save === "saved" ? t("Desat al disc") : save === "error" ? t("Error en desar") : t("Desant…")}
        </span>
        <div className="vseg" role="group" aria-label={t("Vista")}>
          <button className={!paged ? "on" : ""} aria-pressed={!paged} title={t("Escriptura contínua, sense pàgines")} onClick={() => setView("flow")}>
            {t("Flux")}
          </button>
          <button className={paged ? "on" : ""} aria-pressed={paged} title={t("Vista de pàgina, tal com sortirà al PDF")} onClick={() => setView("page")}>
            {t("Pàgina")}
          </button>
        </div>
        <button className="tbtn" title={t("Exporta a PDF, HTML o Markdown (⌘P)")} aria-label={t("Exporta a PDF, HTML o Markdown (⌘P)")} onClick={() => setExporting(true)}>
          <Icon name="download" />
          <span className="lbl">{t("Exporta")}</span>
        </button>
        <button className={`tbtn ico ${panel ? "on" : ""}`} title={t("Panell de format i pàgina (⌘⌥I)")} aria-label={t("Panell de format i pàgina")} aria-pressed={panel} onClick={() => setInspector(panel ? null : "format")}>
          <Icon name="inspector" />
        </button>
        <div className="more-wrap">
          <button ref={moreBtn} className={`tbtn ico ${moreOpen ? "on" : ""}`} title={t("Més opcions")} aria-label={t("Més opcions")} aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
            <Icon name="more" />
          </button>
          {moreOpen && (
            <>
              <div className="menu-catch" onClick={() => setMoreOpen(false)} />
              <div
                className="dropmenu"
                role="menu"
                aria-label={t("Més opcions")}
                ref={moreMenu}
                onClick={() => setMoreOpen(false)}
                onKeyDown={(e) => {
                  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
                  const i = items.indexOf(document.activeElement as HTMLElement);
                  const go = (j: number) => {
                    e.preventDefault();
                    items[(j + items.length) % items.length]?.focus();
                  };
                  if (e.key === "ArrowDown") go(i + 1);
                  else if (e.key === "ArrowUp") go(i - 1);
                  else if (e.key === "Home") go(0);
                  else if (e.key === "End") go(items.length - 1);
                  else if (e.key === "Escape" || e.key === "Tab") {
                    if (e.key === "Escape") e.preventDefault();
                    setMoreOpen(false);
                    moreBtn.current?.focus();
                  }
                }}
              >
                <div className="dm-info">
                  {words === 1 ? t("{n} paraula", { n: words.toLocaleString(locale()) }) : t("{n} paraules", { n: words.toLocaleString(locale()) })} · {t("{n} min de lectura", { n: Math.max(1, Math.round(words / 200)) })}
                  {paged && ` · ${sheets === 1 ? t("{n} pàgina", { n: sheets }) : t("{n} pàgines", { n: sheets })}`}
                </div>
                <button role="menuitem" tabIndex={-1} onClick={() => useStore.setState({ focus: !focus })}>
                  <Icon name="focus" />
                  {focus ? t("Surt del mode enfocament") : t("Mode enfocament")}
                  <span className="kbd">⌘.</span>
                </button>
                <button role="menuitem" tabIndex={-1} onClick={() => useStore.setState({ shortcuts: true })}>
                  <Icon name="keyboard" />
                  {t("Dreceres de teclat")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <Ribbon editor={editor} />
      <div className="mbody">
        <div className={paged ? "pcol" : "scroll-col"}>
        <div className={paged ? "pview" : "scroll"} ref={scrollRef}>
          <div className={paged ? "pages-outer" : "page"} style={paged ? { width: box.W * z, height: totalH * z } : undefined} onDoubleClick={paged ? onSheetDoubleClick : undefined}>
            <div
              className={paged ? `pages pflow-root ${cfg.hnum ? "hnum" : ""}` : "flow-inner"}
              style={paged ? { width: box.W, height: totalH, transform: `scale(${z})`, ...(box.cols > 1 ? { overflow: "clip" } : null), ...(pageVars(cfg) as React.CSSProperties) } : undefined}
            >
              {paged &&
                Array.from({ length: sheets }, (_, i) => {
                  const h = headerText(cfg, i, sheets, title);
                  const f = footerText(cfg, i, sheets, title);
                  return (
                    <div key={i} className="pg sheet" style={{ top: i * (box.H + GAP), width: box.W, height: box.H }} aria-hidden="true">
                      {(h || !(cfg.firstNoHeader && i === 0)) && (
                        <div className={`pg-head pg-hf ${h ? "" : "empty"}`} style={{ top: box.m.t * 0.42, left: box.m.l, right: box.m.r }} title={t("Fes clic per editar la capçalera")} onMouseDown={(e) => e.preventDefault()} onClick={() => editHF("header")}>
                          <span>{h || t("Afegeix una capçalera")}</span>
                        </div>
                      )}
                      <div className={`pg-foot pg-hf ${f ? "" : "empty"}`} style={{ bottom: box.m.b * 0.38, left: box.m.l, right: box.m.r }} title={t("Fes clic per editar el peu de pàgina")} onMouseDown={(e) => e.preventDefault()} onClick={() => editHF("footer")}>
                        <span>{f || t("Afegeix un peu de pàgina")}</span>
                      </div>
                      {cfg.guides && <div className="pg-guide" style={{ top: box.m.t, left: box.m.l, right: box.m.r, bottom: box.m.b }} />}
                      {Array.from({ length: box.cols }, (_, c) => {
                        // Amb columnes, cada columna té les seves notes a sota.
                        const list = pageNotes[i * box.cols + c];
                        if (!list?.length) return null;
                        return (
                          <div key={c} className="pg-notes" style={{ left: box.m.l + c * (box.colW + box.cgap), width: box.colW, bottom: box.m.b }}>
                            {list.map((n) => (
                              <div key={n.n} className="pg-note">
                                <b>{n.n}</b>
                                <span>{n.text || "\u00a0"}</span>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              <div className={paged ? `pg-content pflow${box.cols > 1 ? " multicol" : ""}` : "flow-content"} style={paged ? { paddingTop: box.m.t, paddingLeft: box.m.l, paddingRight: box.W - box.m.l - box.colW, width: box.W } : undefined}>
                <div ref={titleBoxRef} className={paged ? "ptitle-box" : "title-box"} hidden={paged && !cfg.showTitle} style={paged && box.cols > 1 ? { width: box.contentW } : undefined}>
                  {titleField}
                </div>
                {!paged && (
            <div className="props">
              <span className="prop">
                <span className="k">{t("Estat")}</span>
                <button
                  className="pill"
                  title={t("Clic per canviar")} aria-label={t("Estat: {status}. Clic per canviar", { status: t(status) })}
                  onClick={() => {
                    const i = STATUSES.indexOf(status as (typeof STATUSES)[number]);
                    setF({ status: STATUSES[(i + 1) % STATUSES.length] });
                  }}
                >
                  <span className="d" style={{ background: `var(${statusColor(status)})` }} />
                  {t(status).charAt(0).toUpperCase() + t(status).slice(1)}
                </button>
              </span>
              <span className="prop">
                <span className="k">{t("Etiquetes")}</span>
                {tags.map((tg) => (
                  <span className="tag" key={tg}>
                    #{tg}
                    <button title={t("Treu #{tag}", { tag: tg })} aria-label={t("Treu #{tag}", { tag: tg })} onClick={() => setF({ tags: tags.filter((x) => x !== tg) })}>
                      ×
                    </button>
                  </span>
                ))}
                {tagInput == null ? (
                  <button className="tag-add" title={t("Afegeix etiqueta")} aria-label={t("Afegeix etiqueta")} onClick={() => setTagInput("")}>
                    <Icon name="plus" />
                  </button>
                ) : (
                  <input
                    className="tag-input"
                    autoFocus
                    value={tagInput}
                    placeholder={t("etiqueta")}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const v = tagInput.trim().replace(/^#/, "").replace(/\s+/g, "-");
                        if (v && !tags.includes(v)) setF({ tags: [...tags, v] });
                        setTagInput(null);
                      }
                      if (e.key === "Escape") setTagInput(null);
                    }}
                    onBlur={() => setTagInput(null)}
                  />
                )}
              </span>
              <span className="prop">
                <span className="k">{t("Carpeta")}</span>
                {folder || t("Arrel")}
              </span>
              {(() => {
                const extra = customProps(front).length;
                const back = loaded && linkIdx ? new Set(linkIdx.backlinks(loaded).map((e) => e.from)).size : 0;
                return (
                  <>
                    <button className="prop prop-more" title={t("Totes les propietats del document")} onClick={() => setInspector("props")}>
                      {extra ? (extra === 1 ? t("{n} propietat més", { n: extra }) : t("{n} propietats més", { n: extra })) : t("Propietats")}
                    </button>
                    {back > 0 && (
                      <button className="prop prop-more" title={t("Documents que enllacen aquest")} onClick={() => setInspector("links")}>
                        <Icon name="graph" /> {back === 1 ? t("{n} enllaç cap aquí", { n: back }) : t("{n} enllaços cap aquí", { n: back })}
                      </button>
                    )}
                  </>
                );
              })()}
            </div>
                )}
                <div className={paged ? "pm-wrap" : "prose"}>
                  <EditorContent editor={editor} />
                  {!paged && editor && <FlowNotes editor={editor} />}
                </div>
              </div>
              {paged &&
                ghosts.map((g, i) => (
                  <div key={i} className="ghost-head pflow" aria-hidden="true" style={{ top: g.top, left: g.left, width: g.width }} dangerouslySetInnerHTML={{ __html: g.html }} />
                ))}
              {paged && editor && <FreeLayer editor={editor} box={box} sheets={sheets} focusId={focusFree} onFocused={clearFocusFree} />}
            </div>
          </div>
        </div>
        {paged && (
          <div className="zoombar" role="group" aria-label={t("Zoom")}>
            <span className="zp">
              {sheets === 1 ? t("{n} pàgina", { n: sheets }) : t("{n} pàgines", { n: sheets })}
            </span>
            <button title={t("Allunya")} aria-label={t("Allunya")} onClick={() => setZoom(Math.max(0.3, z - 0.1))}>
              −
            </button>
            <span>{Math.round(z * 100)}%</span>
            <button title={t("Apropa")} aria-label={t("Apropa")} onClick={() => setZoom(Math.min(2, z + 0.1))}>
              +
            </button>
            <button className={zoom === "fit" ? "on" : ""} title={t("Ajusta a l'amplada")} aria-label={t("Ajusta a l'amplada")} onClick={() => setZoom("fit")}>
              {t("Ajusta")}
            </button>
          </div>
        )}
        </div>
        <Inspector
          editor={editor}
          front={front}
          onFront={setF}
          title={(front.title || "").trim() || t("Sense títol")}
          cfg={cfg}
          titleActive={titleActive}
          onPage={(c) => setF({ page: c })}
          versions={{
            path: loaded,
            seq: versionSeq,
            current: () => (editor ? serializeDoc(frontRef.current, docMarkdown(editor)) : ""),
            restore: async (content) => {
              const path = pathRef.current;
              if (!editor || !path) return;
              try {
                await useStore.getState().flush();
                await api.saveVersion(path, serializeDoc(frontRef.current, docMarkdown(editor)), t("Abans de restaurar"), localStamp());
                await api.write(path, content);
                dirty.current = false;
                useStore.setState({ reloadSeq: useStore.getState().reloadSeq + 1 });
                showToast(t("Versió restaurada. L'estat d'abans s'ha desat com a «{label}».", { label: t("Abans de restaurar") }));
              } catch (e) {
                fail(e);
              }
            },
          }}
        />
      </div>
      {exporting && <ExportDialog cfg={cfg} title={title} preview={exportPreview} onClose={() => {
            setExporting(false);
            requestAnimationFrame(() => editor?.commands.focus());
          }} onExport={(o) => void doExport(o)} />}

      {editor && (
        <BubbleMenu
          editor={editor}
          options={menus.sel.options}
          shouldShow={menus.sel.shouldShow}
        >
          {colorOpen ? (
            <div
              className="colorpop pset"
              role="dialog"
              aria-label={t("Color i ressaltat del text")}
              onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setColorOpen(false);
                  editor.commands.focus();
                }
              }}
            >
              <SelectionColors editor={editor} />
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setColorOpen(false);
                  editor.commands.focus();
                }}
              >
                {t("Fet")}
              </button>
            </div>
          ) : (
          <div className="seltool" role="toolbar" aria-label={t("Format del text seleccionat")} onMouseDown={(e) => linkEdit == null && e.preventDefault()}>
            {linkEdit == null ? (
              <>
                <button className={editor.isActive("bold") ? "on" : ""} title={t("Negreta ⌘B")} aria-label={t("Negreta ⌘B")} onClick={() => editor.chain().focus().toggleBold().run()}>
                  <b>B</b>
                </button>
                <button className={editor.isActive("italic") ? "on" : ""} title={t("Cursiva ⌘I")} aria-label={t("Cursiva ⌘I")} onClick={() => editor.chain().focus().toggleItalic().run()}>
                  <i style={{ fontFamily: "var(--f-text)" }}>I</i>
                </button>
                <button className={editor.isActive("strike") ? "on" : ""} title={t("Ratllat")} aria-label={t("Ratllat")} onClick={() => editor.chain().focus().toggleStrike().run()}>
                  <s>S</s>
                </button>
                <button className={editor.isActive("code") ? "on" : ""} title={t("Codi")} aria-label={t("Codi")} style={{ fontFamily: "var(--f-mono)", fontSize: 12 }} onClick={() => editor.chain().focus().toggleCode().run()}>
                  {"</>"}
                </button>
                <button
                  className={`colorbtn ${editor.isActive("textColor") || editor.isActive("highlight") ? "on" : ""}`}
                  title={t("Color del text i ressaltat")}
                  aria-label={t("Color del text i ressaltat")}
                  aria-haspopup="dialog"
                  onClick={() => setColorOpen(true)}
                >
                  <span className="cb-a" style={{ background: (editor.getAttributes("highlight").color as string) || undefined, color: editor.getAttributes("highlight").color ? "#2c2721" : undefined }}>
                    A
                  </span>
                  <span className="cb-bar" style={{ background: (editor.getAttributes("textColor").color as string) || "currentColor" }} />
                </button>
                <span className="vr" />
                {["h1", "h2", "h3", "ul", "ol", "quote"].map((id) => {
                  const it = itemById(id);
                  const on = activeBlock(editor) === id;
                  return (
                    <button key={id} className={on ? "on" : ""} title={it.label} aria-label={it.label} aria-pressed={on} onClick={() => it.run(editor)}>
                      <Icon name={it.icon} />
                    </button>
                  );
                })}
                <span className="vr" />
                {(currentAlign(editor) || columnAlign(editor)) &&
                  ALIGN_UI.filter(([a]) => !columnAlign(editor) || a !== "justify").map(([a, ic, lb, k]) => {
                    const col = columnAlign(editor);
                    const cur = col ?? currentAlign(editor);
                    return (
                      <button key={a} className={cur === a ? "on" : ""} title={col ? t("{label} (columna)", { label: lb }) : `${lb} (${k})`} aria-label={lb} aria-pressed={cur === a} onClick={() => (col ? setColumnAlign(editor, a) : editor.chain().focus().setTextAlign(a).run())}>
                        <Icon name={ic} />
                      </button>
                    );
                  })}
                {(currentAlign(editor) || columnAlign(editor)) && <span className="vr" />}
                <button className={editor.isActive("link") ? "on" : ""} title={t("Enllaç web")} aria-label={t("Enllaç web")} onClick={() => setLinkEdit((editor.getAttributes("link").href as string) || "")}>
                  <Icon name="link" />
                </button>
                <button title={t("Comenta (⌘⌥M)")} aria-label={t("Comenta el text seleccionat")} onClick={startComment}>
                  <Icon name="comment" />
                </button>
                <button
                  title={t("IA: millora, reescriu o revisa")}
                  aria-label={t("Treballa el text seleccionat amb la IA")}
                  onClick={() => useStore.setState({ inspector: "ai", aiMode: "write" })}
                >
                  <Icon name="sparkle" />
                </button>
              </>
            ) : (
              <input
                autoFocus
                value={linkEdit}
                placeholder={t("https://… (buit per treure l'enllaç)")}
                style={{ width: 260, height: 30, border: 0, borderRadius: 7, padding: "0 8px", background: "var(--sheet)", color: "var(--ink)", outline: "none" }}
                onChange={(e) => setLinkEdit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const v = linkEdit.trim();
                    const ch = editor.chain().focus().extendMarkRange("link");
                    (v ? ch.setLink({ href: v }) : ch.unsetLink()).run();
                    setLinkEdit(null);
                  }
                  if (e.key === "Escape") {
                    setLinkEdit(null);
                    editor.commands.focus();
                  }
                }}
                onBlur={() => setLinkEdit(null)}
              />
            )}
          </div>
          )}
        </BubbleMenu>
      )}

      {editor && (
        <BubbleMenu
          editor={editor}
          pluginKey="tableMenu"
          options={menus.table.options}
          shouldShow={menus.table.shouldShow}
          getReferencedVirtualElement={menus.table.anchor}
        >
          <div className="seltool" role="toolbar" aria-label={t("Accions de la taula")} onMouseDown={(e) => e.preventDefault()}>
            {(
              [
                ["rowAbove", t("Fila a sobre"), () => editor.chain().focus().addRowBefore().run()],
                ["rowBelow", t("Fila a sota"), () => editor.chain().focus().addRowAfter().run()],
                ["colLeft", t("Columna a l'esquerra"), () => editor.chain().focus().addColumnBefore().run()],
                ["colRight", t("Columna a la dreta"), () => editor.chain().focus().addColumnAfter().run()],
                null,
                ["rowDel", t("Treu la fila"), () => editor.chain().focus().deleteRow().run()],
                ["colDel", t("Treu la columna"), () => editor.chain().focus().deleteColumn().run()],
                ["trash", t("Elimina la taula"), () => editor.chain().focus().deleteTable().run()],
              ] as ([string, string, () => void] | null)[]
            ).map((b, i) =>
              b ? (
                <button key={b[0]} title={b[1]} aria-label={b[1]} onClick={b[2]}>
                  <Icon name={b[0]} />
                </button>
              ) : (
                <span key={i} className="vr" />
              ),
            )}
          </div>
        </BubbleMenu>
      )}

      {editor && (
        <BubbleMenu
          editor={editor}
          pluginKey="mediaMenu"
          options={menus.media.options}
          shouldShow={menus.media.shouldShow}
        >
          {(() => {
            const m = mediaSel();
            if (!m) return <div className="seltool" />;
            const a = m.node.attrs as { align: ImgAlign; width: number | null; alt?: string };
            const isImg = m.node.type.name === "image";
            const w = a.width ?? (isImg ? 100 : 40);
            if (altEdit != null)
              return (
                <div className="seltool">
                  <input
                    autoFocus
                    className="media-alt"
                    value={altEdit}
                    aria-label={t("Text alternatiu de la imatge")}
                    placeholder={t("Què hi surt? (per a qui no la pot veure)")}
                    onChange={(e) => setAltEdit(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        setMediaAttrs({ alt: altEdit.trim() });
                        setAltEdit(null);
                      }
                      if (e.key === "Escape") {
                        setAltEdit(null);
                        editor.commands.focus();
                      }
                    }}
                    onBlur={() => setAltEdit(null)}
                  />
                </div>
              );
            return (
              <div className="seltool" role="toolbar" aria-label={isImg ? t("Accions de la imatge") : t("Accions de la signatura")} onMouseDown={(e) => e.preventDefault()}>
                {ALIGN_UI.filter(([al]) => al !== "justify").map(([al, ic, lb]) => (
                  <button key={al} className={a.align === al ? "on" : ""} title={lb} aria-label={lb} aria-pressed={a.align === al} onClick={() => setMediaAttrs({ align: al, ...(al === "center" ? { wrap: false } : null) })}>
                    <Icon name={ic} />
                  </button>
                ))}
                {isImg && (
                  <button
                    className={(a as { wrap?: boolean }).wrap ? "on" : ""}
                    aria-pressed={!!(a as { wrap?: boolean }).wrap}
                    title={t("Text al voltant: la imatge queda a un costat i el text l'envolta")}
                    aria-label={t("Text al voltant")}
                    onClick={() => {
                      const on = !(a as { wrap?: boolean }).wrap;
                      // Al centre no hi pot haver text al voltant: va a l'esquerra. Ocupant tota l'amplada tampoc.
                      setMediaAttrs({ wrap: on, ...(on && a.align === "center" ? { align: "left" } : null), ...(on && (!a.width || a.width > 70) ? { width: 40 } : null) });
                    }}
                  >
                    <Icon name="wrap" />
                  </button>
                )}
                {isImg && (
                  <>
                    <button title={t("Davant del text: posa-la on vulguis del full, per sobre del text")} aria-label={t("Davant del text")} onClick={() => toFreeImage(m.pos)}>
                      <Icon name="front" />
                    </button>
                    <button title={t("Darrere del text: com un fons, el text hi passa per sobre")} aria-label={t("Darrere del text")} onClick={() => toFreeImage(m.pos, true)}>
                      <Icon name="behind" />
                    </button>
                  </>
                )}
                <span className="vr" />
                <div className="wseg" role="group" aria-label={t("Amplada")}>
                  {(isImg ? [25, 50, 75, 100] : [25, 40, 60]).map((v) => (
                    <button key={v} className={w === v ? "on" : ""} aria-pressed={w === v} title={t("Amplada: {v}% del text", { v })} aria-label={t("Amplada {v}%", { v })} onClick={() => setMediaAttrs({ width: isImg && v === 100 ? null : v })}>
                      {v}%
                    </button>
                  ))}
                </div>
                <span className="vr" />
                {isImg ? (
                  <>
                    <button className={a.alt ? "on" : ""} title={t("Text alternatiu (per als lectors de pantalla)")} aria-label={t("Text alternatiu")} onClick={() => setAltEdit(a.alt || "")}>
                      <Icon name="alt" />
                    </button>
                    <button title={t("Afegeix un peu de figura numerat (Figura 1, 2…)")} aria-label={t("Afegeix un peu de figura")} onClick={() => insertCaptionAfter(editor, m.pos, "fig")}>
                      <Icon name="caption" />
                    </button>
                    <button title={t("Substitueix la imatge")} aria-label={t("Substitueix la imatge")} onClick={() => void pickImage(m.pos)}>
                      <Icon name="replace" />
                    </button>
                    <button
                      title={t("Edita la imatge amb la IA (treure el fons, canviar colors…)")}
                      aria-label={t("Edita la imatge amb la IA")}
                      onClick={() => {
                        const old = String(m.node.attrs.src || "");
                        const pos = m.pos;
                        useStore.setState({
                          aiImage: {
                            src: old,
                            apply: (src) => {
                              // La imatge pot haver canviat de lloc mentre la IA treballava: es busca per la ruta.
                              let at = editor.state.doc.nodeAt(pos)?.attrs.src === old ? pos : -1;
                              if (at < 0) editor.state.doc.descendants((n, p) => (at < 0 && n.type.name === "image" && n.attrs.src === old ? ((at = p), false) : at < 0));
                              if (at >= 0) editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...editor.state.doc.nodeAt(at)!.attrs, src }));
                              showToast(t("Imatge canviada per la versió de la IA"), t("Desfés"), () => editor.commands.undo());
                            },
                          },
                        });
                      }}
                    >
                      <Icon name="sparkle" />
                    </button>
                  </>
                ) : (
                  <button
                    title={t("Edita la signatura")}
                    aria-label={t("Edita la signatura")}
                    onClick={async () => {
                      const at = m.node.attrs as unknown as SigAttrs;
                      const data = await resolveAsset(at.src).catch(() => null);
                      setSigDlg({ pos: m.pos, attrs: at, data });
                    }}
                  >
                    <Icon name="pencil" />
                  </button>
                )}
                <button className="danger" title={t("Elimina")} aria-label={isImg ? t("Elimina la imatge") : t("Elimina la signatura")} onClick={() => editor.chain().focus().deleteSelection().run()}>
                  <Icon name="trash" />
                </button>
              </div>
            );
          })()}
        </BubbleMenu>
      )}
      {cmEdit && (
        <>
          <div className="menu-catch" onMouseDown={() => closeComment(true)} />
          <div className="fnpop cmpop" role="dialog" aria-label={t("Comentari")} style={{ left: cmEdit.x, top: Math.min(cmEdit.y, window.innerHeight - 190) }}>
            <label className="plabel" htmlFor="cmText">
              {t("Comentari")}
            </label>
            <textarea
              id="cmText"
              autoFocus
              rows={3}
              value={cmEdit.text}
              placeholder={t("Què vols apuntar d'aquest tros?")}
              onChange={(e) => setCmEdit({ ...cmEdit, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  closeComment(true);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  closeComment(true);
                }
              }}
            />
            <div className="fnpop-acts">
              {!cmEdit.isNew && (
                <button
                  type="button"
                  className="linkbtn"
                  onClick={() => {
                    const c = cmEdit;
                    setCmEdit(null);
                    if (editor && removeComment(editor, c.id)) showToast(t("Comentari resolt"), t("Desfés"), () => editor.commands.undo());
                  }}
                >
                  {t("Resol")}
                </button>
              )}
              <span className="hint">{t("Enter desa")}</span>
              <button type="button" className="btn" onClick={() => closeComment(true)}>
                {t("Fet")}
              </button>
            </div>
          </div>
        </>
      )}

      {fnEdit && (
        <>
          <div className="menu-catch" onMouseDown={() => closeFn(true)} />
          <div className="fnpop" role="dialog" aria-label={t("Nota al peu")} style={{ left: fnEdit.x, top: Math.min(fnEdit.y, window.innerHeight - 190) }}>
            <label className="plabel" htmlFor="fnText">
              {t("Nota al peu")}
            </label>
            <textarea
              id="fnText"
              autoFocus
              rows={3}
              value={fnEdit.text}
              placeholder={t("El text que sortirà al peu del full")}
              onChange={(e) => setFnEdit({ ...fnEdit, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  closeFn(true);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  closeFn(true);
                }
              }}
            />
            <div className="fnpop-acts">
              <button
                type="button"
                className="linkbtn danger"
                onClick={() => {
                  const f = fnEdit;
                  setFnEdit(null);
                  const n = editor?.state.doc.nodeAt(f.pos);
                  if (editor && n?.type.name === "footnote") {
                    editor.chain().focus().command(({ tr }) => (tr.delete(f.pos, f.pos + n.nodeSize), true)).run();
                    showToast(t("Nota treta"), t("Desfés"), () => editor.commands.undo());
                  }
                }}
              >
                {t("Treu la nota")}
              </button>
              <span className="hint">{t("Enter desa")}</span>
              <button type="button" className="btn" onClick={() => closeFn(true)}>
                {t("Fet")}
              </button>
            </div>
          </div>
        </>
      )}
      {citeDlg && (
        <CiteDialog
          refs={refs}
          rawRefs={Array.isArray(front.references) ? (front.references as Record<string, unknown>[]) : []}
          initial={citeDlg.items}
          cited={citedElsewhere(citeDlg.items)}
          others={libraryRefs(linkIdx?.docs.map((d) => ({ path: d.path, title: d.title, references: d.props.references })) ?? [], loaded, refs)}
          onClose={() => {
            setCiteDlg(null);
            editor?.commands.focus();
          }}
          onDone={finishCite}
          onRemove={citeDlg.pos != null ? removeCite : undefined}
        />
      )}

      {sigDlg && (
        <SignatureDialog
          initial={sigDlg.attrs ? { src: sigDlg.attrs.src, data: sigDlg.data, name: sigDlg.attrs.name, role: sigDlg.attrs.role, place: sigDlg.attrs.place, date: sigDlg.attrs.date } : null}
          onClose={() => setSigDlg(null)}
          onDone={(r) => void finishSignature(r)}
        />
      )}

      {plus && !slash && (
        <button
          type="button"
          className={`plus-handle ${plus.empty ? "empty" : ""} ${insertAt ? "open" : ""}`}
          style={{ left: plus.x, top: plus.y }}
          title={t("Insereix: títol, llista, taula, salt de pàgina…")}
          aria-label={t("Insereix un bloc")}
          aria-haspopup="dialog"
          aria-expanded={insertAt != null}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setInsertAt(insertAt ? null : { x: plus.x, y: plus.y + 32 })}
        >
          <Icon name="plus" />
        </button>
      )}
      {insertAt && (
        <>
          <div className="menu-catch" onMouseDown={() => setInsertAt(null)} />
          <div
            className="ipanel-wrap"
            style={{ left: Math.max(8, Math.min(insertAt.x, window.innerWidth - 300)), top: Math.max(60, Math.min(insertAt.y, window.innerHeight - 470)) }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <InsertPanel onInsert={doInsert} onShape={(k) => { setInsertAt(null); useStore.getState().insertShape?.(k); }} />
          </div>
        </>
      )}

      {spellPop && (
        <>
          <div className="menu-catch" onMouseDown={() => setSpellPop(null)} />
          <div className="menu spellmenu" role="menu" aria-label={t("Propostes del corrector")} style={{ left: Math.min(spellPop.x, window.innerWidth - 300), top: Math.min(spellPop.y + 14, window.innerHeight - 260) }} onMouseDown={(e) => e.preventDefault()}>
            <div className="mh sp-msg">{spellPop.hit.match.message}</div>
            {spellPop.hit.match.replacements.slice(0, 6).map((r) => (
              <button key={r.value} role="menuitem" onClick={() => fixSpell(r.value)}>
                <span className="sp-rep">{r.value || t("(treu-ho)")}</span>
              </button>
            ))}
            {!spellPop.hit.match.replacements.length && <div className="sp-none">{t("Cap proposta.")}</div>}
            <button role="menuitem" className="sp-ign" onClick={() => fixSpell(null)}>
              {t("Ignora «{word}» a tots els documents", { word: editor?.state.doc.textBetween(spellPop.hit.from, spellPop.hit.to) ?? "" })}
            </button>
          </div>
        </>
      )}

      {linkQ && linkOpts.length > 0 && (
        <div
          className="menu linkmenu"
          role="listbox"
          aria-label={t("Enllaça a un document")}
          style={{ left: Math.min(linkQ.x, window.innerWidth - 300), top: linkQ.y + 6 + Math.min(330, 34 + linkOpts.length * 46) > window.innerHeight - 8 ? Math.max(8, linkQ.top - Math.min(330, 34 + linkOpts.length * 46) - 6) : linkQ.y + 6 }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="mh">{t("Enllaça a un document")}</div>
          {linkOpts.map((o, i) => (
            <button key={o.path ?? "new:" + o.target} role="option" aria-selected={i === linkQ.idx} className={i === linkQ.idx ? "on" : ""} onClick={() => pickLink(o)} onMouseEnter={() => setLinkQ({ ...linkQ, idx: i })}>
              <span className="gl">
                <Icon name={o.path ? "file" : "plus"} />
              </span>
              <span>
                {o.path ? o.title : t("Crea «{title}»", { title: o.title })}
                <small className="lk-path">{o.path ? (o.path.includes("/") ? o.path.slice(0, o.path.lastIndexOf("/")) : t("Arrel")) : t("Un enllaç a un document que encara no existeix: es crearà quan hi facis clic")}</small>
              </span>
            </button>
          ))}
        </div>
      )}

      {slash && (
        <div className="menu" style={{ left: Math.min(slash.x, window.innerWidth - 272), top: slashTop(slash, items.length) }} onMouseDown={(e) => e.preventDefault()}>
          <div className="mh">{items.length ? t("Insereix un bloc") : t("Cap coincidència")}</div>
          {items.map((b, i) => (
            <button key={b.id} className={i === slash.idx ? "on" : ""} onClick={() => choose(b)} onMouseEnter={() => setSlash({ ...slash, idx: i })}>
              <span className="gl">
                <Icon name={b.icon} />
              </span>
              <span>
                {b.id === "taula" && slash.size ? t("Taula de {cols} × {rows}", { cols: slash.size.cols, rows: slash.size.rows }) : b.label}
                <small>{b.id === "taula" && slash.size ? t("{size}; la primera fila és la capçalera", { size: sizeLabel(slash.size) }) : b.hint}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}

type Ghost = { top: number; left: number; width: number; html: string };
type PageNote = { n: number; text: string; pos: number };

/** A la vista Flux, les notes es llisten al final del document i s'hi poden escriure directament. */
function FlowNotes({ editor }: { editor: TEditor }) {
  const notes = useEditorState({ editor, selector: ({ editor: e }) => footnotesOf(e.state.doc) });
  if (!notes.length) return null;
  return (
    <section className="flow-notes" aria-label={t("Notes al peu")}>
      <h2>{t("Notes")}</h2>
      <ol>
        {notes.map((n, k) => (
          <li key={k}>
            <button
              type="button"
              className="fn-jump"
              title={t("Ves a la crida")}
              aria-label={t("Nota {n}: ves a la crida", { n: k + 1 })}
              onClick={() => {
                editor.chain().focus().setNodeSelection(n.pos).scrollIntoView().run();
              }}
            >
              {k + 1}
            </button>
            <textarea
              rows={1}
              value={n.text}
              aria-label={t("Text de la nota {n}", { n: k + 1 })}
              placeholder={t("Nota buida")}
              onChange={(e) => {
                const text = e.target.value.replace(/\n/g, " ");
                editor.chain().command(({ tr }) => (tr.setNodeMarkup(n.pos, undefined, { text }), true)).run();
              }}
              onInput={(e) => {
                const t = e.currentTarget;
                t.style.height = "auto";
                t.style.height = `${t.scrollHeight}px`;
              }}
              ref={(t) => {
                if (t) {
                  t.style.height = "auto";
                  t.style.height = `${t.scrollHeight}px`;
                }
              }}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Mesura les notes al peu tal com es veuran al full: la ratlla de sobre i l'alçada de cada una. */
function measureNotes(origin: HTMLElement, texts: string[], width: number, scale: number) {
  const box = document.createElement("div");
  box.className = "pg-notes";
  box.style.cssText = `position:absolute;left:0;top:0;width:${width}px;visibility:hidden;pointer-events:none`;
  for (const [k, t] of texts.entries()) {
    const d = document.createElement("div");
    d.className = "pg-note";
    d.innerHTML = `<b>${k + 1}</b><span></span>`;
    d.lastElementChild!.textContent = t || "\u00a0";
    box.appendChild(d);
  }
  origin.appendChild(box);
  try {
    const top = box.getBoundingClientRect().top;
    const kids = [...box.children] as HTMLElement[];
    const sep = kids.length ? (kids[0].getBoundingClientRect().top - top) / scale : 0;
    return { sep, hs: kids.map((c) => c.getBoundingClientRect().height / scale) };
  } finally {
    box.remove();
  }
}

/** El menú «/» s'obre a sota de la línia; si no hi cap, a sobre. */
function slashTop(s: NonNullable<Slash>, n: number) {
  const h = Math.min(320, 34 + Math.max(1, n) * 46);
  return s.y + 6 + h > window.innerHeight - 8 ? Math.max(8, s.top - h - 6) : s.y + 6;
}

/** Índex, entre els fills del DOM de l'editor, del bloc que comença a `pos` (sense comptar els espais entre fulls). */
function domIndexOf(editor: TEditor, pos: number) {
  let idx = -1;
  let k = 0;
  editor.state.doc.forEach((_n, off) => {
    if (off === pos) idx = k;
    k++;
  });
  const kids = [...(editor.view.dom as HTMLElement).children];
  let seen = -1;
  for (let j = 0; j < kids.length; j++) {
    if (kids[j].classList.contains("pg-spacer") || kids[j].classList.contains("ProseMirror-gapcursor")) continue;
    if (++seen === idx) return j;
  }
  return -1;
}

const frames = (n: number) => new Promise<void>((r) => {
  const step = (k: number) => (k <= 0 ? r() : requestAnimationFrame(() => step(k - 1)));
  step(n);
});

function countWords(t: string) {
  return (t.match(/[\p{L}\p{N}·'’-]+/gu) || []).length;
}

function statusColor(s: string) {
  return ({ idea: "--c5", esborrany: "--c2", "en curs": "--c4", revisat: "--c1", tancat: "--ink-3" } as Record<string, string>)[s] || "--ink-3";
}

/** Troba la n-èsima coincidència dins del document, bloc a bloc, com fa el backend línia a línia. */
function locate(editor: TEditor, j: Jump): { from: number; to: number } | null {
  const terms = (j.mode === "exact" ? [j.text.trim()] : j.text.split(/\s+/)).filter(Boolean).map((t) => fold(t, j.accents, j.cs));
  if (!terms.length) return null;
  const found: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const map: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i++) map.push(pos + 1 + offset + i);
        text += child.text;
      } else if (child.type.name === "wikiLink") {
        // Un enllaç intern ocupa una sola posició però el backend en cerca el text visible.
        const label = String(child.attrs.label || child.attrs.target || "");
        for (let i = 0; i < label.length; i++) map.push(pos + 1 + offset);
        text += label;
      }
    });
    const f = fold(text, j.accents, j.cs);
    const hits: [number, number][] = [];
    for (const t of terms) {
      let i = f.indexOf(t);
      while (i > -1) {
        hits.push([i, i + t.length]);
        i = f.indexOf(t, i + t.length);
      }
    }
    hits.sort((a, b) => a[0] - b[0]);
    for (const [s, e] of hits) found.push({ from: map[s], to: map[e - 1] + 1 });
    return false;
  });
  return found[Math.min(j.occurrence, found.length - 1)] || null;
}
