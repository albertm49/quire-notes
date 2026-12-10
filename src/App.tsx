import { checkForUpdate } from "./lib/update";
import { XrefDialog } from "./components/XrefDialog";
import { MathDialog } from "./components/MathDialog";
import { ChartDialog } from "./components/ChartDialog";
import { FontsDialog } from "./components/FontsDialog";
import { TagsPane } from "./components/TagsPane";
import { DiaryPane, openDiaryDay } from "./components/DiaryPane";
import { isoDay } from "./lib/diary";
import { PdfView } from "./components/PdfView";
import { AiImageDialog } from "./components/AiImageDialog";
import { TemplatesDialog } from "./components/TemplatesDialog";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installAppMenu } from "./lib/appMenu";
import { Logo } from "./components/Logo";
import { useEffect, useRef, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { Dialog } from "./components/Dialog";
import { Shortcuts } from "./components/Shortcuts";
import { Editor } from "./components/Editor";
import { SlideEditor } from "./components/SlideEditor";
import { Tooltips } from "./components/Tooltips";
import { DriveDialog, syncSummary } from "./components/DriveDialog";
import { driveStatus, syncDrive, DRIVE_FOLDER } from "./lib/drive";
import { Icon } from "./components/Icon";
import { Library } from "./components/Library";
import { NotesPane } from "./components/NotesPane";
import { SearchPane } from "./components/SearchPane";
import { GraphPane, GraphView } from "./components/GraphPane";
import { Welcome } from "./components/Welcome";
import { api } from "./lib/api";
import { currentTheme, useStore, type Mode } from "./store";
import { t } from "./i18n";

const THEME_KEY = "inkfold.theme";

function Toast() {
  const toast = useStore((s) => s.toast);
  // L'avís viu a la botiga: en amagar-lo s'esborra d'allà, perquè no torni a sortir quan es torna a muntar (p. ex. en canviar de biblioteca).
  const hide = (id: number) => useStore.setState((s) => (s.toast?.id === id ? { toast: null } : {}));
  useEffect(() => {
    if (!toast || toast.sticky) return;
    const t = setTimeout(() => hide(toast.id), toast.error ? 7000 : 4800);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div className={`toast ${toast.error ? "error" : ""}`} role="status">
      <span>{toast.msg}</span>
      {toast.action && (
        <button
          onClick={() => {
            toast.fn?.();
            hide(toast.id);
          }}
        >
          {toast.action}
        </button>
      )}
      {toast.sticky && (
        <button className="toast-x" aria-label={t("Tanca")} onClick={() => hide(toast.id)}>
          ×
        </button>
      )}
    </div>
  );
}

function Capture() {
  const addNote = useStore((s) => s.addNote);
  const showToast = useStore((s) => s.showToast);
  const [v, setV] = useState("");
  const close = () => useStore.setState({ capture: false });
  return (
    <Dialog className="capture" label={t("Nota ràpida")} onClose={close}>
        <div className="lbl">
          <span>{t("Nota ràpida")}</span>
          <span>{t("Enter desa · Esc tanca")}</span>
        </div>
        <textarea
          autoFocus
          rows={2}
          value={v}
          placeholder={t("Què tens al cap?")}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === "Escape") close();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (await addNote(v)) {
                close();
                showToast(t("Desada a Notes ràpides"), t("Mostra"), () => useStore.setState({ mode: "notes" }));
              }
            }
          }}
        />
    </Dialog>
  );
}

