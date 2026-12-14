// Pont entre la interfície i el backend en Rust (src-tauri/src/lib.rs).
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { t } from "../i18n";

export type TreeNode = { name: string; path: string; kind: "folder" | "doc" | "docx" | "pptx" | "pdf"; children: TreeNode[] };
export type NoteFile = { path: string; content: string; modified: number };
export type VaultInfo = { path: string; name: string };
export type SearchQuery = { folder: string; text: string; mode: "exact" | "any"; ignoreAccents: boolean; caseSensitive: boolean };
export type Hit = { line: number; before: string; matched: string; after: string; occurrence: number };
export type DocHits = { path: string; title: string; folder: string; total: number; in_title: boolean; hits: Hit[] };
export type SavedSignature = { id: string; name: string; role: string; place: string; data: string };
export type VersionInfo = { id: string; ts: string; name: string; auto: boolean; size: number };
export type { RawDoc } from "./links";
export type SearchResults = { docs: DocHits[]; total: number; files_scanned: number };

export const api = {
  lastVault: () => invoke<string | null>("last_vault"),
  openVault: (path: string) => invoke<VaultInfo>("open_vault", { path }),
  makeLibraryDir: (parent: string, name: string) => invoke<string>("make_library_dir", { parent, name }),
  closeVault: () => invoke<void>("close_vault"),
  tree: () => invoke<TreeNode[]>("list_tree"),
  read: (path: string) => invoke<string>("read_doc", { path }),
  write: (path: string, content: string) => invoke<void>("write_doc", { path, content }),
  createDoc: (folder: string, title: string, content: string) => invoke<string>("create_doc", { folder, title, content }),
  createFolder: (parent: string, name: string) => invoke<string>("create_folder", { parent, name }),
  rename: (path: string, name: string) => invoke<string>("rename_entry", { path, name }),
  move: (path: string, dest: string) => invoke<string>("move_entry", { path, dest }),
  trash: (path: string) => invoke<string>("trash_entry", { path }),
  restore: (trash: string, original: string) => invoke<string>("restore_entry", { trash, original }),
  notes: () => invoke<NoteFile[]>("list_notes"),
  createNote: (content: string) => invoke<string>("create_note", { content }),
  search: (query: SearchQuery) => invoke<SearchResults>("search_folder", { query }),
  /* Els diàlegs els obre Rust, que recorda el que tria l'usuari: les ordres que llegeixen o escriuen fora de la
     biblioteca només accepten aquestes rutes (src-tauri/src/dialogs.rs). */
  pickFolder: (title: string) => invoke<string | null>("pick_folder", { title }),
  pickImage: () => invoke<string | null>("pick_file", { title: t("Tria una imatge"), filters: [{ name: t("Imatges"), extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"] }] }),
  /** Copia una imatge al costat del document (carpeta `adjunts/`) i torna la ruta per al Markdown. */
  importAsset: (doc: string, src: string) => invoke<string>("import_asset", { doc, src }),
  saveAsset: (doc: string, name: string, data: string) => invoke<string>("save_asset", { doc, name, data }),
  /** Imatge com a URL de dades, per mostrar-la i exportar-la. */
  readAsset: (doc: string, src: string) => invoke<string>("read_asset", { doc, src }),
  listSignatures: () => invoke<SavedSignature[]>("list_signatures"),
  saveSignature: (name: string, role: string, place: string, data: string) => invoke<SavedSignature>("save_signature", { name, role, place, data }),
  deleteSignature: (id: string) => invoke<void>("delete_signature", { id }),
  listVersions: (doc: string) => invoke<VersionInfo[]>("list_versions", { doc }),
  /** Desa una versió; torna null si és igual que la darrera. `name` buit = automàtica. */
  saveVersion: (doc: string, content: string, name: string, ts: string) => invoke<VersionInfo | null>("save_version", { doc, content, name, ts }),
  readVersion: (doc: string, id: string) => invoke<string>("read_version", { doc, id }),
  deleteVersion: (doc: string, id: string) => invoke<void>("delete_version", { doc, id }),
  /** Clau de l'API del servei d'IA (Claude, ChatGPT o Gemini), desada fora de la biblioteca (buida per esborrar-la). */
  /** Busca a la biblioteca de Zotero de l'ordinador (API local de Zotero 7). Torna CSL JSON en text. */
  gfontsList: () => invoke<string>("gfonts_list"),
  gfontInstall: (family: string) => invoke<void>("gfont_install", { family }),
  fontsInstalled: () => invoke<string>("fonts_installed"),
  fontData: (family: string, file: string) => invoke<string>("font_data", { family, file }),
  fontRemove: (family: string) => invoke<void>("font_remove", { family }),
  zoteroSearch: (q: string) => invoke<string>("zotero_search", { q }),
  /** Cerca articles a OpenAlex. Torna la resposta (JSON) en text. */
  papersSearch: (q: string, page: number, oa: boolean, from: number | null, sort: string, key: string | null) => invoke<string>("papers_search", { q, page, oa, from, sort, key }),
  /** Baixa el PDF d'accés obert d'un article a la biblioteca. Torna la ruta relativa. */
  paperPdf: (url: string, folder: string, name: string) => invoke<string>("paper_pdf", { url, folder, name }),
  aiKeyGet: (provider: "claude" | "openai" | "gemini" = "claude") => invoke<string | null>("ai_key_get", { provider }),
  aiKeySet: (key: string, provider: "claude" | "openai" | "gemini" = "claude") => invoke<void>("ai_key_set", { key, provider }),
  /** Tots els documents amb els seus enllaços [[…]] i el frontmatter (per als backlinks i el graf). */
  linkIndex: () => invoke<import("./links").RawDoc[]>("link_index"),
  /** Després de reanomenar: els enllaços al nom antic passen a dir el nou. Torna els documents canviats. */
  rewriteLinks: (old: string, nw: string) => invoke<string[]>("rewrite_links", { old, new: nw }),
  /** Un .docx o .pptx de la biblioteca o (amb `external`) de qualsevol lloc, en base64. */
  readDocx: (path: string) => invoke<string>("read_docx", { path }),
  readExternalDocx: (path: string) => invoke<string>("read_external_docx", { path }),
  pickDocx: () => invoke<string | null>("pick_file", { title: t("Tria un document de Word"), filters: [{ name: t("Documents de Word"), extensions: ["docx"] }] }),
  /** Diàleg «Obre un document»: Markdown, Word o text. */
  pickDocument: () =>
    invoke<string | null>("pick_file", {
      title: t("Obre un document"),
      filters: [
        { name: t("Documents (Markdown, Word, PowerPoint, PDF, text)"), extensions: ["md", "markdown", "docx", "pptx", "pdf", "txt"] },
        { name: "Markdown", extensions: ["md", "markdown"] },
        { name: "Word", extensions: ["docx"] },
        { name: "PowerPoint", extensions: ["pptx"] },
        { name: "PDF", extensions: ["pdf"] },
      ],
    }),
  /** Desa un PDF (base64) a la biblioteca sense trepitjar-ne cap; torna la ruta relativa. */
  savePdf: (folder: string, name: string, data: string) => invoke<string>("save_pdf", { folder, name, data }),
  /** Copia a la biblioteca un PDF de fora (triat al diàleg). */
  importPdf: (src: string, folder: string) => invoke<string>("import_pdf", { src, folder }),
  readExternalText: (path: string) => invoke<string>("read_external_text", { path }),
  printPage: () => invoke<void>("print_page"),
  pickScreenColor: () => invoke<string | null>("pick_screen_color"),
  exportFile: (path: string, content: string) => invoke<void>("export_file", { path, content }),
  /** Fitxer binari (Word) en base64. */
  exportBinary: (path: string, data: string) => invoke<void>("export_binary", { path, data }),
  pickSave: (title: string, defaultPath: string, ext: string, label: string) => invoke<string | null>("pick_save", { title, defaultName: defaultPath, filters: [{ name: label, extensions: [ext] }] }),
  onVaultChanged: (cb: (paths: string[]) => void): Promise<UnlistenFn> =>
    listen<string[]>("vault-changed", (e) => cb(e.payload)),
};

/** Missatge d'error per mostrar. Els errors del backend (Rust) arriben en català i es tradueixen aquí. */
export const errMsg = (e: unknown) => (typeof e === "string" ? t(e) : e instanceof Error ? t(e.message) : t("Error desconegut"));
