//! Debugging symbols generated for assemblies without their own (ADR 0015): the diagnostics
//! host writes a portable PDB of the decompiled assembly next to it (netcoredbg looks for a
//! PDB only there, under the name the assembly's CodeView entry gives) and extracts the C# it
//! embeds into `<explorer>/symbols/<assembly folder>/`, with a manifest (`symbols.json`).
//!
//! The debugger knows those sources by the PDB's document names (`Shop.Lib/Pricing.cs`,
//! relative), Baku by the extracted files: a breakpoint set in an extracted file goes to the
//! debugger under its document name ([`SymbolMap::to_adapter`]), and the frames the debugger
//! answers with a document name come back as the extracted file ([`SymbolMap::frames`]).
//!
//! A PDB is Baku's only while the manifest describes it (path, size, time): one rebuilt since
//! by the project is never removed, nor overwritten (the host refuses it, `symbolsExist`).

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::lsp::decompiled::assembly_folder;
use crate::Error;

/// Folder of the generated symbols, in the explorer's folder.
pub const SYMBOLS_FOLDER: &str = "symbols";
/// Manifest of a folder of generated symbols (written by the diagnostics host).
pub const MANIFEST: &str = "symbols.json";
/// `source.origin` of a frame Baku moved to an extracted file (DAP's free-form origin).
pub const ORIGIN: &str = "decompiled";

/// Symbols generated for an assembly, as the host's manifest describes them.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SymbolSet {
    /// Path of the assembly.
    pub assembly: String,
    pub name: String,
    pub version: String,
    /// The PDB written next to the assembly.
    pub pdb: String,
    pub pdb_size: u64,
    /// Last write of the PDB, in ms since the Unix epoch.
    pub pdb_written: i64,
    /// `ICSharpCode.Decompiler 11.2.0.10050`.
    pub decompiler: String,
    /// Number of source files extracted.
    pub documents: u32,
    /// Document of each top-level type with code (reflection name → name in the PDB).
    #[serde(default, skip_serializing)]
    pub types: BTreeMap<String, String>,
    /// Folder of the manifest, where the sources are (not stored: where it was read).
    #[serde(default, skip_deserializing)]
    pub folder: PathBuf,
}

/// Comparable form of a path: `/` separators, without case on Windows and macOS.
fn key(path: &str) -> String {
    let path = path.replace('\\', "/");
    if cfg!(any(windows, target_os = "macos")) {
        path.to_lowercase()
    } else {
        path
    }
}

/// The folder of an assembly's generated symbols.
pub fn folder(explorer: &Path, assembly: &Path) -> PathBuf {
    explorer
        .join(SYMBOLS_FOLDER)
        .join(assembly_folder(assembly))
}

/// The manifest of a folder, whatever the state of its PDB.
pub fn read(folder: &Path) -> Option<SymbolSet> {
    let text = std::fs::read_to_string(folder.join(MANIFEST)).ok()?;
    let mut set: SymbolSet = serde_json::from_str(&text).ok()?;
    set.folder = folder.to_path_buf();
    Some(set)
}

/// The generated symbols of an assembly, while its PDB is still the one Baku wrote.
pub fn of(explorer: &Path, assembly: &Path) -> Option<SymbolSet> {
    read(&folder(explorer, assembly)).filter(SymbolSet::is_current)
}

/// Every set of generated symbols whose PDB is still the one Baku wrote.
pub fn all(explorer: &Path) -> Vec<SymbolSet> {
    let Ok(entries) = std::fs::read_dir(explorer.join(SYMBOLS_FOLDER)) else {
        return Vec::new();
    };
    let mut sets: Vec<SymbolSet> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| read(&entry.path()))
        .filter(SymbolSet::is_current)
        .collect();
    sets.sort_by(|a, b| a.assembly.cmp(&b.assembly));
    sets
}

