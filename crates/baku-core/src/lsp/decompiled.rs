//! Documents of compiled assemblies (issue #78, ADR 0015): what Roslyn LS answers when go to
//! definition, implementation or peek reaches a symbol of a framework or NuGet assembly, and the
//! original sources downloaded by SourceLink (`crate::sourcelink`).
//!
//! Roslyn writes such a document into its `MetadataAsSource` folder of the temporary directory
//! (`<temp>/MetadataAsSource/<guid>/DecompilationMetadataAsSourceFileProvider/<guid>/Console.cs`
//! with 5.13) and answers a `file:` location there. The UI opens it read-only, outside the
//! workspace (`decompiled:` locations, src/lib/decompiled.ts), and reads it with [`read`]: only
//! files under that folder or under Baku's SourceLink cache, never another path. Its header says
//! where the code comes from:
//!
//! ```text
//! #region Assembly System.Console, Version=8.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a
//! // /usr/lib/dotnet/packs/Microsoft.NETCore.App.Ref/8.0.22/ref/net8.0/System.Console.dll
//! // Decompiled with ICSharpCode.Decompiler 9.1.0.7988
//! #endregion
//! ```
//!
//! Without the decompiler line it is the metadata view (signatures only, decompiled sources
//! turned off); without the region at all, a source embedded in the PDB or found on disk.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// Folder of Roslyn's documents in the temporary directory (`MetadataAsSource`).
pub const FOLDER: &str = "MetadataAsSource";

/// Largest document read (a decompiled type of thousands of members stays far below).
const MAX_SIZE: u64 = 16 * 1024 * 1024;

/// Where the text of an assembly's document comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OriginKind {
    /// C# decompiled by ICSharpCode.Decompiler (inside Roslyn LS).
    Decompiled,
    /// Signatures only (decompiled sources turned off).
    Metadata,
    /// The original source, embedded in the PDB or found on disk where the PDB says.
    Embedded,
    /// The original source downloaded from the repository named by the PDB (SourceLink).
    SourceLink,
}

/// What a document of an assembly says about itself (its header), for the banner of its tab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Origin {
    pub kind: Option<OriginKind>,
    /// Assembly name (`System.Console`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assembly: Option<String>,
    /// Assembly version (`8.0.0.0`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Path of the assembly file the document comes from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// Decompiler named by the header (`ICSharpCode.Decompiler 9.1.0.7988`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decompiler: Option<String>,
    /// Metadata name of the first type of the document (`System.Collections.Generic.List`1`),
    /// to find its source files in the PDB.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub type_name: Option<String>,
    /// Address of a SourceLink document.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// A source of the symbols Baku generated for its assembly (`crate::symbols`): the
    /// debugger stops in it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub debuggable: bool,
}

/// A read-only document of an assembly: its text and where it comes from.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalDocument {
    pub text: String,
    pub origin: Origin,
}

/// The path is in a `MetadataAsSource` folder (by its components: Roslyn's answers, before any
/// check of the file itself).
pub fn is_metadata_path(path: &Path) -> bool {
    path.is_absolute()
        && path
            .components()
            .any(|c| c.as_os_str().eq_ignore_ascii_case(FOLDER))
}

/// Roslyn's folder for this process (`<temp>/MetadataAsSource`): the server inherits Baku's
/// environment, so the same temporary directory.
pub fn metadata_folder() -> PathBuf {
    std::env::temp_dir().join(FOLDER)
}

fn regex(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid pattern"))
}

