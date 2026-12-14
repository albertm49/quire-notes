mod assets;
mod dialogs;
mod zotero;
mod papers;
mod gfonts;
mod drive;
mod drivepick;
mod eyedrop;
mod links;
mod search;
mod syncfiles;
mod vault;
mod versions;

use notify_debouncer_mini::{new_debouncer, notify::RecursiveMode, DebounceEventResult, Debouncer};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use vault::{Node, NoteFile, Vault, APP_DIR, OLD_APP_DIR, TMP_SUFFIX};

type Watcher = Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>;

#[derive(Default)]
struct AppState {
    vault: Mutex<Option<Vault>>,
    watcher: Mutex<Option<Watcher>>,
}

#[derive(Serialize, Deserialize, Default)]
struct Config {
    last_vault: Option<String>,
}

type CmdResult<T> = Result<T, String>;

fn with_vault<T>(st: &State<AppState>, f: impl FnOnce(&Vault) -> vault::Res<T>) -> CmdResult<T> {
    let g = st.vault.lock().unwrap();
    let v = g.as_ref().ok_or("No hi ha cap biblioteca oberta")?;
    f(v).map_err(|e| e.to_string())
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("config.json"))
}

fn save_config(app: &AppHandle, cfg: &Config) {
    if let Some(p) = config_path(app) {
        if let Some(dir) = p.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(p, serde_json::to_string_pretty(cfg).unwrap_or_default());
    }
}

/// Claus de l'API de la IA (les posa l'usuari a la pestanya IA): una per servei (Claude, ChatGPT o Gemini).
/// Es desen a la carpeta de configuració de l'app, en fitxers que només pot llegir l'usuari; mai dins de la
/// biblioteca. La de Claude es diu `ia.key` (com abans); les altres, `ia-openai.key` i `ia-gemini.key`.
fn ai_key_path(app: &AppHandle, provider: &str) -> Option<PathBuf> {
    let name = match provider {
        "" | "claude" => "ia.key",
        "openai" => "ia-openai.key",
        "gemini" => "ia-gemini.key",
        _ => return None,
    };
    app.path().app_config_dir().ok().map(|d| d.join(name))
}