export default function App() {
  const s = useStore();
  const [booting, setBooting] = useState(true);
  const booted = useRef(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 1280px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1280px)");
    const h = () => setNarrow(mq.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);

  // Uns segons després d'obrir, es mira si hi ha una versió nova (només a l'app instal·lada).
  useEffect(() => {
    const id = setTimeout(() => void checkForUpdate(), 6000);
    return () => clearTimeout(id);
  }, []);

  // En entrar al mode enfocament, un avís curt de com sortir-ne.
  const focusOn = s.focus;
  const firstFocus = useRef(true);
  useEffect(() => {
    if (firstFocus.current) {
      firstFocus.current = false;
      return;
    }
    if (focusOn) useStore.getState().showToast(t("Mode enfocament · Esc o ⌘. per sortir"));
  }, [focusOn]);

  // Obre automàticament l'última biblioteca.
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void api
      .lastVault()
      .then((p) => (p ? s.openVault(p) : undefined))
      .catch(() => {})
      .finally(() => setBooting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t) document.documentElement.dataset.theme = t;
      useStore.setState({ theme: currentTheme() });
    } catch {
      /* sense emmagatzematge: tema del sistema */
    }
  }, []);

  useEffect(() => void installAppMenu(), []);
  useEffect(() => {
    const h = (e: Event) => useStore.setState({ mathEdit: { pos: (e as CustomEvent<{ pos: number }>).detail.pos, display: true } });
    window.addEventListener("inkfold:math-edit", h);
    return () => window.removeEventListener("inkfold:math-edit", h);
  }, []);
  useEffect(() => {
    const h = (e: Event) => useStore.setState({ chartEdit: { pos: (e as CustomEvent<{ pos: number }>).detail.pos } });
    window.addEventListener("inkfold:chart-edit", h);
    return () => window.removeEventListener("inkfold:chart-edit", h);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const st = useStore.getState();
      if (!st.vault) return;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        useStore.setState({ palette: !st.palette });
      } else if (mod && e.altKey && (k === "i" || e.code === "KeyI")) {
        e.preventDefault();
        st.setInspector(st.inspector ? null : "format");
      } else if (mod && e.shiftKey && k === "d") {
        e.preventDefault();
        useStore.setState({ mode: "diary" });
        void openDiaryDay(isoDay(new Date()));
      } else if (mod && k === "j") {
        e.preventDefault();
        useStore.setState({ capture: true });
      } else if (mod && e.shiftKey && k === "g") {
        e.preventDefault();
        useStore.setState({ mode: st.mode === "graph" ? "docs" : "graph", focus: false });
      } else if (mod && e.shiftKey && k === "f") {
        e.preventDefault();
        useStore.setState({ mode: "search", focus: false });
      } else if (mod && k === "o" && !e.shiftKey) {
        e.preventDefault();
        void st.openFromDisk();
      } else if (mod && k === "n" && !e.shiftKey) {
        e.preventDefault();
        void st.newDoc();
      } else if (mod && k === ".") {
        e.preventDefault();
        useStore.setState({ focus: !st.focus });
      } else if (mod && k === "s") {
        e.preventDefault();
        void st.flush().then(() => st.showToast(t("Desat")));
      } else if (k === "escape" && st.focus && !st.capture) {
        useStore.setState({ focus: false });
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Google Drive: si està connectat, es sincronitza sol en obrir la biblioteca, cada dos minuts i en tornar a l'app.
  const vaultPath = s.vault?.path;
  useEffect(() => {
    if (!vaultPath) return;
    let alive = true;
    let on = false;
    const tick = async () => {
      if (!alive || !on || document.hidden) return;
      try {
        const st = useStore.getState();
        await st.flush();
        // El document obert amb canvis sense desar no es baixa ni s'esborra (es farà a la propera vegada).
        const r = await syncDrive({ busy: (p) => p === useStore.getState().current && useStore.getState().editorDirty() });
        if (!alive) return;
        if (r.up || r.down || r.removed || r.conflicts.length) {
          await st.refreshTree();
          const cur = useStore.getState().current;
          // El document obert (o una imatge seva) ha canviat a Drive: es torna a carregar.
          const dir = cur ? cur.slice(0, cur.lastIndexOf("/") + 1) : "";
          if (cur?.startsWith(DRIVE_FOLDER + "/") && r.downloaded.some((p) => p === cur || p.startsWith(dir + "adjunts/")) && !useStore.getState().editorDirty())
            useStore.setState({ reloadSeq: useStore.getState().reloadSeq + 1 });
        }
        if (r.conflicts.length) st.showToast(t("Google Drive: {s}. {n} amb canvis als dos llocs (s'ha desat la versió de Drive al costat).", { s: syncSummary(r), n: r.conflicts.length }));
      } catch (e) {
        console.warn("Google Drive", e);
      }
    };
    void driveStatus()
      .then((d) => {
        on = d.connected;
        void tick();
      })
      .catch(() => {});
    const iv = window.setInterval(() => void tick(), 120_000);
    const onFocus = () => void driveStatus().then((d) => ((on = d.connected), void tick())).catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearInterval(iv);
      window.removeEventListener("focus", onFocus);
    };
  }, [vaultPath]);

  const toggleTheme = s.toggleTheme;
  // Per sota de 1.280 px amb el panell obert, la llista lateral és plegada: el rail no ha de marcar cap espai.
  const sideHidden = !!s.inspector && narrow;

  if (booting) return <div className="welcome" />;
  if (!s.vault)
    return (
      <>
        <Welcome />
        <Toast />
      </>
    );

  const rail: [Mode, string, string][] = [
    ["docs", "files", t("Biblioteca")],
    ["notes", "note", t("Notes ràpides (⌘J)")],
    ["diary", "calendar", t("Diari (⌘⇧D: nota d'avui)")],
    ["tags", "tag", t("Etiquetes")],
    ["search", "search", t("Cerca a la carpeta (⌘⇧F)")],
    ["graph", "graph", t("Graf de la biblioteca (⌘⇧G)")],
  ];

  return (
    <div className={`app ${s.focus ? "focus" : ""} ${s.mode === "graph" ? "graph-mode" : ""}`}>
      <header className="app-head">
      <a
        href="#text"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          const st = useStore.getState();
          if (st.editor) st.editor.commands.focus();
          else document.querySelector<HTMLElement>(".sthumb-list")?.focus();
        }}
      >
        {t("Salta al text")}
      </a>
      <h1 className="sr-only">Quire Notes</h1>
      </header>
      <nav className="rail" aria-label={t("Seccions")}>
        <Logo />
        {rail.map(([m, ic, t]) => (
          <button
            key={m}
            className={`rbtn ${s.mode === m && !sideHidden ? "on" : ""}`}
            title={t}
            aria-label={t}
            aria-pressed={s.mode === m && !sideHidden}
            onClick={() => {
              s.setMode(m);
              // En finestres estretes la llista lateral i l'inspector no hi caben alhora: es dona prioritat a la llista.
              if (s.inspector && window.matchMedia("(max-width: 1280px)").matches) s.setInspector(null);
            }}
          >
            <Icon name={ic} />
          </button>
        ))}
        <div className="grow" />
        <button className="rbtn" title={t("Totes les ordres (⌘K)")} aria-label={t("Totes les ordres")} onClick={() => useStore.setState({ palette: true })}>
          <Icon name="command" />
        </button>
        <button className="rbtn" title={s.theme === "dark" ? t("Passa al tema clar") : t("Passa al tema fosc")} aria-label={s.theme === "dark" ? t("Passa al tema clar") : t("Passa al tema fosc")} onClick={toggleTheme}>
          <Icon name={s.theme === "dark" ? "sun" : "moon"} />
        </button>
      </nav>
      <aside className="side">
        <ErrorBoundary resetKey={s.mode}>
          {s.mode === "docs" && <Library />}
          {s.mode === "notes" && <NotesPane />}
          {s.mode === "search" && <SearchPane />}
          {s.mode === "graph" && <GraphPane />}
          {s.mode === "tags" && <TagsPane />}
          {s.mode === "diary" && <DiaryPane />}
        </ErrorBoundary>
        <div className="side-foot">
          <span className="vname" title={s.vault.path}>
            {s.vault.name}
          </span>
          <button className="hbtn" title={t("Canvia de biblioteca")} aria-label={t("Canvia de biblioteca")} onClick={() => void s.closeVault()}>
            <Icon name="swap" />
          </button>
        </div>
      </aside>
      <ErrorBoundary className="main" resetKey={s.pdf ?? s.current}>
        {s.pdf ? <PdfView path={s.pdf} /> : s.current && s.currentKind === "slides" ? <SlideEditor key="slides" /> : <Editor />}
      </ErrorBoundary>
      {s.mode === "graph" && <GraphView />}
      {s.capture && <Capture />}
      {s.palette && <CommandPalette />}
      {s.shortcuts && <Shortcuts />}
      {s.driveOpen && <DriveDialog onClose={() => useStore.setState({ driveOpen: false })} />}
      {s.aiImage && <AiImageDialog src={s.aiImage.src} onApply={s.aiImage.apply} onClose={() => useStore.setState({ aiImage: null })} />}
      {s.xrefPick && <XrefDialog onClose={() => useStore.setState({ xrefPick: false })} />}
      {s.chartEdit && <ChartDialog key={String(s.chartEdit.pos)} edit={s.chartEdit} onClose={() => useStore.setState({ chartEdit: null })} />}
      {s.mathEdit && <MathDialog key={String(s.mathEdit.pos)} edit={s.mathEdit} onClose={() => useStore.setState({ mathEdit: null })} />}
      {s.fontsOpen && <FontsDialog onClose={() => useStore.setState({ fontsOpen: false })} />}
      {s.templatesOpen && <TemplatesDialog onClose={() => useStore.setState({ templatesOpen: false })} />}
      <Toast />
      <Tooltips />
    </div>
  );
}
