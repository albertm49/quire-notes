// La barra de menús del Mac (Fitxer, Edita, Insereix…). Cada entrada crida la mateixa acció que la cinta d'eines.
// El menú Ajuda és el del sistema: el Mac hi posa un cercador que troba qualsevol ordre pel nom.
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { t } from "../i18n";
import { ACTIONS, type ActionId } from "./actions";
import { useStore } from "../store";

/** Les úniques que tenen sentit abans d'obrir cap biblioteca. */
const NO_VAULT = new Set<string>(["update", "theme", "shortcuts"]);

const isMac = () => typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Entry = ActionId | "-" | { sub: string; items: Entry[] };

async function build(entries: Entry[]): Promise<(MenuItem | PredefinedMenuItem | Submenu)[]> {
  const out: (MenuItem | PredefinedMenuItem | Submenu)[] = [];
  for (const e of entries) {
    if (e === "-") out.push(await PredefinedMenuItem.new({ item: "Separator" }));
    else if (typeof e === "object") out.push(await Submenu.new({ text: e.sub, items: await build(e.items) }));
    else {
      const a = ACTIONS[e];
      out.push(await MenuItem.new({ id: a.id, text: a.label, accelerator: a.accel, action: () => (useStore.getState().vault || NO_VAULT.has(a.id) ? a.run() : undefined) }));
    }
  }
  return out;
}

let installed = false;

export async function installAppMenu() {
  if (installed || !isMac() || !inTauri()) return;
  installed = true;
  try {
    const sep = () => PredefinedMenuItem.new({ item: "Separator" });
    const app = await Submenu.new({
      text: "Quire Notes",
      items: [
        await PredefinedMenuItem.new({ item: { About: { name: "Quire Notes" } }, text: t("Quant a Quire Notes") }),
        ...(await build(["update", "-", "theme"])),
        await sep(),
        await PredefinedMenuItem.new({ item: "Services", text: t("Serveis") }),
        await sep(),
        await PredefinedMenuItem.new({ item: "Hide", text: t("Amaga Quire Notes") }),
        await PredefinedMenuItem.new({ item: "HideOthers", text: t("Amaga els altres") }),
        await PredefinedMenuItem.new({ item: "ShowAll", text: t("Mostra-ho tot") }),
        await sep(),
        await PredefinedMenuItem.new({ item: "Quit", text: t("Surt de Quire Notes") }),
      ],
    });
    const file = await Submenu.new({
      text: t("Fitxer"),
      items: await build(["newDoc", "template", "newSlides", "newFolder", "-", "open", "importDocx", { sub: "Google Drive", items: ["drive", "driveOpen"] }, "-", "note", "today", "-", "save", "export"]),
    });
    const edit = await Submenu.new({
      text: t("Edita"),
      items: [
        await PredefinedMenuItem.new({ item: "Undo", text: t("Desfés") }),
        await PredefinedMenuItem.new({ item: "Redo", text: t("Refés") }),
        await sep(),
        await PredefinedMenuItem.new({ item: "Cut", text: t("Retalla") }),
        await PredefinedMenuItem.new({ item: "Copy", text: t("Copia") }),
        await PredefinedMenuItem.new({ item: "Paste", text: t("Enganxa") }),
        await PredefinedMenuItem.new({ item: "SelectAll", text: t("Selecciona-ho tot") }),
        await sep(),
        ...(await build(["findAll", "palette"])),
      ],
    });
    const insert = await Submenu.new({
      text: t("Insereix"),
      items: await build(["image", "table", "shape", "chart", "diagram", "math", "-", "columns", "signature", "freeNote", "-", "docLink", "code", "hr", "pageBreak"]),
    });
    const format = await Submenu.new({
      text: t("Format"),
      items: await build([
        "bold",
        "italic",
        "strike",
        "color",
        "clearFormat",
        "-",
        { sub: t("Estil de paràgraf"), items: ["p", "h1", "h2", "h3", "quote"] },
        { sub: t("Llistes"), items: ["ul", "ol", "tasks"] },
        { sub: t("Alineació"), items: ["left", "center", "right", "justify"] },
        "-",
        "fonts",
        "formatPanel",
      ]),
    });
    const refs = await Submenu.new({
      text: t("Referències"),
      items: await build(["cite", "findPapers", "bib", "footnote", "-", "capFig", "capTbl", "xref", "-", "toc", "figList", "tblList"]),
    });
    const review = await Submenu.new({
      text: t("Revisió"),
      items: await build(["comment", "comments", "-", "acceptAll", "rejectAll", "-", "aiReview", "aiWrite", "spell", "-", "versions"]),
    });
    const view = await Submenu.new({
      text: t("Visualització"),
      items: [
        ...(await build(["flow", "page", "-", "pageSetup", "header", "footer", "aiDesign", "-", "library", "diary", "tags", "graph", "-", "focus", "ribbon"])),
        await sep(),
        await PredefinedMenuItem.new({ item: "Fullscreen", text: t("Pantalla completa") }),
      ],
    });
    const win = await Submenu.new({
      text: t("Finestra"),
      items: [await PredefinedMenuItem.new({ item: "Minimize", text: t("Minimitza") }), await PredefinedMenuItem.new({ item: "Maximize", text: t("Zoom") }), await sep(), await PredefinedMenuItem.new({ item: "BringAllToFront", text: t("Porta-ho tot al davant") })],
    });
    const help = await Submenu.new({ text: t("Ajuda"), items: await build(["shortcuts", "palette", "-", "update"]) });
    const menu = await Menu.new({ items: [app, file, edit, insert, format, refs, review, view, win, help] });
    await menu.setAsAppMenu();
    await win.setAsWindowsMenuForNSApp();
    await help.setAsHelpMenuForNSApp();
  } catch (e) {
    installed = false;
    console.warn("menu", e);
  }
}