/// Header of a document written by Roslyn: assembly, version, file, decompiler, first type.
pub fn origin_of(text: &str) -> Origin {
    static REGION: OnceLock<Regex> = OnceLock::new();
    static NAMESPACE: OnceLock<Regex> = OnceLock::new();
    static TYPE: OnceLock<Regex> = OnceLock::new();
    let mut origin = Origin::default();
    let head: String = text.lines().take(12).collect::<Vec<_>>().join("\n");
    let region = regex(
        &REGION,
        r"(?m)^#region Assembly ([^,\r\n]+)(?:, Version=([^,\r\n]+))?[^\r\n]*\r?\n((?://[^\r\n]*\r?\n)*)#endregion",
    );
    if let Some(found) = region.captures(&head) {
        origin.assembly = Some(found[1].trim().to_owned());
        origin.version = found.get(2).map(|v| v.as_str().trim().to_owned());
        for comment in found[3].lines() {
            let line = comment.trim_start_matches('/').trim();
            if let Some(decompiler) = line.strip_prefix("Decompiled with ") {
                origin.decompiler = Some(decompiler.trim().to_owned());
            } else if origin.file.is_none() && !line.is_empty() && line != "location unknown" {
                origin.file = Some(line.to_owned());
            }
        }
        origin.kind = Some(if origin.decompiler.is_some() {
            OriginKind::Decompiled
        } else {
            OriginKind::Metadata
        });
    } else if let Some(decompiler) = head
        .lines()
        .next()
        .and_then(|line| line.trim().strip_prefix("// PDB and source generated by "))
    {
        // A source of a PDB ICSharpCode.Decompiler wrote (Baku's generated symbols).
        origin.kind = Some(OriginKind::Decompiled);
        origin.decompiler = Some(decompiler.trim().to_owned());
    } else {
        origin.kind = Some(OriginKind::Embedded);
    }
    // The first type of the document, after its namespace (file-scoped or block).
    let namespace = regex(&NAMESPACE, r"(?m)^\s*namespace\s+([A-Za-z_][\w.]*)");
    let declaration = regex(
        &TYPE,
        r"(?m)^\s*(?:(?:public|internal|private|protected|static|sealed|abstract|partial|readonly|ref|unsafe|new|file)\s+)*(?:class|struct|interface|enum|record(?:\s+struct|\s+class)?|delegate\s+[^(;=]*?)\s+@?([A-Za-z_]\w*)\s*(<[^>{(]*>)?",
    );
    if let Some(found) = declaration.captures(text) {
        let at = found.get(0).map_or(0, |m| m.start());
        let space = namespace
            .captures_iter(&text[..at])
            .last()
            .map(|c| c[1].to_owned());
        let arity = found
            .get(2)
            .map(|g| g.as_str().matches(',').count() + 1)
            .map(|n| format!("`{n}"))
            .unwrap_or_default();
        let name = format!("{}{arity}", &found[1]);
        origin.type_name = Some(match space {
            Some(space) => format!("{space}.{name}"),
            None => name,
        });
    }
    origin
}

/// `inside` is under `folder` once both are resolved (links, `..`), and `folder` exists.
fn under(inside: &Path, folder: &Path) -> bool {
    match (inside.canonicalize(), folder.canonicalize()) {
        (Ok(inside), Ok(folder)) => inside.starts_with(folder),
        _ => false,
    }
}

/// Reads a document of an assembly: a file of Roslyn's `MetadataAsSource` folder, or of the
/// SourceLink cache (`sourcelink`, with its `.origin.json`). Any other path is refused
/// (`outside-workspace`): the UI cannot read arbitrary files through it.
pub fn read(path: &Path, sourcelink: &Path) -> Result<ExternalDocument, Error> {
    read_in(path, &metadata_folder(), sourcelink, None)
}

/// [`read`], and the documents of the assembly explorer (`explorer`, see [`explorer_document`]).
pub fn read_with_explorer(
    path: &Path,
    sourcelink: &Path,
    explorer: &Path,
) -> Result<ExternalDocument, Error> {
    read_in(path, &metadata_folder(), sourcelink, Some(explorer))
}

/// Folder of the assembly explorer's documents in Baku's cache (ADR 0015, P2-M8).
pub const EXPLORER_FOLDER: &str = "decompiled";

/// A name made safe for every file system.
fn safe(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect()
}

/// The folder of an assembly in Baku's cache: `<file stem>-<hash of its path>`.
pub(crate) fn assembly_folder(assembly: &Path) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    assembly.hash(&mut hasher);
    let stem = assembly
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    format!("{}-{:08x}", safe(&stem), hasher.finish() as u32)
}

