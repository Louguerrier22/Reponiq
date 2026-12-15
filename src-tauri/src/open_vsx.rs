use reqwest::{Client, Url};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
    time::Duration,
};
use tokio::sync::Semaphore;
use zip::ZipArchive;

const REGISTRY: &str = "open-vsx.org";
const CDN: &str = "openvsx.eclipsecontent.org";
const PAGE_SIZE: u32 = 12;
const MAX_OFFSET: u32 = 10_000 - PAGE_SIZE;
const MAX_METADATA_BYTES: usize = 512 * 1024;
const MAX_VSIX_BYTES: usize = 24 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES: usize = 4096;
const MAX_THEME_FILE_BYTES: usize = 1024 * 1024;
const MAX_THEME_READ_BYTES: usize = 12 * 1024 * 1024;
const MAX_VARIANTS: usize = 64;
const MAX_INCLUDE_DEPTH: usize = 8;
const UNAVAILABLE: &str = "Could not reach Open VSX. Try again in a moment.";
const INVALID_ARCHIVE: &str = "Open VSX returned an invalid theme archive.";
const NO_COLORS: &str = "This extension has no supported VS Code color themes.";

static REQUESTS: Semaphore = Semaphore::const_new(4);

#[derive(Serialize)]
pub(super) struct ThemeSearchResult {
    id: String,
    name: String,
    description: String,
}

#[derive(Deserialize)]
struct SearchResponse {
    extensions: Vec<SearchEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchEntry {
    namespace: String,
    name: String,
    display_name: Option<String>,
    description: Option<String>,
}

#[derive(Deserialize)]
struct ExtensionMetadata {
    files: ExtensionFiles,
}

#[derive(Deserialize)]
struct ExtensionFiles {
    download: String,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Light,
    Dark,
}

#[derive(Serialize)]
pub(super) struct VsCodeTheme {
    name: String,
    mode: Mode,
    colors: BTreeMap<String, String>,
}

fn extension_id(id: &str) -> Option<(&str, &str)> {
    let (namespace, name) = id.split_once('.')?;
    let valid = |part: &str, extra: &[u8]| {
        !part.is_empty()
            && part.len() <= 128
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || extra.contains(&b))
    };
    (valid(namespace, b"-+$~") && valid(name, b"-")).then_some((namespace, name))
}

fn safe_text(text: &str, max_chars: usize) -> String {
    text.trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(max_chars)
        .collect()
}

fn search_url(query: &str, page: u32) -> Result<Url, String> {
    let query = query.trim();
    if query.len() > 256 || query.chars().any(char::is_control) {
        return Err("Enter a theme search of up to 256 bytes.".into());
    }
    let offset = page
        .checked_mul(PAGE_SIZE)
        .filter(|offset| *offset <= MAX_OFFSET)
        .ok_or("This theme search page is out of range.")?;
    let mut url =
        Url::parse("https://open-vsx.org/api/-/search").expect("fixed Open VSX search URL");
    url.query_pairs_mut()
        .append_pair("query", query)
        .append_pair("category", "Themes")
        .append_pair("size", &PAGE_SIZE.to_string())
        .append_pair("offset", &offset.to_string());
    Ok(url)
}

fn parse_search(bytes: &[u8]) -> Result<Vec<ThemeSearchResult>, String> {
    let response: SearchResponse =
        serde_json::from_slice(bytes).map_err(|_| "Open VSX returned invalid search results.")?;
    Ok(response
        .extensions
        .into_iter()
        .filter_map(|entry| {
            let id = format!("{}.{}", entry.namespace, entry.name);
            extension_id(&id)?;
            let name = safe_text(entry.display_name.as_deref().unwrap_or_default(), 160);
            Some(ThemeSearchResult {
                id,
                name: if name.is_empty() { entry.name } else { name },
                description: safe_text(entry.description.as_deref().unwrap_or_default(), 500),
            })
        })
        .take(PAGE_SIZE as usize)
        .collect())
}

fn archive_url(url: &Url) -> bool {
    url.scheme() == "https"
        && matches!(url.host_str(), Some(REGISTRY | CDN))
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.path().ends_with(".vsix")
}

fn download_url(metadata: &[u8]) -> Result<Url, String> {
    let metadata: ExtensionMetadata = serde_json::from_slice(metadata)
        .map_err(|_| "Open VSX returned invalid extension metadata.")?;
    Url::parse(&metadata.files.download)
        .ok()
        .filter(archive_url)
        .ok_or_else(|| "Open VSX did not provide a supported theme download.".into())
}