/// Removes an assembly's generated symbols: its PDB (only while it is Baku's) and its sources.
pub fn remove(explorer: &Path, assembly: &Path) -> Result<(), Error> {
    let folder = folder(explorer, assembly);
    if let Some(set) = read(&folder).filter(SymbolSet::is_current) {
        std::fs::remove_file(&set.pdb)?;
    }
    match std::fs::remove_dir_all(&folder) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

impl SymbolSet {
    /// The PDB is the one Baku wrote (same size, written within 2 s of the manifest's time:
    /// file systems keep times more or less precisely).
    pub fn is_current(&self) -> bool {
        let Ok(metadata) = std::fs::metadata(&self.pdb) else {
            return false;
        };
        let written = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as i64);
        metadata.len() == self.pdb_size && (written - self.pdb_written).abs() <= 2000
    }

    /// The extracted file of a document of the PDB.
    pub fn file_of(&self, document: &str) -> PathBuf {
        document
            .split(['/', '\\'])
            .fold(self.folder.clone(), |path, part| path.join(part))
    }

    /// The PDB's name of an extracted file, when it is one of this set.
    pub fn document_of(&self, file: &str) -> Option<&str> {
        let folder = key(&self.folder.to_string_lossy());
        let file = key(file);
        let relative = file
            .strip_prefix(folder.trim_end_matches('/'))?
            .strip_prefix('/')?;
        self.types
            .values()
            .find(|document| key(document) == relative)
            .map(String::as_str)
    }

    /// The extracted file of a top-level type (reflection name, `A.B`1+C` → `A.B`1`), when it
    /// has code.
    pub fn file_of_type(&self, type_name: &str) -> Option<PathBuf> {
        let outer = type_name.split('+').next().unwrap_or(type_name);
        self.types.get(outer).map(|document| self.file_of(document))
    }
}

/// The generated symbols a debug session knows, to translate the debugger's paths.
#[derive(Debug, Clone, Default)]
pub struct SymbolMap(Vec<SymbolSet>);