/// Where the assembly explorer writes a decompiled type or member: `<explorer>/<assembly file
/// stem>-<hash of its path>/<namespace>/<type>[.<member>-<token>].cs` (`.il` for IL; the tab
/// shows the type's own name), names made safe for every file system. The header written by the diagnostics host makes it a `decompiled`
/// document like Roslyn's.
pub fn explorer_document(
    explorer: &Path,
    assembly: &Path,
    type_name: &str,
    member: Option<(&str, i32)>,
    language: &str,
) -> PathBuf {
    let folder = assembly_folder(assembly);
    // `N.Outer`1+Inner`: the namespace is before the last dot of the outermost type.
    let outer = type_name.split('+').next().unwrap_or(type_name);
    let (namespace, short) = match outer.rfind('.') {
        Some(dot) => (&type_name[..dot], &type_name[dot + 1..]),
        None => ("", type_name),
    };
    let mut name = safe(short);
    if let Some((member, token)) = member {
        name = format!("{name}.{}-{token:08x}", safe(member));
    }
    let extension = if language == "il" { "il" } else { "cs" };
    let folder = explorer.join(folder);
    let folder = if namespace.is_empty() {
        folder.join("-")
    } else {
        folder.join(safe(namespace))
    };
    folder.join(format!("{name}.{extension}"))
}

fn read_in(
    path: &Path,
    metadata: &Path,
    sourcelink: &Path,
    explorer: Option<&Path>,
) -> Result<ExternalDocument, Error> {
    let cached = under(path, sourcelink);
    if !cached && !under(path, metadata) && !explorer.is_some_and(|e| under(path, e)) {
        return Err(Error::new(ErrorCode::OutsideWorkspace).subject(path.display().to_string()));
    }
    let size = std::fs::metadata(path)?.len();
    if size > MAX_SIZE {
        return Err(Error::new(ErrorCode::TooLarge).subject(path.display().to_string()));
    }
    let bytes = std::fs::read(path)?;
    // UTF-8 (with or without BOM) as Roslyn writes; an embedded source may be in another
    // encoding: replaced characters rather than a failure, the document is read-only.
    let text =
        String::from_utf8_lossy(bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes)).into_owned();
    let mut origin = if cached {
        crate::sourcelink::origin_of_cached(path).unwrap_or(Origin {
            kind: Some(OriginKind::SourceLink),
            ..Origin::default()
        })
    } else {
        origin_of(&text)
    };
    if let Some(set) = explorer.and_then(|explorer| symbols_of(path, explorer)) {
        origin.assembly = Some(set.name);
        origin.version = Some(set.version);
        origin.file = Some(set.assembly);
        origin.debuggable = true;
    }
    Ok(ExternalDocument { text, origin })
}