fn client() -> Result<Client, String> {
    Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() <= 2
                && attempt.previous().iter().all(archive_url)
                && archive_url(attempt.url())
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| UNAVAILABLE.into())
}

async fn download(client: &Client, url: Url, limit: usize) -> Result<Vec<u8>, String> {
    let mut response = client.get(url).send().await.map_err(|_| UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            404 => "Could not find this theme on Open VSX.",
            429 => "Open VSX is receiving too many requests. Try again in a moment.",
            _ => UNAVAILABLE,
        }
        .into());
    }
    let too_large = "The Open VSX response is too large.";
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err(too_large.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
        if chunk.len() > limit - bytes.len() {
            return Err(too_large.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[tauri::command]
pub(super) async fn search_vscode_themes(
    query: String,
    page: u32,
) -> Result<Vec<ThemeSearchResult>, String> {
    let url = search_url(&query, page)?;
    let _permit = REQUESTS
        .try_acquire()
        .map_err(|_| "Open VSX is busy. Try again in a moment.")?;
    parse_search(&download(&client()?, url, MAX_METADATA_BYTES).await?)
}

#[tauri::command]
pub(super) async fn load_vscode_themes(id: String) -> Result<Vec<VsCodeTheme>, String> {
    let (namespace, name) = extension_id(&id).ok_or("The Open VSX extension ID is invalid.")?;
    let mut url = Url::parse("https://open-vsx.org/api").expect("fixed Open VSX API URL");
    url.path_segments_mut()
        .expect("HTTPS URL accepts path segments")
        .extend([namespace, name]);
    let permit = REQUESTS
        .try_acquire()
        .map_err(|_| "Open VSX is busy. Try again in a moment.")?;
    let client = client()?;
    let metadata = download(&client, url, MAX_METADATA_BYTES).await?;
    let bytes = download(&client, download_url(&metadata)?, MAX_VSIX_BYTES).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        parse_vsix(bytes)
    })
    .await
    .map_err(|_| "Could not read the Open VSX theme archive.")?
}

#[derive(Deserialize)]
struct Manifest {
    contributes: Option<Contributions>,
}

#[derive(Deserialize)]
struct Contributions {
    #[serde(default)]
    themes: Vec<ThemeContribution>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThemeContribution {
    label: Option<String>,
    ui_theme: String,
    path: String,
}

#[derive(Deserialize)]
struct ThemeDocument {
    name: Option<String>,
    include: Option<String>,
    #[serde(default)]
    colors: BTreeMap<String, Option<String>>,
}

fn archive_path(parent: &str, relative: &str) -> Option<String> {
    if relative.is_empty()
        || relative.len() > 512
        || relative.starts_with('/')
        || relative.contains(['\\', ':'])
        || relative.chars().any(char::is_control)
    {
        return None;
    }
    let mut components = parent
        .split('/')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>();
    for part in relative.split('/') {
        match part {
            "." | "" => {}
            ".." => {
                components.pop()?;
            }
            _ => components.push(part),
        }
    }
    (!components.is_empty()).then(|| components.join("/"))
}

struct ThemeArchive {
    zip: ZipArchive<Cursor<Vec<u8>>>,
    remaining: usize,
}

impl ThemeArchive {
    fn json<T: DeserializeOwned>(&mut self, path: &str) -> Result<T, String> {
        let entry = self
            .zip
            .by_name(&format!("extension/{path}"))
            .map_err(|_| INVALID_ARCHIVE)?;
        let limit = self.remaining.min(MAX_THEME_FILE_BYTES);
        if !entry.is_file() || entry.size() > limit as u64 {
            return Err(INVALID_ARCHIVE.into());
        }
        let mut bytes = Vec::new();
        let read = entry.take(limit as u64 + 1).read_to_end(&mut bytes);
        self.remaining = self.remaining.saturating_sub(bytes.len());
        if read.is_err() || bytes.len() > limit {
            return Err(INVALID_ARCHIVE.into());
        }
        parse_jsonc(&bytes)
    }

    fn palette(&mut self, path: &str, chain: &mut Vec<String>) -> Result<ThemeDocument, String> {
        if chain.len() >= MAX_INCLUDE_DEPTH || chain.iter().any(|seen| seen == path) {
            return Err(INVALID_ARCHIVE.into());
        }
        let mut theme: ThemeDocument = self.json(path)?;
        if let Some(include) = &theme.include {
            let parent = path.rsplit_once('/').map_or("", |(parent, _)| parent);
            let path_to_include = archive_path(parent, include).ok_or(INVALID_ARCHIVE)?;
            chain.push(path.to_owned());
            let inherited = self.palette(&path_to_include, chain)?;
            chain.pop();
            let child = std::mem::take(&mut theme.colors);
            theme.colors = inherited.colors;
            theme.colors.extend(child);
        }
        Ok(theme)
    }
}

fn parse_jsonc<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    std::str::from_utf8(bytes).map_err(|_| INVALID_ARCHIVE)?;
    let mut input = bytes.iter().copied().peekable();
    let mut output = Vec::with_capacity(bytes.len());
    let mut previous = None;
    let mut trailing = None;
    while let Some(byte) = input.next() {
        match byte {
            b' ' | b'\t' | b'\n' | b'\r' => {
                output.push(byte);
                continue;
            }
            b'/' if input.next_if_eq(&b'/').is_some() => {
                while input
                    .next_if(|byte| !matches!(byte, b'\n' | b'\r'))
                    .is_some()
                {}
                output.push(b' ');
                continue;
            }
            b'/' if input.next_if_eq(&b'*').is_some() => {
                loop {
                    match input.next() {
                        Some(b'*') if input.next_if_eq(&b'/').is_some() => break,
                        Some(_) => {}
                        None => return Err(INVALID_ARCHIVE.into()),
                    }
                }
                output.push(b' ');
                continue;
            }
            b'"' => {
                output.push(byte);
                loop {
                    let byte = input.next().ok_or(INVALID_ARCHIVE)?;
                    output.push(byte);
                    match byte {
                        b'\\' => output.push(input.next().ok_or(INVALID_ARCHIVE)?),
                        b'"' => break,
                        _ => {}
                    }
                }
            }
            b'}' | b']' => {
                if let Some(comma) = trailing {
                    output[comma] = b' ';
                }
                output.push(byte);
            }
            _ => output.push(byte),
        }
        trailing = (byte == b','
            && matches!(
                previous,
                Some(b'"' | b'}' | b']' | b'0'..=b'9' | b'e' | b'l')
            ))
        .then(|| output.len() - 1);
        previous = Some(byte);
    }
    serde_json::from_slice(&output).map_err(|_| INVALID_ARCHIVE.into())
}

fn check_directory(bytes: &[u8]) -> bool {
    // Only single-volume ZIP32 packages are needed. Bound the index before zip allocates it.
    if bytes.len() > MAX_VSIX_BYTES || bytes.len() < 22 {
        return false;
    }
    let first = bytes.len().saturating_sub(22 + u16::MAX as usize);
    let Some(offset) = bytes[first..]
        .windows(4)
        .rposition(|marker| marker == b"PK\x05\x06")
    else {
        return false;
    };
    let end = first + offset;
    let footer = &bytes[end..];
    let short = |data: &[u8], at: usize| u16::from_le_bytes([data[at], data[at + 1]]) as usize;
    if footer.len() < 22
        || footer.len() != 22 + short(footer, 20)
        || footer[4..8] != [0; 4]
        || (end >= 20 && &bytes[end - 20..end - 16] == b"PK\x06\x07")
    {
        return false;
    }
    let count = short(footer, 10);
    let start = u32::from_le_bytes(footer[16..20].try_into().unwrap()) as usize;
    let length = u32::from_le_bytes(footer[12..16].try_into().unwrap()) as usize;
    if count > MAX_ARCHIVE_ENTRIES
        || short(footer, 8) != count
        || start.checked_add(length) != Some(end)
    {
        return false;
    }
    let mut directory = &bytes[start..end];
    for _ in 0..count {
        if directory.len() < 46 || !directory.starts_with(b"PK\x01\x02") {
            return false;
        }
        let size = 46 + short(directory, 28) + short(directory, 30) + short(directory, 32);
        let Some(rest) = directory.get(size..) else {
            return false;
        };
        directory = rest;
    }
    directory.is_empty()
}

fn parse_vsix(bytes: Vec<u8>) -> Result<Vec<VsCodeTheme>, String> {
    if !check_directory(&bytes) {
        return Err(INVALID_ARCHIVE.into());
    }
    let zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID_ARCHIVE)?;
    if zip.len() > MAX_ARCHIVE_ENTRIES {
        return Err(INVALID_ARCHIVE.into());
    }
    let mut archive = ThemeArchive {
        zip,
        remaining: MAX_THEME_READ_BYTES,
    };
    let manifest: Manifest = archive.json("package.json")?;
    let contributions = manifest.contributes.ok_or(NO_COLORS)?;
    if contributions.themes.len() > MAX_VARIANTS {
        return Err("This Open VSX extension has too many theme variants.".into());
    }
    let themes = contributions
        .themes
        .into_iter()
        .filter_map(|contribution| {
            let mode = match contribution.ui_theme.as_str() {
                "vs" | "hc-light" => Mode::Light,
                "vs-dark" | "hc-black" => Mode::Dark,
                _ => return None,
            };
            let path = archive_path("", &contribution.path)?;
            let theme = archive.palette(&path, &mut Vec::new()).ok()?;
            let label = contribution
                .label
                .as_deref()
                .filter(|label| !label.starts_with('%'));
            let filename = path.rsplit('/').next()?;
            let stem = filename.rsplit_once('.').map_or(filename, |(stem, _)| stem);
            let name = [label, theme.name.as_deref(), Some(stem)]
                .into_iter()
                .flatten()
                .map(|name| safe_text(name, 120))
                .find(|name| !name.is_empty())?;
            let colors: BTreeMap<_, _> = theme
                .colors
                .into_iter()
                .filter_map(|(name, color)| {
                    let color = color?;
                    let hex = color.strip_prefix('#')?;
                    (name.len() <= 128
                        && !name.chars().any(char::is_control)
                        && matches!(hex.len(), 3 | 4 | 6 | 8)
                        && hex.bytes().all(|b| b.is_ascii_hexdigit()))
                    .then_some((name, color))
                })
                .collect();
            (!colors.is_empty()).then_some(VsCodeTheme { name, mode, colors })
        })
        .collect::<Vec<_>>();
    if themes.is_empty() {
        return Err(NO_COLORS.into());
    }
    Ok(themes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;

    fn vsix(files: &[(&str, &str)]) -> Vec<u8> {
        let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, contents) in files {
            archive.start_file(*name, options).unwrap();
            archive.write_all(contents.as_bytes()).unwrap();
        }
        archive.finish().unwrap().into_inner()
    }

    #[test]
    fn rejects_large_directories_before_building_the_index() {
        let names: Vec<_> = (0..=MAX_ARCHIVE_ENTRIES)
            .map(|i| format!("extension/file{i}"))
            .collect();
        let files: Vec<_> = names.iter().map(|name| (name.as_str(), "")).collect();
        assert!(check_directory(&vsix(&files[..MAX_ARCHIVE_ENTRIES])));
        assert!(!check_directory(&vsix(&files)));
    }

    #[test]
    fn loads_manifest_variants_and_inherits_jsonc_colors() {
        let bytes = vsix(&[
            (
                "extension/package.json",
                r#"{"contributes":{"themes":[
                {"label":"Sample Dark","uiTheme":"vs-dark","path":"./themes/night.json"},
                {"label":"Sample Light","uiTheme":"hc-light","path":"./themes/day.json"}
            ]}}"#,
            ),
            (
                "extension/themes/night.json",
                r##"{
                // Override an inherited value.
                "include": "../base.json",
                "colors": { "editor.background": "#123", "button.foreground": null, },
                "tokenColors": [
                    {"name":"keep /* literal */ and // literal", "scope":"ignored",},
                ],
            }"##,
            ),
            (
                "extension/themes/day.json",
                r##"{"colors":{"editor.background":"#fff"}}"##,
            ),
            (
                "extension/base.json",
                r##"{"colors":{
                "editor.background":"#000",
                "editor.foreground":"#abc",
                "button.foreground":"#def"
            }}"##,
            ),
        ]);
        let themes = parse_vsix(bytes).unwrap();
        assert_eq!(
            serde_json::to_value(themes).unwrap(),
            serde_json::json!([
                {"name":"Sample Dark","mode":"dark","colors":{
                    "editor.background":"#123","editor.foreground":"#abc"
                }},
                {"name":"Sample Light","mode":"light","colors":{"editor.background":"#fff"}}
            ])
        );
    }

    #[test]
    fn maps_open_vsx_search_to_stable_ids_and_zero_based_pages() {
        let url = search_url(" A&B ", 2).unwrap();
        assert_eq!(
            url.as_str(),
            "https://open-vsx.org/api/-/search?query=A%26B&category=Themes&size=12&offset=24"
        );
        assert!(search_url("", u32::MAX).is_err());
        let result = parse_search(br#"{"extensions":[
            {"namespace":"enkia","name":"tokyo-night","displayName":"Tokyo Night","description":"Dark and light"},
            {"namespace":"Sample","name":"second-theme","displayName":null},
            {"namespace":"bad/path","name":"untrusted"}
        ]}"#).unwrap();
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            serde_json::json!([
                {"id":"enkia.tokyo-night","name":"Tokyo Night","description":"Dark and light"},
                {"id":"Sample.second-theme","name":"second-theme","description":""}
            ])
        );
    }

    #[test]
    fn accepts_only_trusted_https_vsix_downloads() {
        for (url, expected) in [
            (
                "https://open-vsx.org/api/sample/palette/1.0.0/file/sample.palette.vsix",
                true,
            ),
            (
                "https://openvsx.eclipsecontent.org/sample/palette/1.0.0/sample.palette.vsix",
                true,
            ),
            ("http://open-vsx.org/sample.vsix", false),
            ("https://open-vsx.org.example.com/sample.vsix", false),
            ("https://user@open-vsx.org/sample.vsix", false),
            ("https://open-vsx.org:444/sample.vsix", false),
            ("https://open-vsx.org/api/-/search", false),
        ] {
            let metadata = serde_json::json!({"files":{"download":url}});
            assert_eq!(
                download_url(&serde_json::to_vec(&metadata).unwrap()).is_ok(),
                expected
            );
        }
    }

    #[test]
    fn returns_usable_variants_alongside_unsupported_ones() {
        let large = " ".repeat(MAX_THEME_FILE_BYTES + 1);
        let bytes = vsix(&[
            (
                "extension/package.json",
                r#"{"contributes":{"themes":[
                {"label":"Outside","uiTheme":"vs-dark","path":"themes/outside.json"},
                {"label":"Cycle","uiTheme":"vs-dark","path":"themes/cycle.json"},
                {"label":"Large","uiTheme":"vs-dark","path":"themes/large.json"},
                {"label":"Supported","uiTheme":"vs-dark","path":"themes/supported.json"}
            ]}}"#,
            ),
            (
                "extension/themes/outside.json",
                r#"{"include": "../../outside.json"}"#,
            ),
            (
                "outside.json",
                r##"{"colors":{"editor.background":"#123"}}"##,
            ),
            (
                "extension/themes/cycle.json",
                r#"{"include":"./cycle.json"}"#,
            ),
            ("extension/themes/large.json", &large),
            (
                "extension/themes/supported.json",
                r##"{
                "colors":{"editor.background":"#1234","editor.foreground":"var(--accent)"}
            }"##,
            ),
        ]);
        let themes = parse_vsix(bytes).unwrap();
        assert_eq!(
            serde_json::to_value(themes).unwrap(),
            serde_json::json!([
                {"name":"Supported","mode":"dark","colors":{"editor.background":"#1234"}}
            ])
        );
    }

    #[test]
    fn jsonc_keeps_escaped_strings_intact_and_rejects_incomplete_documents() {
        let decoded: serde_json::Value = parse_jsonc(
            br#"{
            "name":"An \"escaped quote\" and a // literal",
            "data":[true /* a comment */, null, 1.5, false,],
        }"#,
        )
        .unwrap();
        assert_eq!(decoded["name"], "An \"escaped quote\" and a // literal");
        assert_eq!(decoded["data"], serde_json::json!([true, null, 1.5, false]));
        for invalid in ["[1,,]", "{,}", "{/* unterminated", "tr/* comment */ue"] {
            assert!(parse_jsonc::<serde_json::Value>(invalid.as_bytes()).is_err());
        }
    }

    #[tokio::test]
    #[ignore = "uses the public Open VSX registry"]
    async fn loads_a_published_open_vsx_theme() {
        let results = search_vscode_themes("Tokyo Night".into(), 0).await.unwrap();
        assert!(results
            .iter()
            .any(|result| result.id == "enkia.tokyo-night"));
        let themes = load_vscode_themes("enkia.tokyo-night".into())
            .await
            .unwrap();
        assert!(themes.iter().any(|theme| {
            theme.name == "Tokyo Night"
                && matches!(theme.mode, Mode::Dark)
                && theme.colors.contains_key("editor.background")
        }));
        assert!(themes.iter().any(|theme| matches!(theme.mode, Mode::Light)));
    }
}
