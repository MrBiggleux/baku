//! What the EF panel lists before anything is built (ADR 0018): the projects that use Entity
//! Framework (packages, from the project file, `Directory.Packages.props` or `packages.config`),
//! their DbContexts, design-time factories, migrations and entity classes found in the C#
//! sources, the names of their connection strings (never the values), the `.edmx` files, and the
//! startup candidates (executable projects). Reads files only, in milliseconds; the model itself
//! comes from the probe (`probe.rs`).

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use regex::Regex;
use serde::Serialize;

use super::tool::{find_tool, EfTool};
use crate::Error;

/// C# files read per project at most, and their size limit: generated code aside, a project
/// with more is unusual, and the scan must stay fast.
const MAX_FILES: usize = 5_000;
const MAX_FILE_SIZE: u64 = 1 << 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum EfFramework {
    /// Entity Framework Core (`Microsoft.EntityFrameworkCore*`).
    Core,
    /// Entity Framework 6 (`EntityFramework`).
    Ef6,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EfDiscovery {
    pub projects: Vec<EfProject>,
    /// `.edmx` files of the workspace (relative paths).
    pub edmx: Vec<String>,
    /// `dotnet-ef` as the workspace would run it (local tool manifest, else global).
    pub tool: Option<EfTool>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EfProject {
    /// Project file, relative to the workspace root, `/` separators.
    pub path: String,
    pub name: String,
    /// `None`: no EF package (listed as a startup candidate only).
    pub framework: Option<EfFramework>,
    /// Version of the EF package (`8.0.11`), as written (a `$(Property)` stays unresolved).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ef_version: Option<String>,
    /// `Microsoft.EntityFrameworkCore.Design` version: `dotnet ef` needs it in the startup project.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub design_version: Option<String>,
    /// Database providers referenced (`Microsoft.EntityFrameworkCore.SqlServer`…).
    pub providers: Vec<String>,
    pub target_frameworks: Vec<String>,
    /// Targets the .NET Framework (`net48`, or an old-style project).
    pub netfx: bool,
    /// An application (`Exe`, `WinExe`, a web project): a startup candidate.
    pub executable: bool,
    /// Referenced projects, relative to the workspace root.
    pub references: Vec<String>,
    pub contexts: Vec<SourceContext>,
    pub migrations: Vec<SourceMigration>,
    /// Names of the connection strings of `appsettings*.json`, `app.config` and `web.config`.
    pub connection_strings: Vec<String>,
}

/// A DbContext class found in the sources (the probe tells the real list).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceContext {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    /// File relative to the workspace root, 1-based line.
    pub file: String,
    pub line: u32,
    /// Design-time factory class (`IDesignTimeDbContextFactory<T>`, EF6 `IDbContextFactory<T>`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub factory: Option<String>,
    /// Entity sets (`DbSet<T>` properties) and where their class is written.
    pub entity_sets: Vec<SourceEntitySet>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceEntitySet {
    /// Property name (`Customers`).
    pub name: String,
    /// Entity class (`Customer`).
    pub entity: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMigration {
    /// `20261103120000_Initial`.
    pub id: String,
    pub name: String,
    /// Context of the migration (`[DbContext(typeof(X))]`), EF Core only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    pub file: String,
}

/// Scans the given projects (relative to `root`) and the workspace's tool.
pub fn discover(root: &Path, projects: &[String]) -> Result<EfDiscovery, Error> {
    let mut found = Vec::new();
    let mut edmx = Vec::new();
    for project in projects {
        let file = root.join(project);
        let Ok(text) = std::fs::read_to_string(&file) else {
            continue;
        };
        if let Some(scanned) = scan_project(root, project, &text, &mut edmx) {
            found.push(scanned);
        }
    }
    edmx.sort();
    edmx.dedup();
    Ok(EfDiscovery {
        projects: found,
        edmx,
        tool: find_tool(root),
    })
}

/// One project: kept when it uses EF or is an application (a startup candidate).
fn scan_project(
    root: &Path,
    project: &str,
    text: &str,
    edmx: &mut Vec<String>,
) -> Option<EfProject> {
    let file = root.join(project);
    let dir = file
        .parent()
        .map(Path::to_owned)
        .unwrap_or_else(|| root.to_owned());
    let packages = package_references(text, &dir, root);
    let core = packages
        .iter()
        .find(|(name, _)| name == "Microsoft.EntityFrameworkCore")
        .or_else(|| {
            packages.iter().find(|(name, _)| {
                name.starts_with("Microsoft.EntityFrameworkCore.")
                    && name != "Microsoft.EntityFrameworkCore.Design"
                    && name != "Microsoft.EntityFrameworkCore.Tools"
            })
        });
    let ef6 = packages.iter().find(|(name, _)| name == "EntityFramework");
    let framework = if core.is_some() {
        Some(EfFramework::Core)
    } else if ef6.is_some() {
        Some(EfFramework::Ef6)
    } else {
        None
    };
    let frameworks = target_frameworks(text);
    let sdk_style = text.contains("Sdk=\"") || text.contains("<Sdk ");
    let netfx = !sdk_style || frameworks.iter().any(|f| is_netfx(f));
    let output_type = element_text(text, "OutputType")
        .unwrap_or_default()
        .to_ascii_lowercase();
    let executable = output_type == "exe"
        || output_type == "winexe"
        || text.contains("Microsoft.NET.Sdk.Web")
        || text.contains("Microsoft.NET.Sdk.Worker");
    if framework.is_none() && !executable {
        return None;
    }
    let mut sources = Sources::default();
    if framework.is_some() || executable {
        sources.scan(root, &dir, edmx);
    }
    let base = folder_of(project);
    let references = project_references(text)
        .into_iter()
        .map(|r| normalize(&format!("{base}{r}")))
        .collect();
    let version_of = |name: &str| {
        packages
            .iter()
            .find(|(n, _)| n == name)
            .and_then(|(_, v)| v.clone())
    };
    Some(EfProject {
        path: project.replace('\\', "/"),
        name: Path::new(project)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default(),
        framework,
        ef_version: core.or(ef6).and_then(|(_, v)| v.clone()),
        design_version: version_of("Microsoft.EntityFrameworkCore.Design"),
        providers: packages
            .iter()
            .map(|(n, _)| n.clone())
            .filter(|n| is_provider(n))
            .collect(),
        target_frameworks: frameworks,
        netfx,
        executable,
        references,
        contexts: sources.contexts(),
        migrations: sources.migrations,
        connection_strings: connection_strings(&dir),
    })
}

/// A package of a database provider: an EF Core package that is not EF Core itself, its
/// relational layer, its tools or its abstractions (`…SqlServer`, `…Sqlite`, `Npgsql.…`,
/// `Pomelo.…MySql`, `Oracle.…`).
fn is_provider(name: &str) -> bool {
    const NOT: [&str; 7] = [
        "Microsoft.EntityFrameworkCore",
        "Microsoft.EntityFrameworkCore.Relational",
        "Microsoft.EntityFrameworkCore.Design",
        "Microsoft.EntityFrameworkCore.Tools",
        "Microsoft.EntityFrameworkCore.Abstractions",
        "Microsoft.EntityFrameworkCore.Analyzers",
        "Microsoft.EntityFrameworkCore.Proxies",
    ];
    if NOT.contains(&name) {
        return false;
    }
    (name.starts_with("Microsoft.EntityFrameworkCore.") && !name.ends_with(".Core"))
        || (name.contains("EntityFrameworkCore") && !name.starts_with("Microsoft."))
}

/// `net48`, `net472`, `v4.8` (old-style projects) — not `net5.0` and later, not `netstandard`.
pub(crate) fn is_netfx(framework: &str) -> bool {
    let f = framework.trim().to_ascii_lowercase();
    if f.starts_with('v') {
        return true;
    }
    f.strip_prefix("net").is_some_and(|rest| {
        !rest.contains('.') && rest.len() >= 2 && rest.chars().all(|c| c.is_ascii_digit())
    })
}

fn target_frameworks(text: &str) -> Vec<String> {
    let value = element_text(text, "TargetFrameworks")
        .or_else(|| element_text(text, "TargetFramework"))
        .or_else(|| element_text(text, "TargetFrameworkVersion"))
        .unwrap_or_default();
    value
        .split(';')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .collect()
}

/// Text of the first `<Name>…</Name>` of a project file.
fn element_text(text: &str, name: &str) -> Option<String> {
    let open = format!("<{name}>");
    let start = text.find(&open)? + open.len();
    let end = text[start..].find(&format!("</{name}>"))? + start;
    Some(text[start..end].trim().to_owned())
}

/// `PackageReference`s (name, version) of a project; a version from central package
/// management when the reference has none; EF6 of a `packages.config` too.
fn package_references(text: &str, dir: &Path, root: &Path) -> Vec<(String, Option<String>)> {
    let mut out = Vec::new();
    if let Ok(doc) = roxmltree::Document::parse(text) {
        for node in doc
            .descendants()
            .filter(|n| n.tag_name().name() == "PackageReference")
        {
            let Some(name) = node
                .attribute("Include")
                .or_else(|| node.attribute("Update"))
            else {
                continue;
            };
            let version = node
                .attribute("Version")
                .or_else(|| node.attribute("VersionOverride"))
                .map(str::to_owned)
                .or_else(|| {
                    node.children()
                        .find(|c| c.tag_name().name() == "Version")
                        .and_then(|c| c.text())
                        .map(|t| t.trim().to_owned())
                });
            out.push((name.to_owned(), version));
        }
    }
    if out.iter().any(|(_, v)| v.is_none()) {
        let central = central_versions(dir, root);
        for (name, version) in out.iter_mut() {
            if version.is_none() {
                *version = central.get(name.as_str()).cloned();
            }
        }
    }
    if let Ok(config) = std::fs::read_to_string(dir.join("packages.config")) {
        if let Ok(doc) = roxmltree::Document::parse(&config) {
            for node in doc
                .descendants()
                .filter(|n| n.tag_name().name() == "package")
            {
                if let (Some(id), Some(version)) = (node.attribute("id"), node.attribute("version"))
                {
                    out.push((id.to_owned(), Some(version.to_owned())));
                }
            }
        }
    }
    out
}

/// `PackageVersion`s of the nearest `Directory.Packages.props` (between the project and the
/// workspace root).
fn central_versions(dir: &Path, root: &Path) -> HashMap<String, String> {
    let mut at = Some(dir);
    while let Some(folder) = at {
        if let Ok(text) = std::fs::read_to_string(folder.join("Directory.Packages.props")) {
            let mut out = HashMap::new();
            if let Ok(doc) = roxmltree::Document::parse(&text) {
                for node in doc
                    .descendants()
                    .filter(|n| n.tag_name().name() == "PackageVersion")
                {
                    if let (Some(name), Some(version)) =
                        (node.attribute("Include"), node.attribute("Version"))
                    {
                        out.insert(name.to_owned(), version.to_owned());
                    }
                }
            }
            return out;
        }
        if folder == root {
            break;
        }
        at = folder.parent();
    }
    HashMap::new()
}

fn project_references(text: &str) -> Vec<String> {
    let Ok(doc) = roxmltree::Document::parse(text) else {
        return Vec::new();
    };
    doc.descendants()
        .filter(|n| n.tag_name().name() == "ProjectReference")
        .filter_map(|n| n.attribute("Include"))
        .map(|p| p.replace('\\', "/"))
        .collect()
}

/// `a/b/../c/./d` → `a/c/d`.
fn normalize(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

/// `src/App/App.csproj` → `src/App/`; `App.csproj` → ``.
fn folder_of(project: &str) -> String {
    let project = project.replace('\\', "/");
    match project.rfind('/') {
        Some(at) => project[..=at].to_owned(),
        None => String::new(),
    }
}

/// Connection string names (never their values): `ConnectionStrings` of `appsettings*.json`,
/// `connectionStrings` of `app.config` / `web.config`.
fn connection_strings(dir: &Path) -> Vec<String> {
    let mut names = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return names;
    };
    let mut files: Vec<PathBuf> = entries.filter_map(Result::ok).map(|e| e.path()).collect();
    files.sort();
    for path in files {
        let file = path
            .file_name()
            .map(|f| f.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if file.starts_with("appsettings") && file.ends_with(".json") {
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            // JSON with comments and trailing commas is common in appsettings: only the
            // object's keys are needed.
            if let Ok(serde_json::Value::Object(map)) =
                serde_json::from_str(&strip_json_comments(&text))
            {
                if let Some(serde_json::Value::Object(strings)) = map.get("ConnectionStrings") {
                    names.extend(strings.keys().cloned());
                }
            }
        } else if file == "app.config" || file == "web.config" {
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            if let Ok(doc) = roxmltree::Document::parse(&text) {
                for node in doc
                    .descendants()
                    .filter(|n| n.tag_name().name() == "connectionStrings")
                {
                    names.extend(
                        node.children()
                            .filter(|n| n.tag_name().name() == "add")
                            .filter_map(|n| n.attribute("name"))
                            .map(str::to_owned),
                    );
                }
            }
        }
    }
    names.sort();
    names.dedup();
    names
}

/// Removes `//` and `/* */` comments outside strings, and trailing commas.
fn strip_json_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut in_string = false;
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if c == '\\' {
                if let Some(next) = chars.next() {
                    out.push(next);
                }
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => {
                in_string = true;
                out.push(c);
            }
            '/' if chars.peek() == Some(&'/') => {
                for next in chars.by_ref() {
                    if next == '\n' {
                        out.push('\n');
                        break;
                    }
                }
            }
            '/' if chars.peek() == Some(&'*') => {
                chars.next();
                let mut last = ' ';
                for next in chars.by_ref() {
                    if last == '*' && next == '/' {
                        break;
                    }
                    last = next;
                }
            }
            _ => out.push(c),
        }
    }
    static TRAILING: OnceLock<Regex> = OnceLock::new();
    TRAILING
        .get_or_init(|| Regex::new(r",(\s*[}\]])").expect("valid regex"))
        .replace_all(&out, "$1")
        .into_owned()
}

/// What the C# sources of a project declare.
#[derive(Default)]
struct Sources {
    /// Class → (base list, file, line, namespace, abstract).
    classes: BTreeMap<String, ClassInfo>,
    factories: HashMap<String, String>,
    migrations: Vec<SourceMigration>,
    /// Context class → its `DbSet<T>` (property, entity type).
    sets: HashMap<String, Vec<(String, String)>>,
}

struct ClassInfo {
    bases: String,
    file: String,
    line: u32,
    namespace: Option<String>,
    is_abstract: bool,
}

struct Patterns {
    class: Regex,
    namespace: Regex,
    factory: Regex,
    migration: Regex,
    migration_ef6: Regex,
    context_attribute: Regex,
    db_set: Regex,
}

fn patterns() -> &'static Patterns {
    static PATTERNS: OnceLock<Patterns> = OnceLock::new();
    PATTERNS.get_or_init(|| Patterns {
        class: Regex::new(r"(?m)^[ \t]*((?:\[[^\]\n]*\][ \t]*)*(?:[a-z]+[ \t]+)*)(?:record[ \t]+(?:class[ \t]+)?|class[ \t]+)(\w+)(?:[ \t]*<[^>\n]*>)?[ \t]*(?:\([^)\n]*\))?[ \t]*(?::[ \t]*([^{\n]+))?").expect("valid regex"),
        namespace: Regex::new(r"(?m)^[ \t]*namespace[ \t]+([\w.]+)").expect("valid regex"),
        factory: Regex::new(r"class[ \t]+(\w+)[^{]*?\b(?:IDesignTimeDbContextFactory|IDbContextFactory)[ \t]*<[ \t]*(?:[\w.]+\.)?(\w+)[ \t]*>").expect("valid regex"),
        migration: Regex::new(r#"\[Migration\(\s*"([^"]+)"\s*\)\]"#).expect("valid regex"),
        migration_ef6: Regex::new(r#"IMigrationMetadata\.Id\s*\{\s*get\s*\{\s*return\s*"([^"]+)""#).expect("valid regex"),
        context_attribute: Regex::new(r"\[DbContext\(\s*typeof\(\s*(?:[\w.]+\.)?(\w+)\s*\)\s*\)\]").expect("valid regex"),
        db_set: Regex::new(r"\b(?:I?DbSet)[ \t]*<[ \t]*(?:[\w.]+\.)?(\w+)[ \t]*>\??[ \t]+(\w+)").expect("valid regex"),
    })
}

impl Sources {
    fn scan(&mut self, root: &Path, dir: &Path, edmx: &mut Vec<String>) {
        let walker = ignore::WalkBuilder::new(dir)
            .hidden(true)
            .git_ignore(true)
            .filter_entry(|e| {
                let name = e.file_name().to_string_lossy();
                !(e.file_type().is_some_and(|t| t.is_dir())
                    && matches!(name.as_ref(), "bin" | "obj" | "node_modules"))
            })
            .build();
        let mut count = 0;
        for entry in walker.filter_map(Result::ok) {
            let path = entry.path();
            let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
                continue;
            };
            let relative = path
                .strip_prefix(root)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();
            if ext.eq_ignore_ascii_case("edmx") {
                edmx.push(relative);
                continue;
            }
            if !ext.eq_ignore_ascii_case("cs") || count >= MAX_FILES {
                continue;
            }
            if entry
                .metadata()
                .map(|m| m.len() > MAX_FILE_SIZE)
                .unwrap_or(true)
            {
                continue;
            }
            count += 1;
            if let Ok(text) = std::fs::read_to_string(path) {
                self.file(&relative, &text);
            }
        }
    }

    /// One C# file.
    fn file(&mut self, relative: &str, text: &str) {
        let p = patterns();
        let namespace = p.namespace.captures(text).map(|c| c[1].to_owned());
        let lines = LineIndex::new(text);
        let mut file_classes = Vec::new();
        for c in p.class.captures_iter(text) {
            let name = c[2].to_owned();
            let bases = c
                .get(3)
                .map(|m| m.as_str().trim().to_owned())
                .unwrap_or_default();
            let modifiers = c.get(1).map(|m| m.as_str()).unwrap_or_default();
            let line = lines.line(c.get(2).map(|m| m.start()).unwrap_or(0));
            file_classes.push(name.clone());
            // A partial class may be split: the declaration with a base list wins.
            let keep = self
                .classes
                .get(&name)
                .is_none_or(|known| known.bases.is_empty() && !bases.is_empty());
            if keep {
                self.classes.insert(
                    name,
                    ClassInfo {
                        bases,
                        file: relative.to_owned(),
                        line,
                        namespace: namespace.clone(),
                        is_abstract: modifiers.contains("abstract"),
                    },
                );
            }
        }
        for c in p.factory.captures_iter(text) {
            self.factories.insert(c[2].to_owned(), c[1].to_owned());
        }
        let sets: Vec<(String, String)> = p
            .db_set
            .captures_iter(text)
            .map(|c| (c[2].to_owned(), c[1].to_owned()))
            .collect();
        if !sets.is_empty() {
            // The DbSets belong to the class that declares them: the first one of the file
            // with a base list (the context).
            if let Some(owner) = file_classes
                .iter()
                .find(|c| self.classes.get(*c).is_some_and(|i| !i.bases.is_empty()))
                .or(file_classes.first())
            {
                self.sets.entry(owner.clone()).or_default().extend(sets);
            }
        }
        let id = p
            .migration
            .captures(text)
            .or_else(|| p.migration_ef6.captures(text))
            .map(|c| c[1].to_owned());
        if let Some(id) = id {
            if !self.migrations.iter().any(|m| m.id == id) {
                self.migrations.push(SourceMigration {
                    name: id
                        .split_once('_')
                        .map(|(_, n)| n.to_owned())
                        .unwrap_or_else(|| id.clone()),
                    context: p.context_attribute.captures(text).map(|c| c[1].to_owned()),
                    file: relative.to_owned(),
                    id,
                });
            }
        }
    }

    /// Concrete classes deriving from `DbContext` (directly, through Identity's contexts, or
    /// through another context of the project), with their factory and entity sets.
    fn contexts(&self) -> Vec<SourceContext> {
        let mut out = Vec::new();
        for (name, info) in &self.classes {
            if info.is_abstract || !self.is_context(name, 0) {
                continue;
            }
            let entity_sets = self
                .sets
                .get(name)
                .map(|sets| {
                    sets.iter()
                        .map(|(property, entity)| {
                            let class = self.classes.get(entity);
                            SourceEntitySet {
                                name: property.clone(),
                                entity: entity.clone(),
                                file: class.map(|c| c.file.clone()),
                                line: class.map(|c| c.line),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();
            out.push(SourceContext {
                name: name.clone(),
                namespace: info.namespace.clone(),
                file: info.file.clone(),
                line: info.line,
                factory: self.factories.get(name).cloned(),
                entity_sets,
            });
        }
        out
    }

    fn is_context(&self, name: &str, depth: u32) -> bool {
        let Some(info) = self.classes.get(name) else {
            return false;
        };
        let first = info.bases.split(',').next().unwrap_or_default().trim();
        let base = first.split('<').next().unwrap_or_default().trim();
        let base = base.rsplit('.').next().unwrap_or(base);
        if base.ends_with("DbContext") && !self.classes.contains_key(base) {
            return true;
        }
        depth < 8 && base != name && self.is_context(base, depth + 1)
    }
}

/// Byte offset → 1-based line.
struct LineIndex(Vec<usize>);

impl LineIndex {
    fn new(text: &str) -> Self {
        Self(text.match_indices('\n').map(|(i, _)| i).collect())
    }

    fn line(&self, offset: usize) -> u32 {
        (self.0.partition_point(|&i| i < offset) + 1) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, text).unwrap();
    }

    #[test]
    fn finds_contexts_factories_entity_sets_and_migrations() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(
            root,
            "src/Shop.Data/Shop.Data.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.EntityFrameworkCore.SqlServer" Version="8.0.11" />
    <PackageReference Include="Microsoft.EntityFrameworkCore.Design">
      <Version>8.0.11</Version>
    </PackageReference>
  </ItemGroup>
</Project>"#,
        );
        write(
            root,
            "src/Shop.Data/ShopContext.cs",
            "using Microsoft.EntityFrameworkCore;\nnamespace Shop.Data;\n\npublic class ShopContext : DbContext\n{\n    public DbSet<Customer> Customers => Set<Customer>();\n    public DbSet<Models.Order> Orders { get; set; } = null!;\n}\n\npublic abstract class BaseContext : DbContext { }\npublic sealed class AuditContext(DbContextOptions<AuditContext> o) : BaseContext { }\n",
        );
        write(
            root,
            "src/Shop.Data/Customer.cs",
            "namespace Shop.Data;\n// A customer.\npublic sealed record Customer(int Id)\n{\n}\n",
        );
        write(
            root,
            "src/Shop.Data/Order.cs",
            "namespace Shop.Data.Models;\n\n\npublic partial class Order { }\n",
        );
        write(
            root,
            "src/Shop.Data/Factory.cs",
            "public class ShopFactory : IDesignTimeDbContextFactory<ShopContext>\n{\n}\n",
        );
        write(
            root,
            "src/Shop.Data/Migrations/20261101120000_Initial.Designer.cs",
            "[DbContext(typeof(Shop.Data.ShopContext))]\n[Migration(\"20261101120000_Initial\")]\npartial class Initial { }\n",
        );
        write(
            root,
            "src/Shop.Data/bin/Debug/Gen.cs",
            "public class Ignored : DbContext { }",
        );
        write(
            root,
            "src/Shop.Data/appsettings.json",
            "{\n  // Local database\n  \"ConnectionStrings\": { \"Shop\": \"Server=.;Password=x\", \"Audit\": \"...\", },\n}\n",
        );
        write(root, "src/Shop.Data/Legacy.edmx", "<Edmx />");

        let found = discover(root, &["src/Shop.Data/Shop.Data.csproj".into()]).unwrap();
        let project = &found.projects[0];
        assert_eq!(project.framework, Some(EfFramework::Core));
        assert_eq!(project.ef_version.as_deref(), Some("8.0.11"));
        assert_eq!(project.design_version.as_deref(), Some("8.0.11"));
        assert_eq!(
            project.providers,
            ["Microsoft.EntityFrameworkCore.SqlServer"]
        );
        assert!(!project.netfx && !project.executable);
        let names: Vec<_> = project.contexts.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["AuditContext", "ShopContext"]);
        let shop = &project.contexts[1];
        assert_eq!(shop.namespace.as_deref(), Some("Shop.Data"));
        assert_eq!(
            (shop.file.as_str(), shop.line),
            ("src/Shop.Data/ShopContext.cs", 4)
        );
        assert_eq!(shop.factory.as_deref(), Some("ShopFactory"));
        assert_eq!(shop.entity_sets.len(), 2);
        assert_eq!(shop.entity_sets[0].entity, "Customer");
        assert_eq!(
            shop.entity_sets[0].file.as_deref(),
            Some("src/Shop.Data/Customer.cs")
        );
        assert_eq!(shop.entity_sets[0].line, Some(3));
        assert_eq!(shop.entity_sets[1].entity, "Order");
        assert_eq!(shop.entity_sets[1].line, Some(4));
        assert_eq!(project.migrations[0].id, "20261101120000_Initial");
        assert_eq!(project.migrations[0].name, "Initial");
        assert_eq!(
            project.migrations[0].context.as_deref(),
            Some("ShopContext")
        );
        assert_eq!(project.connection_strings, ["Audit", "Shop"]);
        assert_eq!(found.edmx, ["src/Shop.Data/Legacy.edmx"]);
    }

    #[test]
    fn reads_central_versions_startup_candidates_and_ef6() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(
            root,
            "Directory.Packages.props",
            r#"<Project><ItemGroup><PackageVersion Include="Microsoft.EntityFrameworkCore.Sqlite" Version="10.0.14" /></ItemGroup></Project>"#,
        );
        write(
            root,
            "Api/Api.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup>
<ItemGroup><ProjectReference Include="..\Data\Data.csproj" /></ItemGroup></Project>"#,
        );
        write(
            root,
            "Data/Data.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" /></ItemGroup></Project>"#,
        );
        write(
            root,
            "Lib/Lib.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk"></Project>"#,
        );
        write(
            root,
            "Old/Old.csproj",
            r#"<Project ToolsVersion="15.0"><PropertyGroup><OutputType>Exe</OutputType><TargetFrameworkVersion>v4.8</TargetFrameworkVersion></PropertyGroup></Project>"#,
        );
        write(
            root,
            "Old/packages.config",
            r#"<packages><package id="EntityFramework" version="6.5.1" targetFramework="net48" /></packages>"#,
        );
        write(
            root,
            "Old/App.config",
            r#"<configuration><connectionStrings><add name="BlogContext" connectionString="secret" /></connectionStrings></configuration>"#,
        );
        write(
            root,
            "Old/Migrations/201601011200000_Initial.cs",
            "public sealed partial class Initial : IMigrationMetadata { string IMigrationMetadata.Id { get { return \"201601011200000_Initial\"; } } }",
        );
        let projects = [
            "Api/Api.csproj",
            "Data/Data.csproj",
            "Lib/Lib.csproj",
            "Old/Old.csproj",
        ]
        .map(String::from);
        let found = discover(root, &projects).unwrap();
        let paths: Vec<_> = found.projects.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(
            paths,
            ["Api/Api.csproj", "Data/Data.csproj", "Old/Old.csproj"]
        );
        let api = &found.projects[0];
        assert!(api.executable && api.framework.is_none());
        assert_eq!(api.references, ["Data/Data.csproj"]);
        let data = &found.projects[1];
        assert_eq!(data.ef_version.as_deref(), Some("10.0.14"));
        assert_eq!(data.providers, ["Microsoft.EntityFrameworkCore.Sqlite"]);
        let old = &found.projects[2];
        assert_eq!(old.framework, Some(EfFramework::Ef6));
        assert_eq!(old.ef_version.as_deref(), Some("6.5.1"));
        assert!(old.netfx && old.executable);
        assert_eq!(old.connection_strings, ["BlogContext"]);
        assert_eq!(old.migrations[0].name, "Initial");
        assert!(old.migrations[0].context.is_none());
    }

    #[test]
    fn tells_net_framework_targets() {
        for f in ["net48", "net472", "net45", "v4.7.2"] {
            assert!(is_netfx(f), "{f}");
        }
        for f in [
            "net8.0",
            "net10.0",
            "netstandard2.1",
            "netcoreapp3.1",
            "net8.0-windows",
        ] {
            assert!(!is_netfx(f), "{f}");
        }
    }

    #[test]
    fn strips_comments_and_trailing_commas_of_json() {
        let text = "{ \"a\": \"// not a comment\", /* x */ \"b\": [1, 2,], }";
        let value: serde_json::Value = serde_json::from_str(&strip_json_comments(text)).unwrap();
        assert_eq!(value["a"], "// not a comment");
        assert_eq!(value["b"][1], 2);
    }
}