/// The generated symbols a file of the explorer's folder is a source of
/// (`<explorer>/symbols/<assembly folder>/…`, `crate::symbols`).
fn symbols_of(path: &Path, explorer: &Path) -> Option<crate::symbols::SymbolSet> {
    let root = explorer
        .join(crate::symbols::SYMBOLS_FOLDER)
        .canonicalize()
        .ok()?;
    let relative = path.canonicalize().ok()?;
    let relative = relative.strip_prefix(&root).ok()?;
    let folder = relative.components().next()?;
    crate::symbols::read(&root.join(folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DECOMPILED: &str = "#region Assembly System.Console, Version=8.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a
// /usr/lib/dotnet/packs/Microsoft.NETCore.App.Ref/8.0.22/ref/net8.0/System.Console.dll
// Decompiled with ICSharpCode.Decompiler 9.1.0.7988
#endregion

using System.IO;

namespace System;

[UnsupportedOSPlatform(\"browser\")]
public static class Console
{
    public static void WriteLine(string? value)
    {
        throw null;
    }
}
";

    #[test]
    fn reads_the_header_of_a_decompiled_document() {
        let origin = origin_of(DECOMPILED);
        assert_eq!(origin.kind, Some(OriginKind::Decompiled));
        assert_eq!(origin.assembly.as_deref(), Some("System.Console"));
        assert_eq!(origin.version.as_deref(), Some("8.0.0.0"));
        assert_eq!(
            origin.file.as_deref(),
            Some("/usr/lib/dotnet/packs/Microsoft.NETCore.App.Ref/8.0.22/ref/net8.0/System.Console.dll")
        );
        assert_eq!(
            origin.decompiler.as_deref(),
            Some("ICSharpCode.Decompiler 9.1.0.7988")
        );
        assert_eq!(origin.type_name.as_deref(), Some("System.Console"));
    }

    #[test]
    fn metadata_embedded_and_generic_types() {
        let metadata = "#region Assembly Newtonsoft.Json, Version=13.0.0.0, Culture=neutral\r\n// C:\\Users\\me\\.nuget\\packages\\newtonsoft.json\\13.0.3\\lib\\net6.0\\Newtonsoft.Json.dll\r\n#endregion\r\n\r\nnamespace Newtonsoft.Json.Linq\r\n{\r\n    public sealed class JArray<T, U> : JContainer\r\n    {\r\n    }\r\n}\r\n";
        let origin = origin_of(metadata);
        assert_eq!(origin.kind, Some(OriginKind::Metadata));
        assert_eq!(origin.version.as_deref(), Some("13.0.0.0"));
        assert!(origin
            .file
            .as_deref()
            .unwrap()
            .ends_with("Newtonsoft.Json.dll"));
        assert_eq!(
            origin.type_name.as_deref(),
            Some("Newtonsoft.Json.Linq.JArray`2")
        );
        let embedded = "// Licensed to the .NET Foundation.\nnamespace Contoso;\n\ninternal record struct Money<T>(T Amount);\n";
        let origin = origin_of(embedded);
        assert_eq!(origin.kind, Some(OriginKind::Embedded));
        assert_eq!(origin.assembly, None);
        assert_eq!(origin.type_name.as_deref(), Some("Contoso.Money`1"));
        // From a decompiled document, Roslyn may not know the file (no version on the line).
        let unknown = "#region Assembly System.Console, Version=8.0.0.0, Culture=neutral, PublicKeyToken=null\n// location unknown\n#endregion\n\nnamespace System\n{\n    public static class Console\n    {\n    }\n}\n";
        let origin = origin_of(unknown);
        assert_eq!(origin.kind, Some(OriginKind::Metadata));
        assert_eq!(origin.file, None);
        assert_eq!(origin.type_name.as_deref(), Some("System.Console"));
        let unversioned = "#region Assembly A, Version=1.0.0.0\n// /p/A.dll\n// Decompiled with ICSharpCode.Decompiler \n#endregion\nnamespace A;\nclass B {}\n";
        assert_eq!(
            origin_of(unversioned).decompiler.as_deref(),
            Some("ICSharpCode.Decompiler")
        );
        let delegate = "namespace System;\npublic delegate void Action<in T>(T obj);\n";
        assert_eq!(
            origin_of(delegate).type_name.as_deref(),
            Some("System.Action`1")
        );
    }

    #[test]
    fn recognises_roslyn_paths() {
        // Absolute paths of the system: `/tmp` is relative under Windows.
        let (roslyn, other) = if cfg!(windows) {
            (
                r"C:\Temp\MetadataAsSource\1a\DecompilationMetadataAsSourceFileProvider\2b\Console.cs",
                r"C:\w\src\A.cs",
            )
        } else {
            (
                "/tmp/MetadataAsSource/1a/DecompilationMetadataAsSourceFileProvider/2b/Console.cs",
                "/w/src/A.cs",
            )
        };
        assert!(is_metadata_path(Path::new(roslyn)));
        assert!(!is_metadata_path(Path::new("src/MetadataAsSource/A.cs")));
        assert!(!is_metadata_path(Path::new(other)));
    }

    #[test]
    fn reads_only_its_own_folders() {
        let temp = tempfile::tempdir().unwrap();
        let metadata = temp.path().join(FOLDER);
        let cache = temp.path().join("sourcelink");
        std::fs::create_dir_all(metadata.join("g/Decompilation/h")).unwrap();
        std::fs::create_dir_all(&cache).unwrap();
        let file = metadata.join("g/Decompilation/h/Console.cs");
        std::fs::write(&file, format!("\u{feff}{DECOMPILED}")).unwrap();
        let document = read_in(&file, &metadata, &cache, None).unwrap();
        assert!(document.text.starts_with("#region"));
        assert_eq!(document.origin.kind, Some(OriginKind::Decompiled));
        // Anything else, `..` included, is refused.
        let outside = temp.path().join("secret.txt");
        std::fs::write(&outside, "x").unwrap();
        let error = read_in(&outside, &metadata, &cache, None).unwrap_err();
        assert_eq!(error.code, ErrorCode::OutsideWorkspace);
        let escape = metadata.join("g/../../secret.txt");
        assert!(read_in(&escape, &metadata, &cache, None).is_err());
        // The assembly explorer's folder, only when given.
        let explorer = temp.path().join(EXPLORER_FOLDER);
        let written = explorer_document(
            &explorer,
            &temp.path().join("A.dll"),
            "N.List`1+Node",
            None,
            "csharp",
        );
        std::fs::create_dir_all(written.parent().unwrap()).unwrap();
        std::fs::write(&written, DECOMPILED).unwrap();
        assert!(read_in(&written, &metadata, &cache, None).is_err());
        let document = read_in(&written, &metadata, &cache, Some(&explorer)).unwrap();
        assert_eq!(document.origin.kind, Some(OriginKind::Decompiled));
    }

    #[test]
    fn reads_a_source_of_generated_symbols() {
        let temp = tempfile::tempdir().unwrap();
        let explorer = temp.path().join(EXPLORER_FOLDER);
        let folder = crate::symbols::folder(&explorer, &temp.path().join("Lib.dll"));
        std::fs::create_dir_all(folder.join("Shop.Lib")).unwrap();
        let manifest = serde_json::json!({
            "assembly": "/w/bin/Lib.dll", "name": "Shop.Lib", "version": "1.0.0.0",
            "pdb": "/w/bin/Lib.pdb", "pdbSize": 1, "pdbWritten": 0,
            "decompiler": "ICSharpCode.Decompiler 11.2.0.10050", "documents": 1,
            "types": { "Shop.Lib.Pricing": "Shop.Lib/Pricing.cs" },
        });
        std::fs::write(folder.join(crate::symbols::MANIFEST), manifest.to_string()).unwrap();
        let file = folder.join("Shop.Lib/Pricing.cs");
        std::fs::write(
            &file,
            "// PDB and source generated by ICSharpCode.Decompiler 11.2.0.10050\nnamespace Shop.Lib;\n\npublic static class Pricing\n{\n}\n",
        )
        .unwrap();
        let metadata = temp.path().join("MetadataAsSource");
        let document = read_in(&file, &metadata, &temp.path().join("sl"), Some(&explorer)).unwrap();
        assert_eq!(document.origin.kind, Some(OriginKind::Decompiled));
        assert_eq!(
            document.origin.decompiler.as_deref(),
            Some("ICSharpCode.Decompiler 11.2.0.10050")
        );
        assert_eq!(document.origin.assembly.as_deref(), Some("Shop.Lib"));
        assert_eq!(document.origin.file.as_deref(), Some("/w/bin/Lib.dll"));
        assert_eq!(
            document.origin.type_name.as_deref(),
            Some("Shop.Lib.Pricing")
        );
        assert!(document.origin.debuggable);
    }

    #[test]
    fn names_the_explorer_documents_safely() {
        let explorer = Path::new("/cache/decompiled");
        let assembly = Path::new("/w/bin/Shop.Api.dll");
        let csharp = explorer_document(
            explorer,
            assembly,
            "Shop.Orders.Repo`1+Node",
            None,
            "csharp",
        );
        assert_eq!(csharp.file_name().unwrap(), "Repo`1+Node.cs");
        assert_eq!(csharp.parent().unwrap().file_name().unwrap(), "Shop.Orders");
        assert!(csharp
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("Shop.Api-"));
        let il = explorer_document(
            explorer,
            assembly,
            "Shop.Orders",
            Some(("op_Implicit<T>", 0x0600_0012)),
            "il",
        );
        assert_eq!(il.file_name().unwrap(), "Orders.op_Implicit_T_-06000012.il");
        assert_eq!(il.parent().unwrap().file_name().unwrap(), "Shop");
        // Same assembly, same folder; another path, another folder.
        let assembly_folder = |p: &Path| p.parent().unwrap().parent().unwrap().to_owned();
        assert_eq!(assembly_folder(&csharp), assembly_folder(&il));
        let other = explorer_document(explorer, Path::new("/x/Shop.Api.dll"), "A", None, "csharp");
        assert_ne!(assembly_folder(&other), assembly_folder(&csharp));
        assert_eq!(other.parent().unwrap().file_name().unwrap(), "-");
    }
}