/// Google Fonts: llista de famílies (es baixa una vegada per sessió).
#[tauri::command(async)]
fn gfonts_list() -> CmdResult<String> {
    gfonts::list()
}
fn vault_root(st: &State<AppState>) -> CmdResult<std::path::PathBuf> {
    with_vault(st, |v| Ok(v.root.clone()))
}
/// Baixa el PDF d'accés obert d'un article a la biblioteca oberta. Torna la ruta relativa.
#[tauri::command(async)]
fn paper_pdf(st: State<'_, AppState>, url: String, folder: String, name: String) -> CmdResult<String> {
    papers::download_pdf(&vault_root(&st)?, &url, &folder, &name)
}
/// Desa un PDF (en base64) a la biblioteca: la còpia amb anotacions i firmes.
#[tauri::command(async)]
fn save_pdf(st: State<'_, AppState>, folder: String, name: String, data: String) -> CmdResult<String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|_| "Les dades del PDF no són vàlides".to_string())?;
    papers::save_pdf(&vault_root(&st)?, &folder, &name, &bytes)
}
/// Copia a la biblioteca un PDF de fora triat al diàleg d'obrir (l'original no es toca).
#[tauri::command(async)]
fn import_pdf(app: AppHandle, st: State<'_, AppState>, src: String, folder: String) -> CmdResult<String> {
    dialogs::require(&app, &src)?;
    let p = PathBuf::from(&src);
    if !p.is_absolute() || !src.to_lowercase().ends_with(".pdf") || !p.is_file() {
        return Err("Tria un PDF".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "PDF".into());
    papers::save_pdf(&vault_root(&st)?, &folder, &stem, &bytes)
}
/// Baixa una família de Google Fonts a la biblioteca oberta.
#[tauri::command(async)]
fn gfont_install(st: State<'_, AppState>, family: String) -> CmdResult<()> {
    gfonts::install(&vault_root(&st)?, &family)
}
#[tauri::command]
fn fonts_installed(st: State<AppState>) -> CmdResult<String> {
    gfonts::installed(&vault_root(&st)?)
}
#[tauri::command]
fn font_data(st: State<AppState>, family: String, file: String) -> CmdResult<String> {
    gfonts::data(&vault_root(&st)?, &family, &file)
}
#[tauri::command]
fn font_remove(st: State<AppState>, family: String) -> CmdResult<()> {
    gfonts::remove(&vault_root(&st)?, &family)
}

#[tauri::command]
fn ai_key_get(app: AppHandle, provider: Option<String>) -> Option<String> {
    let k = fs::read_to_string(ai_key_path(&app, provider.as_deref().unwrap_or(""))?).ok()?;
    let k = k.trim().to_string();
    (!k.is_empty()).then_some(k)
}

#[tauri::command]
fn ai_key_set(app: AppHandle, key: String, provider: Option<String>) -> CmdResult<()> {
    let p = ai_key_path(&app, provider.as_deref().unwrap_or("")).ok_or("Servei d'IA desconegut")?;
    let key = key.trim();
    if key.is_empty() {
        let _ = fs::remove_file(&p);
        return Ok(());
    }
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&p, key).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&p, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[derive(Serialize)]
struct VaultInfo {
    path: String,
    name: String,
}

#[tauri::command]
fn last_vault(app: AppHandle) -> Option<String> {
    let p = config_path(&app)?;
    // Si encara no hi ha configuració de Quire Notes, es llegeix la de quan l'app es deia Quire.
    let txt = fs::read_to_string(&p).ok().or_else(|| fs::read_to_string(p.parent()?.parent()?.join("cat.quire.app").join("config.json")).ok())?;
    let cfg: Config = serde_json::from_str(&txt).ok()?;
    let v = cfg.last_vault.filter(|v| PathBuf::from(v).is_dir())?;
    // La biblioteca de l'última vegada la va triar l'usuari: es pot tornar a obrir sense diàleg.
    dialogs::approve(&app, &v);
    Some(v)
}

#[tauri::command]
fn open_vault(app: AppHandle, st: State<AppState>, path: String) -> CmdResult<VaultInfo> {
    dialogs::require(&app, &path)?;
    let root = PathBuf::from(&path);
    let v = Vault::new(root.clone()).map_err(|e| e.to_string())?;
    let recent = v.recent.clone();

    // Vigila canvis externs (un altre editor, sincronització al núvol...).
    let app2 = app.clone();
    let root2 = root.clone();
    let mut deb = new_debouncer(Duration::from_millis(400), move |res: DebounceEventResult| {
        let events = match res {
            Ok(notify_debouncer_mini::DebouncedEventBatch::Events(ev)) => ev,
            Ok(_) => {
                let _ = app2.emit("vault-changed", vec![String::new()]);
                return;
            }
            Err(_) => return,
        };
        {
            let paths: Vec<String> = events
                .into_iter()
                .map(|e| e.path)
                .filter(|p| {
                    let rel = p.strip_prefix(&root2).unwrap_or(p);
                    !rel.components().any(|c| {
                        let s = c.as_os_str().to_string_lossy();
                        s == APP_DIR || s == OLD_APP_DIR || s.ends_with(TMP_SUFFIX) || s.ends_with(".quire-tmp")
                    }) && !recent.is_recent(p)
                })
                .map(|p: PathBuf| vault::rel_of(&root2, &p))
                .collect();
            if !paths.is_empty() {
                let _ = app2.emit("vault-changed", paths);
            }
        }
    })
    .map_err(|e| e.to_string())?;
    deb.watcher().watch(&root, RecursiveMode::Recursive).map_err(|e| e.to_string())?;

    *st.watcher.lock().unwrap() = Some(deb);
    *st.vault.lock().unwrap() = Some(v);
    save_config(&app, &Config { last_vault: Some(path.clone()) });
    let name = root.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or(path.clone());
    Ok(VaultInfo { path, name })
}

/// Crea una carpeta nova (p. ex. «Biblioteca Quire Notes») dins de la ubicació triada.
#[tauri::command]
fn make_library_dir(app: AppHandle, parent: String, name: String) -> CmdResult<String> {
    dialogs::require(&app, &parent)?;
    let p = PathBuf::from(&parent);
    if !p.is_dir() {
        return Err("La carpeta no existeix".into());
    }
    let target = vault::unique(&p, &vault::safe_name(&name), "");
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    dialogs::approve(&app, &target);
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
fn close_vault(app: AppHandle, st: State<AppState>) {
    *st.watcher.lock().unwrap() = None;
    *st.vault.lock().unwrap() = None;
    save_config(&app, &Config::default());
}

#[tauri::command]
fn list_tree(st: State<AppState>) -> CmdResult<Vec<Node>> {
    with_vault(&st, |v| v.tree())
}
#[tauri::command]
fn read_doc(st: State<AppState>, path: String) -> CmdResult<String> {
    with_vault(&st, |v| v.read(&path))
}
#[tauri::command]
fn write_doc(st: State<AppState>, path: String, content: String) -> CmdResult<()> {
    with_vault(&st, |v| v.write(&path, &content))
}
#[tauri::command]
fn create_doc(st: State<AppState>, folder: String, title: String, content: String) -> CmdResult<String> {
    with_vault(&st, |v| v.create_doc(&folder, &title, &content))
}
#[tauri::command]
fn create_folder(st: State<AppState>, parent: String, name: String) -> CmdResult<String> {
    with_vault(&st, |v| v.create_folder(&parent, &name))
}
#[tauri::command]
fn rename_entry(st: State<AppState>, path: String, name: String) -> CmdResult<String> {
    with_vault(&st, |v| v.rename(&path, &name))
}
#[tauri::command]
fn move_entry(st: State<AppState>, path: String, dest: String) -> CmdResult<String> {
    with_vault(&st, |v| v.move_to(&path, &dest))
}
#[tauri::command]
fn list_versions(st: State<AppState>, doc: String) -> CmdResult<Vec<versions::Version>> {
    with_vault(&st, |v| v.list_versions(&doc))
}
#[tauri::command]
fn save_version(st: State<AppState>, doc: String, content: String, name: String, ts: String) -> CmdResult<Option<versions::Version>> {
    with_vault(&st, |v| v.save_version(&doc, &content, &name, &ts))
}
#[tauri::command]
fn read_version(st: State<AppState>, doc: String, id: String) -> CmdResult<String> {
    with_vault(&st, |v| v.read_version(&doc, &id))
}
#[tauri::command]
fn delete_version(st: State<AppState>, doc: String, id: String) -> CmdResult<()> {
    with_vault(&st, |v| v.delete_version(&doc, &id))
}
#[tauri::command]
fn trash_entry(st: State<AppState>, path: String) -> CmdResult<String> {
    with_vault(&st, |v| v.trash(&path))
}
#[tauri::command]
fn restore_entry(st: State<AppState>, trash: String, original: String) -> CmdResult<String> {
    with_vault(&st, |v| v.restore(&trash, &original))
}
#[tauri::command]
fn list_notes(st: State<AppState>) -> CmdResult<Vec<NoteFile>> {
    with_vault(&st, |v| v.list_notes())
}
#[tauri::command]
fn create_note(st: State<AppState>, content: String) -> CmdResult<String> {
    with_vault(&st, |v| v.create_note(&content))
}
#[tauri::command]
async fn search_folder(st: State<'_, AppState>, query: search::Query) -> CmdResult<search::Results> {
    let root = {
        let g = st.vault.lock().unwrap();
        g.as_ref().ok_or("No hi ha cap biblioteca oberta")?.root.clone()
    };
    tauri::async_runtime::spawn_blocking(move || search::search(&root, &query).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn read_docx(st: State<AppState>, path: String) -> CmdResult<String> {
    with_vault(&st, |v| v.read_docx(&path))
}
/// Un .docx o .pptx triat al diàleg d'obrir (fora de la biblioteca), en base64.
#[tauri::command]
fn read_external_docx(app: AppHandle, path: String) -> CmdResult<String> {
    use base64::Engine;
    dialogs::require(&app, &path)?;
    let p = PathBuf::from(&path);
    let low = path.to_lowercase();
    if !p.is_absolute() || !(low.ends_with(".docx") || low.ends_with(".pptx")) || !p.is_file() {
        return Err("Tria un document de Word (.docx) o una presentació de PowerPoint (.pptx)".into());
    }
    fs::read(&p).map(|b| base64::engine::general_purpose::STANDARD.encode(b)).map_err(|e| e.to_string())
}

/// Un document de text (.md) triat al diàleg d'obrir (fora de la biblioteca), per copiar-lo a dins.
#[tauri::command]
fn read_external_text(app: AppHandle, path: String) -> CmdResult<String> {
    dialogs::require(&app, &path)?;
    let p = PathBuf::from(&path);
    let low = path.to_lowercase();
    if !p.is_absolute() || !(low.ends_with(".md") || low.ends_with(".markdown") || low.ends_with(".txt")) || !p.is_file() {
        return Err("Tria un document de text (.md o .txt)".into());
    }
    fs::read_to_string(&p).map_err(|e| e.to_string())
}

#[tauri::command]
async fn link_index(st: State<'_, AppState>) -> CmdResult<Vec<links::DocLinks>> {
    with_vault(&st, |v| v.link_index())
}
#[tauri::command]
fn rewrite_links(st: State<AppState>, old: String, new: String) -> CmdResult<Vec<String>> {
    with_vault(&st, |v| v.rewrite_links(&old, &new))
}

/// Clona la biblioteca (només rutes) per fer feina llarga sense bloquejar la resta d'ordres.
fn vault_clone(st: &State<AppState>) -> CmdResult<Vault> {
    st.vault.lock().unwrap().clone().ok_or_else(|| "No hi ha cap biblioteca oberta".to_string())
}
#[tauri::command(async)]
fn sync_list(st: State<'_, AppState>, folder: String) -> CmdResult<Vec<syncfiles::SyncFile>> {
    vault_clone(&st)?.sync_list(&folder).map_err(|e| e.to_string())
}
#[tauri::command]
fn sync_free_path(st: State<AppState>, path: String, suffix: String) -> CmdResult<String> {
    with_vault(&st, |v| v.free_path(&path, &suffix))
}
#[tauri::command(async)]
fn drive_put(st: State<'_, AppState>, token: String, path: String, parent: Option<String>, id: Option<String>) -> CmdResult<String> {
    vault_clone(&st)?.drive_put(&token, &path, parent.as_deref(), id.as_deref()).map_err(|e| e.to_string())
}
#[tauri::command(async)]
fn drive_get(st: State<'_, AppState>, token: String, id: String, path: String, expect: Option<String>) -> CmdResult<String> {
    vault_clone(&st)?.drive_get(&token, &id, &path, expect.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_asset(app: AppHandle, st: State<AppState>, doc: String, src: String) -> CmdResult<String> {
    dialogs::require(&app, &src)?;
    with_vault(&st, |v| v.import_asset(&doc, &src))
}
#[tauri::command]
fn save_asset(st: State<AppState>, doc: String, name: String, data: String) -> CmdResult<String> {
    with_vault(&st, |v| v.save_asset(&doc, &name, &data))
}
#[tauri::command]
fn read_asset(st: State<AppState>, doc: String, src: String) -> CmdResult<String> {
    with_vault(&st, |v| v.read_asset(&doc, &src))
}
#[tauri::command]
fn list_signatures(st: State<AppState>) -> CmdResult<Vec<assets::SavedSignature>> {
    with_vault(&st, |v| v.list_signatures())
}
#[tauri::command]
fn save_signature(st: State<AppState>, name: String, role: String, place: String, data: String) -> CmdResult<assets::SavedSignature> {
    with_vault(&st, |v| v.save_signature(&name, &role, &place, &data))
}
#[tauri::command]
fn delete_signature(st: State<AppState>, id: String) -> CmdResult<()> {
    with_vault(&st, |v| v.delete_signature(&id))
}

/// Obre el diàleg d'impressió del sistema amb el contingut de la finestra (per desar a PDF).
#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> CmdResult<()> {
    window.print().map_err(|e| e.to_string())
}

/// Comprova la ruta d'un fitxer exportat i l'escriu de manera atòmica (fitxer temporal i reanomenat).
fn write_export(path: &str, allowed: &[&str], bytes: &[u8]) -> CmdResult<()> {
    let p = PathBuf::from(path);
    if !p.is_absolute() {
        return Err("Ruta d'exportació no vàlida".into());
    }
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !allowed.contains(&ext.as_str()) {
        return Err(format!("Només es poden exportar fitxers {}", allowed.iter().map(|e| format!(".{e}")).collect::<Vec<_>>().join(", ")));
    }
    let dir = p.parent().ok_or("Ruta d'exportació no vàlida")?;
    if !dir.is_dir() {
        return Err("La carpeta de destinació no existeix".into());
    }
    let tmp = dir.join(format!(".{}{}", p.file_name().unwrap().to_string_lossy(), TMP_SUFFIX));
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &p).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

/// Desa un fitxer exportat de text (HTML o Markdown) al lloc que l'usuari ha triat al diàleg «Desa».
#[tauri::command]
fn export_file(app: AppHandle, path: String, content: String) -> CmdResult<()> {
    dialogs::require(&app, &path)?;
    write_export(&path, &["html", "htm", "md", "markdown"], content.as_bytes())
}

/// Desa un fitxer exportat binari (Word o PowerPoint), que arriba en base64.
#[tauri::command]
fn export_binary(app: AppHandle, path: String, data: String) -> CmdResult<()> {
    use base64::Engine;
    dialogs::require(&app, &path)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|_| "Les dades del fitxer no són vàlides".to_string())?;
    write_export(&path, &["docx", "pptx"], &bytes)
}

/// Comptagotes del sistema: torna el color triat a la pantalla (`#rrggbb`), o res si es cancel·la.
#[tauri::command]
async fn pick_screen_color(app: AppHandle) -> CmdResult<Option<String>> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            eyedrop::sample(move |c| {
                let _ = tx.send(c);
            })
        })
        .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten()).await.map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("El comptagotes encara no està disponible en aquest sistema".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppState::default())
        .manage(drive::DriveState(std::sync::Mutex::new(None)))
        .manage(dialogs::Approved::default())
        .invoke_handler(tauri::generate_handler![
            save_pdf,
            import_pdf,
            last_vault,
            open_vault,
            make_library_dir,
            close_vault,
            list_tree,
            read_doc,
            write_doc,
            create_doc,
            create_folder,
            rename_entry,
            move_entry,
            trash_entry,
            restore_entry,
            list_notes,
            create_note,
            search_folder,
            print_page,
            pick_screen_color,
            export_file,
            export_binary,
            list_versions,
            ai_key_get,
            ai_key_set,
            save_version,
            read_version,
            delete_version,
            import_asset,
            save_asset,
            read_asset,
            list_signatures,
            save_signature,
            delete_signature,
            link_index,
            rewrite_links,
            read_docx,
            read_external_docx,
            drive::drive_status,
            drive::drive_set_client,
            drive::drive_set_api_key,
            drivepick::drive_pick,
            dialogs::pick_folder,
            zotero::zotero_search,
            papers::papers_search,
            paper_pdf,
            gfonts_list,
            gfont_install,
            fonts_installed,
            font_data,
            font_remove,
            dialogs::pick_file,
            dialogs::pick_save,
            drive::drive_connect,
            drive::drive_access_token,
            drive::drive_disconnect,
            sync_list,
            sync_free_path,
            drive_put,
            drive_get,
            read_external_text
        ])
        .run(tauri::generate_context!())
        .expect("error en iniciar Quire Notes");
}
