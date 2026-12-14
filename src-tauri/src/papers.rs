//! Cerca d'articles a OpenAlex (catàleg obert i gratuït de més de 250 milions de publicacions) i descàrrega
//! dels PDF d'accés obert a la biblioteca. Només es parla amb api.openalex.org (cerca) i, per baixar un PDF,
//! amb l'adreça d'accés obert que dona OpenAlex. No s'envia cap dada de l'usuari: només el text de la cerca.
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::Duration;

const UA: &str = "QuireNotes/0.1";
const MAX_PDF: u64 = 60 * 1024 * 1024;

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

const SELECT: &str = "id,doi,title,publication_year,type,authorships,primary_location,open_access,best_oa_location,cited_by_count,biblio";

/// L'adreça de la cerca. `oa`: només d'accés obert. `from`: publicats a partir d'aquest any.
pub fn search_url(q: &str, page: u32, oa: bool, from: Option<u32>, sort: &str, key: Option<&str>) -> String {
    let mut filters = vec![];
    if oa {
        filters.push("is_oa:true".to_string());
    }
    if let Some(y) = from.filter(|y| (1000..=3000).contains(y)) {
        filters.push(format!("from_publication_date:{y}-01-01"));
    }
    let mut u = format!("https://api.openalex.org/works?search={}&per-page=20&page={}&select={SELECT}", enc(q.trim()), page.clamp(1, 50));
    if !filters.is_empty() {
        u.push_str("&filter=");
        u.push_str(&filters.join(","));
    }
    if sort == "cited" {
        u.push_str("&sort=cited_by_count:desc");
    } else if sort == "recent" {
        u.push_str("&sort=publication_date:desc");
    }
    // La clau gratuïta d'OpenAlex de l'usuari (opcional): dona un pressupost diari propi en lloc del compartit.
    if let Some(k) = key.map(str::trim).filter(|k| !k.is_empty() && k.len() <= 80 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')) {
        u.push_str("&api_key=");
        u.push_str(k);
    }
    u
}

fn net_err(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(429, _) => "papers:limit".into(),
        ureq::Error::Status(code, _) => format!("El servidor ha respost amb un error ({code})."),
        ureq::Error::Transport(_) => "No s'ha pogut connectar. Comprova la connexió.".into(),
    }
}

#[tauri::command(async)]
pub fn papers_search(q: String, page: u32, oa: bool, from: Option<u32>, sort: String, key: Option<String>) -> Result<String, String> {
    if q.trim().is_empty() {
        return Ok("{\"results\":[],\"meta\":{\"count\":0}}".into());
    }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(20)).build();
    agent.get(&search_url(&q, page, oa, from, &sort, key.as_deref())).set("User-Agent", UA).call().map_err(net_err)?.into_string().map_err(|e| e.to_string())
}

/// Baixa un PDF d'accés obert a `<biblioteca>/<folder>/<name>.pdf` (sense trepitjar-ne cap). Torna la ruta relativa.
pub fn download_pdf(root: &Path, url: &str, folder: &str, name: &str) -> Result<String, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Adreça no vàlida".into());
    }
    let dir = crate::vault::resolve(root, folder).map_err(|e| e.to_string())?;
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(60)).redirects(8).build();
    let res = agent.get(url).set("User-Agent", UA).set("Accept", "application/pdf,*/*;q=0.5").call().map_err(net_err)?;
    let mut bytes = vec![];
    res.into_reader().take(MAX_PDF + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_PDF {
        return Err("El PDF és massa gran (més de 60 MB).".into());
    }
    // Moltes «adreces de PDF» porten a una pàgina web (amb un captcha o un formulari): només es desa si és un PDF de debò.
    if !bytes.starts_with(b"%PDF") {
        return Err("pdf:notpdf".into());
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = crate::vault::unique(&dir, &crate::vault::safe_name(name), ".pdf");
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(crate::vault::rel_of(root, &path))
}

/// Desa un PDF nou a `<biblioteca>/<folder>/<name>.pdf` sense trepitjar-ne cap (la còpia amb anotacions, o un PDF
/// de fora que s'afegeix a la biblioteca). Només si de debò és un PDF. Torna la ruta relativa.
pub fn save_pdf(root: &Path, folder: &str, name: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() as u64 > MAX_PDF * 4 {
        return Err("El PDF és massa gran (més de 240 MB).".into());
    }
    if !bytes.starts_with(b"%PDF") {
        return Err("pdf:notpdf".into());
    }
    let dir = crate::vault::resolve(root, folder).map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = crate::vault::unique(&dir, &crate::vault::safe_name(name), ".pdf");
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(crate::vault::rel_of(root, &path))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn adreca_de_cerca() {
        let u = search_url("machine learning & café", 2, true, Some(2020), "cited", None);
        assert!(u.starts_with("https://api.openalex.org/works?search=machine%20learning%20%26%20caf%C3%A9&per-page=20&page=2&select="));
        assert!(u.contains("&filter=is_oa:true,from_publication_date:2020-01-01"));
        assert!(u.ends_with("&sort=cited_by_count:desc"));
        assert!(!search_url("x", 1, false, None, "", None).contains("filter"));
        assert!(search_url("x", 1, false, None, "", Some("abc123")).ends_with("&api_key=abc123"));
        assert!(!search_url("x", 1, false, None, "", Some("a&b=c")).contains("api_key"), "una clau estranya no afegeix paràmetres");
        assert!(!search_url("x", 1, false, Some(5), "", None).contains("filter"), "un any absurd no filtra");
    }
    #[test]
    fn nomes_desa_pdfs() {
        let dir = std::env::temp_dir().join(format!("qn-pap-{}", std::process::id()));
        assert!(download_pdf(&dir, "file:///etc/passwd", "Articles", "x").is_err());
        assert!(download_pdf(&dir, "https://example.com/a.pdf", "../fora", "x").is_err());
        let _ = fs::remove_dir_all(dir);
    }
    #[test]
    fn desa_pdfs_sense_trepitjar() {
        let dir = std::env::temp_dir().join(format!("qn-save-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(save_pdf(&dir, "Articles", "A: b", b"%PDF-1.7 x").unwrap(), "Articles/A- b.pdf");
        assert_eq!(save_pdf(&dir, "Articles", "A: b", b"%PDF-1.7 y").unwrap(), "Articles/A- b 2.pdf");
        assert!(save_pdf(&dir, "Articles", "x", b"<html>").is_err());
        assert!(save_pdf(&dir, "../fora", "x", b"%PDF").is_err());
        let _ = fs::remove_dir_all(dir);
    }
    /// Fa servir la xarxa: `cargo test cerca_de_debo -- --ignored`.
    #[test]
    #[ignore]
    fn cerca_de_debo() {
        let r = papers_search("climate change adaptation".into(), 1, true, Some(2020), "".into(), None).unwrap();
        assert!(r.contains("\"results\""), "{}", &r[..200.min(r.len())]);
        let dir = std::env::temp_dir().join(format!("qn-pdf-{}", std::process::id()));
        let rel = download_pdf(&dir, "https://eprints.whiterose.ac.uk/169569/1/Aquaculture%20Review_Galappaththi%20et%20al%202020_RA.pdf", "Articles", "Galappaththi (2020) - Climate: adaptation").unwrap();
        assert_eq!(rel, "Articles/Galappaththi (2020) - Climate- adaptation.pdf");
        assert!(fs::read(dir.join(&rel)).unwrap().starts_with(b"%PDF"));
        let _ = fs::remove_dir_all(dir);
    }
}