impl SymbolMap {
    pub fn new(sets: Vec<SymbolSet>) -> Self {
        Self(sets)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// The name the debugger knows an extracted file by; `None` for any other file.
    pub fn to_adapter(&self, path: &str) -> Option<String> {
        self.0
            .iter()
            .find_map(|set| set.document_of(path))
            .map(str::to_owned)
    }

    /// The extracted file of a document name the debugger answered, for a frame of `module`
    /// (its assembly's path, when known: two assemblies may have a document of the same name).
    pub fn from_adapter(&self, document: &str, module: Option<&str>) -> Option<PathBuf> {
        if Path::new(document).is_absolute() || document.starts_with('/') {
            return None;
        }
        let mut sets = self
            .0
            .iter()
            .filter(|set| set.types.values().any(|d| d == document));
        let found = match module {
            Some(module) => {
                let module = key(module);
                let candidates: Vec<&SymbolSet> = sets.collect();
                candidates
                    .iter()
                    .find(|set| key(&set.assembly) == module)
                    .or(candidates.first())
                    .copied()
            }
            None => sets.next(),
        }?;
        Some(found.file_of(document))
    }

    /// The frames of a `stackTrace` answer whose source is a generated document: moved to the
    /// extracted file, marked with [`ORIGIN`] (`modules`: module id → assembly path).
    pub fn frames(&self, body: &mut Value, modules: &HashMap<String, String>) {
        if self.is_empty() {
            return;
        }
        let Some(frames) = body.get_mut("stackFrames").and_then(Value::as_array_mut) else {
            return;
        };
        for frame in frames {
            let module = match frame.get("moduleId") {
                Some(Value::String(id)) => modules.get(id),
                Some(Value::Number(id)) => modules.get(&id.to_string()),
                _ => None,
            }
            .cloned();
            let Some(source) = frame.get_mut("source").and_then(Value::as_object_mut) else {
                continue;
            };
            let Some(document) = source.get("path").and_then(Value::as_str) else {
                continue;
            };
            if let Some(file) = self.from_adapter(document, module.as_deref()) {
                source.insert("path".into(), Value::String(file.display().to_string()));
                source.insert("origin".into(), Value::String(ORIGIN.into()));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A set as the host writes it, its PDB written for real.
    fn generated(explorer: &Path, assembly: &Path) -> SymbolSet {
        let pdb = assembly.with_extension("pdb");
        std::fs::write(&pdb, b"pdb").unwrap();
        let written = std::fs::metadata(&pdb)
            .unwrap()
            .modified()
            .unwrap()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        let folder = folder(explorer, assembly);
        std::fs::create_dir_all(folder.join("Shop.Lib")).unwrap();
        std::fs::write(folder.join("Shop.Lib/Pricing.cs"), "class Pricing {}").unwrap();
        let manifest = json!({
            "assembly": assembly.display().to_string(),
            "name": "Shop.Lib",
            "version": "1.0.0.0",
            "pdb": pdb.display().to_string(),
            "pdbSize": 3,
            "pdbWritten": written,
            "decompiler": "ICSharpCode.Decompiler 11.2.0.10050",
            "documents": 1,
            "types": { "Shop.Lib.Pricing": "Shop.Lib/Pricing.cs" },
        });
        std::fs::write(folder.join(MANIFEST), manifest.to_string()).unwrap();
        read(&folder).unwrap()
    }

    #[test]
    fn reads_and_removes_the_symbols_of_an_assembly() {
        let temp = tempfile::tempdir().unwrap();
        let explorer = temp.path().join("decompiled");
        let assembly = temp.path().join("Lib.dll");
        let set = generated(&explorer, &assembly);
        assert!(set.is_current());
        assert_eq!(of(&explorer, &assembly).unwrap().name, "Shop.Lib");
        assert_eq!(all(&explorer).len(), 1);
        assert_eq!(
            set.file_of_type("Shop.Lib.Pricing+Rule"),
            Some(set.folder.join("Shop.Lib").join("Pricing.cs"))
        );
        assert_eq!(set.file_of_type("Shop.Lib.Empty"), None);
        // A PDB rebuilt by the project is not Baku's any more: kept, and the set ignored.
        std::fs::write(&set.pdb, b"rebuilt pdb").unwrap();
        assert!(of(&explorer, &assembly).is_none());
        remove(&explorer, &assembly).unwrap();
        assert!(Path::new(&set.pdb).exists());
        assert!(!set.folder.exists());
        // Baku's own PDB goes with its sources.
        let set = generated(&explorer, &assembly);
        remove(&explorer, &assembly).unwrap();
        assert!(!Path::new(&set.pdb).exists());
        remove(&explorer, &assembly).unwrap();
    }

    #[test]
    fn translates_the_paths_of_the_debugger() {
        let temp = tempfile::tempdir().unwrap();
        let explorer = temp.path().join("decompiled");
        let assembly = temp.path().join("Lib.dll");
        let set = generated(&explorer, &assembly);
        let file = set.folder.join("Shop.Lib").join("Pricing.cs");
        let map = SymbolMap::new(vec![set]);
        assert_eq!(
            map.to_adapter(&file.display().to_string()).as_deref(),
            Some("Shop.Lib/Pricing.cs")
        );
        assert_eq!(map.to_adapter("/w/src/Program.cs"), None);
        let modules = HashMap::from([("m1".to_owned(), assembly.display().to_string())]);
        let mut body = json!({ "stackFrames": [
            { "id": 1, "name": "Shop.Lib.Pricing.Total()", "line": 9, "moduleId": "m1",
              "source": { "name": "Pricing.cs", "path": "Shop.Lib/Pricing.cs" } },
            { "id": 2, "name": "Program.<Main>$()", "line": 1,
              "source": { "name": "Program.cs", "path": "/w/App/Program.cs" } },
            { "id": 3, "name": "[External Code]", "line": 0 },
        ]});
        map.frames(&mut body, &modules);
        assert_eq!(
            body["stackFrames"][0]["source"]["path"],
            json!(file.display().to_string())
        );
        assert_eq!(body["stackFrames"][0]["source"]["origin"], json!(ORIGIN));
        assert_eq!(
            body["stackFrames"][1]["source"]["path"],
            json!("/w/App/Program.cs")
        );
        assert!(body["stackFrames"][1]["source"].get("origin").is_none());
        assert_eq!(map.from_adapter("Other/Thing.cs", None), None);
    }
}
