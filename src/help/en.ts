import type { HelpContent } from './types';
import { en as ai } from './ai';
import { en as groups } from './editorGroups';
import { en as integrations } from './integrations';
import { en as git } from './gitsune';
import { en as logs } from './logs';
import { en as logSources } from './logSources';
import { en as resources } from './resources';
import { en as patterns } from './patterns';
import { en as notifications } from './notifications';
import { en as outline } from './outline';
import { en as decompiled } from './decompiled';
import { en as languages } from './languages';
import { en as coverage } from './coverage';
import { en as ef } from './ef';
import { en as boards } from './boards';
import { en as serial } from './serial';
import { en as migrate } from './migrate';
import { en as aspire } from './aspire';
import { en as scratch } from './scratch';
import { en as notes } from './notes';
import { en as stack } from './stack';
import { en as devtools } from './devtools';
import { en as npm } from './npm';
import { en as trust } from './trust';
import { en as styles } from './styles';
import { en as native } from './native';
import { en as t4 } from './t4';
import { en as profiler } from './profiler';
import { en as legacy } from './legacy';
import { en as preview } from './preview';
import { en as prerequisites } from './prerequisites';
import { en as whitespace } from './whitespace';
import { en as wf3 } from './wf3';

/** Example of `.baku/launch.json` (debug topic; the same in every language). */
const LAUNCH_EXAMPLE = `{
  "version": 1,
  "configurations": [
    { "name": "API", "type": "dotnet", "project": "src/Shop.Api/Shop.Api.csproj", "profile": "https" },
    { "name": "ng serve", "type": "node", "npmScript": "start", "cwd": "web" },
    { "name": "Chrome", "type": "chrome", "url": "http://localhost:4200", "webRoot": "web" }
  ],
  "compounds": [{ "name": "API + web", "configurations": ["API", "ng serve", "Chrome"] }]
}`;

/** Help in English (same topics and same blocks as fr.ts, the reference). */

export const en: HelpContent = {
  gestures: [
    ['Close a workspace tab', 'middle click, or Del on the tab'],
    ['Move from tab to tab (workspaces, panels)', 'left and right arrows'],
    ['Menu of a tab or a panel', 'right click, Menu key or Shift+F10'],
    ['Resize a zone or a group of panels', 'drag the handle, or its arrows'],
    ['Default size of a zone', 'double-click on the handle'],
    ['Close a window, a menu or the palette', 'Esc'],
  ],
  topics: {
    start: {
      title: 'Getting started',
      summary: 'Open a folder, a solution or a project, and find your way around the start page.',
      keywords:
        'open folder solution sln slnx csproj project start page recent start-up demo status bar jump list taskbar dock macos',
      blocks: [
        {
          type: 'p',
          text: 'Baku is a free, fast and local development environment for **.NET** and the **web**. Everything stays on your machine: your workspaces, your settings and your panel layout.',
        },
        { type: 'h', text: 'Open a workspace' },
        {
          type: 'steps',
          items: [
            'Click **Open folder** to work on any folder, or **Open solution or project** to pick a `.sln`, `.slnx` or `.csproj` file. Both buttons are on the start page, in the title bar and in the explorer of an empty tab. A folder suits a front-end only application (Angular, React…): no solution is evaluated.',
            'An open solution can also be opened as a plain folder: **Open the folder alone (without the solution)**, in the solution’s menu in the explorer or in the palette. The other way round, in a folder, **Open as a workspace** (menu of a `.sln`, `.slnx` or `.csproj`) opens that solution or project.',
            'The workspace opens in its own [tab](#tabs): its name, its path and useful shortcuts are shown in the centre.',
            'The **status bar**, at the bottom, shows the kind of workspace (folder, solution, project), its name, the number of projects and the build configuration.',
          ],
        },
        { type: 'h', text: 'Start page' },
        {
          type: 'list',
          items: [
            'It is shown in an empty tab: at the first start, or after {key:newWorkspaceTab}.',
            '**Recent**: the last workspaces opened, with their path and opening date. A click reopens one; the cross removes it from the list (nothing is deleted on disk).',
            'On Windows, the same workspaces are in the **Jump List** (right-click on Baku’s taskbar button or Start menu entry), under **Recent workspaces**: one opens in Baku, in a new tab if it is already running. **Remove from this list** there also removes it from the start page.',
            'On macOS, they are in the **Dock** menu of Baku (right-click on its icon, or a long click): one opens in Baku. Their number follows the number of recent items set in macOS (System Settings › Desktop & Dock), 10 by default.',
            'The installed version is shown under the name of Baku; what is new is in the [release notes](#releases).',
          ],
        },
        { type: 'h', text: 'Demo mode' },
        {
          type: 'p',
          text: 'Run in a browser rather than as an application, Baku works in **demo mode**: the workspaces are simulated (Contoso.Shop, Fabrikam.Logging…) and the open buttons are disabled. Open a workspace from the **Recent** list to discover the interface.',
        },
        {
          type: 'tip',
          text: 'Open a file of the [Explorer](#explorer) to edit it in the centre of the window, with the [language servers](#intelligence) of C# and TypeScript. Every action is also in the [command palette](#commands) ({key:commandPalette}).',
        },
      ],
    },
    tabs: {
      title: 'Workspace tabs',
      summary: 'One tab per workspace, at the top of the window, reopened at start-up.',
      keywords:
        'tab tabs new close next previous reorder drag middle click restore start-up solution rename name alias',
      blocks: [
        {
          type: 'p',
          text: 'Each workspace (folder, solution or project) has its **tab** in the title bar, like projects in Rider. Opening a workspace that is already open simply brings back its tab: never two tabs for the same solution.',
        },
        { type: 'h', text: 'Open and close' },
        {
          type: 'list',
          items: [
            '**New tab**: the **+** button right of the tabs, or {key:newWorkspaceTab}. It shows the [start page](#start); the workspace you open there takes its place.',
            '**Close**: the cross of the tab, a **middle click**, or {key:closeWorkspaceTab} for the active tab. Closing the last tab leaves the start page.',
            '**Right click** on a tab: new tab, rename, close this tab, close the others.',
            '**Next tab**: {key:nextWorkspaceTab}; **previous**: {key:previousWorkspaceTab}.',
          ],
        },
        { type: 'h', text: 'Reorder' },
        {
          type: 'p',
          text: '**Drag** a tab to the left or the right: a marker shows where it will be dropped.',
        },
        { type: 'h', text: 'Rename' },
        {
          type: 'list',
          items: [
            '**Double click** a tab, **F2** when it has the focus, **Rename workspace…** in its menu or the palette: the name is edited in place, **Enter** confirms, **Escape** cancels. This name only exists in Baku (tab, start page, status bar): nothing changes on disk, and the tab’s tooltip recalls the original name.',
            '**Restore the name** (tab menu), or an empty name, gives the workspace its own name back.',
            'To rename the `.sln` or `.slnx` file itself: **Rename solution…** ({key:renameFile}) on the solution, in the [explorer](#explorer).',
          ],
        },
        { type: 'h', text: 'With the keyboard' },
        {
          type: 'list',
          items: [
            'The **left and right arrows** move from tab to tab when one of them has the focus.',
            '**Del** closes the focused tab; the **Menu key** or **Shift+F10** opens its menu.',
          ],
        },
        {
          type: 'tip',
          text: 'Open tabs are **reopened at start-up**, in the same order, with the same active tab; each workspace is read again to take into account the files changed meanwhile.',
        },
        { type: 'h', text: 'One workspace at a time' },
        {
          type: 'p',
          text: 'Prefer a window with a single workspace? **Settings › General › Workspace tabs** ({key:settings}): off, opening a solution replaces the one of the current tab, and the other tabs are closed.',
        },
      ],
    },
    explorer: {
      title: 'Explorer',
      summary:
        'The solution and its projects, or the files of the folder, with an icon per file type.',
      keywords:
        'attach attached detach folder rider front-end explorer solution project files folder icons tree ignored git bin obj node_modules dependencies packages nuget frameworks references msbuild sdk disk changed reload sync watch new file template class interface record enum component angular rename delete trash cut copy paste move drag terminal path reveal finder',
      blocks: [
        {
          type: 'p',
          text: 'The **Explorer** panel shows the workspace of the active tab. Each tab keeps its own tree (expanded folders, selection).',
        },
        {
          type: 'p',
          text: '**Related files are nested** under their main file, as in Visual Studio and Rider: `Designer.cs` and cultures under the `.resx`, `appsettings.*.json` under `appsettings.json`, `.xaml.cs`, `.razor.css`, `.min.js`, Angular files under their component, lock files under `package.json`… The projects’ `DependentUpon` and Visual Studio’s `.filenesting.json` files (solution, then project) apply too. **→** expands a file with nested files, a click opens it; the nesting button of the bar (or the Settings) shows everything flat. Renaming, moving or deleting a file offers to do the same with its nested files.',
        },
        {
          type: 'p',
          text: 'The explorer follows the disk: what another program creates, renames or deletes appears at once, an open file changed elsewhere is reloaded, and if you modified it, the editor asks which version to keep.',
        },
        {
          type: 'p',
          text: 'In the **Solution** view, items are sorted by name: solution folders, then projects, then solution items. The **A→Z** button of the explorer toolbar switches back to the order of the `.sln` file.',
        },
        { type: 'h', text: 'Two views' },
        {
          type: 'list',
          items: [
            '**Solution**: the solution, its solution folders and its projects, as in Rider or Visual Studio. An expanded project shows the files of its folder.',
            '**Files**: the folder as it is on disk. A folder opened on its own (without a solution) is always shown this way.',
          ],
        },
        { type: 'h', text: 'Dependencies (MSBuild)' },
        {
          type: 'p',
          text: 'Projects appear at once; a moment later, MSBuild (the one of the installed **.NET SDK**) evaluates them in the background. Each expanded C#, F# or Visual Basic project then shows a **Dependencies** node: its **frameworks**, its NuGet **packages** with their versions (including those of `Directory.Packages.props`) the **projects** it references and its **assemblies** (`.dll` files and COM references of classic projects). The target framework also appears, discreetly, after the project name.',
        },
        {
          type: 'tip',
          text: 'The status bar shows the MSBuild version in use. Without a .NET SDK (version 8 or newer), it shows “.NET SDK not found”: the explorer stays usable, without the dependencies. Results are cached and computed again when a project file or a `Directory.Build.props` changes.',
        },
        { type: 'h', text: 'Ignored files' },
        {
          type: 'p',
          text: 'What `.gitignore` excludes (`bin`, `obj`, `node_modules`…) is hidden. The eye button shows it, dimmed.',
        },
        { type: 'h', text: 'Attached folders' },
        {
          type: 'p',
          text: 'As with Rider’s “Attach Existing Folder”, attach to the solution a folder that is not part of it, for example the Angular or React `UI` front-end next to the API: right click on the solution, **Attach folder…** (also in the command palette, {key:commandPalette}). The folder can be anywhere on the disk.',
        },
        {
          type: 'list',
          items: [
            'Each attached folder is a **root** of the explorer, with its own icon, in the order of attachment: next to the solution in the **Solution** view, next to the workspace folder in the **Files** view. Each keeps its expanded folders, and revealing one of its files expands it.',
            'Everything works there as elsewhere: opening and saving files (the tooltip of a tab gives the folder name), disk sync, [search](#search) (results after those of the workspace, or limited to the folder with **Find in folder**), npm scripts of its `package.json` files in the [tasks](#tasks), **Open in terminal**, links of the Markdown preview.',
            '**Rename label** ({key:renameFile}) changes the name shown, not the folder’s; **Detach folder** removes it from the workspace without deleting anything on disk.',
          ],
        },
        {
          type: 'tip',
          text: 'Baku saves attached folders in its own data, per solution: they come back the next time it is opened, and your `.sln` or `.csproj` does not change.',
        },
        { type: 'h', text: 'With the keyboard' },
        {
          type: 'list',
          items: [
            '**Up and down arrows**: previous or next item; **Home** and **End**: first and last.',
            '**Right arrow** expands a folder or a project, **left arrow** collapses it or goes to the parent; **Enter** expands or collapses.',
          ],
        },
        { type: 'h', text: 'Right click: create, rename, move' },
        {
          type: 'p',
          text: 'A **right click** on a row (or the **Menu** key, or **Shift+F10**) opens its actions, depending on what it is: solution, project, folder, file or dependency. A right click on the **empty area** below the rows (or **Shift+F10** with no row selected: **Escape** clears the selection) opens the menu of the view. **Solution** view: **Add** (new project, existing projects, files or folder, solution folder), **Attach folder…**, **Open in the Files view**, **Collapse all**, sort order, **Refresh**. **Files** view: **New file…**, **New folder**, **Add existing**, **Paste** at the root, **Attach folder…**, **Refresh**.',
        },
        {
          type: 'list',
          items: [
            '**New file…**: a name and a template: C# class, interface, record, enum or struct (namespace of the project and folder, file-scoped from C# 10), Razor view, TypeScript file, standalone Angular component (its folder with `.ts`, `.html` and the style sheet of angular.json: CSS, SCSS, Sass or Less, [Sass and Less](#styles)), JSON, Markdown or empty file. It opens in the editor.',
            '**New folder**, then type its name.',
            '**Add existing**, on a project or a folder: **Files…** or **Folder…** chosen anywhere on the disk and copied there. A classic project (without SDK), which lists each of its files, gets them too; the repository, packages and outputs of a copied folder (`.git`, `node_modules`, `bin` and `obj` of a project) are left out.',
            '**Properties** ({key:itemProperties}), on a file of a .NET project: its [build action](#projects), its copy to the output directory, its name as an embedded resource.',
            '**Rename** ({key:renameFile}) in place: **Enter** confirms, **Escape** cancels; a name refused by a system or already taken is flagged. Renaming a C# file does not rename its class yet.',
            'On the solution, **Rename solution…** ({key:renameFile}) renames the `.sln` or `.slnx` (its extension stays) and reopens it in the same tab; the files nested under it follow if you agree.',
            '**Edit as text**, on the solution or a project, opens its `.sln`, `.slnx` or `.csproj` in the editor: saving it reads the solution again and evaluates the project again.',
            '**Delete** ({key:deleteFile}) moves to the system trash, after a confirmation. If it is unavailable, Baku offers a permanent delete, with a second warning.',
            '**Cut** ({key:cutFile}), **Copy** ({key:copyFile}), **Paste** ({key:pasteFile}) into a folder: a name already taken becomes `Order (2).cs`.',
            '**Open in terminal**, **Find in folder** (the [search](#search) limited to that folder), **Reveal** in File Explorer, Finder or the file manager, **Copy path** and **Copy relative path**.',
          ],
        },
        {
          type: 'p',
          text: 'In the **Files** view, drag a file or a folder onto another folder to move it there (onto the empty area: to the root). Moving a folder asks for a confirmation; **Escape** cancels the drag.',
        },
        {
          type: 'tip',
          text: 'A project also offers Build, Rebuild and Clean; its Properties come with version 1.',
        },
      ],
    },
    search: {
      title: 'Find in files',
      summary: 'Find a text or a regular expression in every file of the workspace.',
      keywords:
        'search find files text regex regular expression case whole word include exclude glob ignored',
      blocks: [
        {
          type: 'p',
          text: 'The **Search** panel ({key:findInFiles}) searches the files of the workspace of the active tab, in parallel and away from the interface: results come as they are found, grouped by file. Each tab keeps its own search.',
        },
        { type: 'h', text: 'Search' },
        {
          type: 'list',
          items: [
            '{key:findInFiles} shows the panel and puts the cursor in the field; the search starts as soon as you stop typing, **Enter** runs it again at once.',
            'The three buttons of the field: **Match case**, **Whole word** and **Regular expression** (Rust syntax, as ripgrep).',
            'The summary gives the number of results and files. Beyond 20,000 results the search stops: narrow it.',
            'The square stops a long search (or **Esc** in the field); the cross clears the search.',
          ],
        },
        { type: 'h', text: 'Files to include or exclude' },
        {
          type: 'list',
          items: [
            'The filter button shows two fields: patterns separated by commas, in the `.gitignore` syntax (`*.cs`, `src/**`, `tests/`).',
            'What `.gitignore` excludes (`bin`, `obj`, `node_modules`…) is skipped; the eye button adds it to the search. Binary files and files over 4 MB are always left out.',
          ],
        },
        { type: 'h', text: 'With the keyboard' },
        {
          type: 'list',
          items: [
            '**Down arrow** in the field moves to the results; **up and down arrows**, **Home** and **End** move in them.',
            '**Right arrow** expands a file, **left arrow** collapses it or goes back to the file; **Enter** opens the result.',
          ],
        },
        { type: 'h', text: 'Replace in files' },
        {
          type: 'list',
          items: [
            '{key:replaceInFiles}, or the arrow left of the field, shows the **Replace** field; **Enter** or the **Replace all…** button opens the preview.',
            'With a regular expression, `$1`, `$2`… take the groups back, `$0` the whole match, `\\n` makes a line break (the file’s own).',
            'The preview shows each replacement, file by file: untick a file or a single occurrence to leave it.',
            'Open files are changed in the editor (undoable, to be saved); the others are written to the disk in their own encoding and line ends, unless they changed since the preview.',
          ],
        },
        {
          type: 'tip',
          text: '**Undo** in the notification, or **Undo the last replace in files** in the palette, takes the whole replace back, as long as the files did not change since.',
        },
      ],
    },
    projects: {
      title: 'Projects and solution',
      summary:
        'Properties of a project (as in Rider), and editing the solution: projects, solution folders, items.',
      keywords:
        'file properties build action embedded resource embeddedresource content copy to output directory custom tool logicalname getmanifestresourcestream existing folder properties project csproj msbuild directory.build.props targetframework multi-targeting nullable langversion defineconstants configuration debug release package nuget version references reference dll assembly hintpath com cycle solution sln slnx solution folder new project dotnet new template add remove move drag convert migrate',
      blocks: [
        {
          type: 'p',
          text: 'Right click on a C#, F# or Visual Basic project of the **Solution** view, **Properties** (also “Project: properties…” in the palette, {key:commandPalette}): the properties window of the project opens, as in Rider.',
        },
        { type: 'h', text: 'Project properties' },
        {
          type: 'list',
          items: [
            '**Application**: assembly name, root namespace, output type, startup object, icon, manifest, WPF and Windows Forms; assembly information (company, product, copyright, assembly, file and informational versions, neutral language).',
            '**Build**: target frameworks (several: multi-targeting), configurations, nullable reference types, implicit usings, language version, platforms, platform target, prefer 32-bit, unsafe code, overflow checking, compilation symbols, optimization, deterministic build; **Warnings and errors** (level, warnings as errors or suppressed); **Output and symbols** (folders, XML documentation, debug symbols); **Code analysis** (.NET analyzers, level, code style on build).',
            '**Package**: id, version, title, authors, description, release notes, tags, project URL, icon, README, license (expression or file), repository, package and symbols generated on build.',
            '**Signing**: sign the assembly with a strong name key (`.snk`), delay or public signing; **New key…** creates an RSA key pair next to the project and selects it.',
            '**Debug** (SDK projects): the launch profiles of `Properties/launchSettings.json`, those Run and Debug (F5) start from the toolbar. Add a **Project** profile (as `dotnet run`) or an **Executable** one, duplicate, rename or delete it; set its command, arguments, working directory, addresses (`ASPNETCORE_URLS`), browser launch and environment variables. The file is created when missing; its other keys are kept.',
            '**Web**: for ASP.NET Core, the IIS Express address, SSL port and authentication (`iisSettings` of `launchSettings.json`); for a classic ASP.NET project (MVC 5, Web Forms), the IIS Express address (`IISUrl`, the one Baku serves on launch), the server, SSL port, 64-bit IIS Express and authentication, written in the project file as Visual Studio does.',
            '**References**: the referenced projects (add a project of the solution, remove) and the list of NuGet packages with their versions; **Manage** opens the [NuGet manager](#nuget).',
          ],
        },
        {
          type: 'p',
          text: 'Each value comes from MSBuild (the installed .NET SDK) and says where it comes from: **Project file**, an imported file such as `Directory.Build.props` (clicking the badge opens it), **SDK default** or **Not set**. Compilation symbols, optimization, platform target, output folder and warnings are set for **all** configurations or for one (Debug, Release); a project with several platforms also offers each pair (`Release|x64`).',
        },
        {
          type: 'tip',
          text: 'Saving writes the value where it is defined: in `Directory.Build.props`, it changes for every project below it. The **Write in the project** button keeps it for this project only. Files keep their formatting and comments; classic projects (without SDK, with `packages.config`) are edited too.',
        },
        { type: 'h', text: 'References' },
        {
          type: 'list',
          items: [
            'Right click on a project, **Add reference**, or on its **Dependencies** node or one of its groups: **Add NuGet package…** opens the [NuGet manager](#nuget) on the project, Browse tab.',
            '**Add project reference…**: tick one or several projects of the solution. A project that would close a circular dependency (the chain is shown) or whose target frameworks do not suit the project’s (`net48` cannot reference `net8.0`) cannot be ticked, with the reason.',
            '**Add assembly / file reference…**: a `.dll` (or `.exe`, `.winmd`) of the repository, suggested as you type, or found with **Browse…**; the project gets a `Reference` with a `HintPath` relative to it. COM references of classic projects are shown and removed, not added.',
            '**Remove reference** on a referenced project or assembly, after a confirmation; **Remove** on a package (see [NuGet](#nuget)).',
            'Baku writes the project file with its formatting kept, then restores the packages (Output panel) and evaluates the projects again. In the palette ({key:commandPalette}): “Project: add project reference…”, “Project: add assembly reference…”.',
          ],
        },
        { type: 'h', text: 'Properties of a file' },
        {
          type: 'p',
          text: 'Right click on a file of a project, **Properties** ({key:itemProperties}; also “File: properties…” in the palette for the active document).',
        },
        {
          type: 'list',
          items: [
            '**Build action**: `Compile`, `Content`, `EmbeddedResource`, `None`…, or **Excluded from the project** (the file stays on disk).',
            '**Copy to output directory**: never, if newer, or always.',
            '**Resource name**, for an embedded file: the name given by its path is shown with the code that reads it (`GetManifestResourceStream("App.Assets.logo.svg")`), ready to copy; type another one to set it (`LogicalName`).',
            '**Custom tool** and its namespace, for example `PublicResXFileCodeGenerator` for a `.resx` file.',
          ],
        },
        {
          type: 'p',
          text: 'Baku writes the fewest lines in the project file, and none when the .NET SDK already gives the value asked. **Included by** says what brings the file in the project: its own line, an imported file, or the SDK.',
        },
        { type: 'h', text: 'Editing the solution' },
        {
          type: 'list',
          items: [
            'Right click on the solution or a solution folder, **Add**: **New project…** (templates of `dotnet new`: library, console, web API, tests…), **Existing projects…**, **Existing folder…**, **Existing files…**, **New solution folder…**.',
            '**Existing projects…** and **Existing files…** take several at a time, typed with suggestions or browsed. Files added on the solution itself go in **Solution Items**, created if needed: a solution has no other place for them.',
            '**Existing folder…** shows what a folder holds: tick its projects, and add or not its other files. Its sub-folders become solution folders (`tools/Seeder/Seeder.csproj` goes in **tools**). Nothing is moved or copied on disk.',
            'In the **New project** window, the templates are grouped (Web, Desktop and mobile, Tests, Libraries, Cloud and other); each has an icon for its kind of project (console, web API, Blazor, xUnit, WPF, MAUI, Aspire…) and a badge for its language (C#, F#, VB), which follows the **Language** field.',
            'A solution folder can be **renamed** or **removed**; a project can be **removed from the solution**. Its files stay on disk, unless the box “also move its files to the trash” is ticked.',
            'Dragging a project or a solution folder onto another folder (or onto the solution) moves it there.',
            'A `.sln` solution can be **converted to .slnx** (right click on the solution): the `.slnx` is written next to it and opened in the tab.',
          ],
        },
        {
          type: 'p',
          text: 'The `.sln` and `.slnx` files are written by the library of Visual Studio and of the .NET SDK: project ids and configurations are kept. A change made outside Baku (project or solution) is picked up by itself.',
        },
        { type: 'h', text: 'Configuration Manager' },
        {
          type: 'p',
          text: 'The configuration picker of the title bar (`Debug|Any CPU`, left of the startup project) ends with **Configuration Manager…** (also in the palette): at the top, the active solution configuration and platform, each with **New**, **Rename** and **Remove**; below, for each project, the configuration and platform it builds in the active solution configuration, and the **Build** and **Deploy** boxes. Each change is written at once to the `.sln` or `.slnx`.',
        },
        {
          type: 'list',
          items: [
            'A new configuration (Staging…) or platform (x64, x86, ARM64…) **copies the settings** of an existing one: each project’s choice is kept.',
            'With **Also create in the projects**, each project declares it (`<Configurations>`, `<Platforms>` of an SDK project) and gets a copy of the property groups of the copied one (symbols, optimisation…); a legacy project gets its `Configuration|Platform` groups, with `PlatformTarget` for the platform.',
            'Renaming or removing only changes the solution: the projects’ configurations stay in their files. The last configuration or platform cannot be removed.',
          ],
        },
      ],
    },
    nuget: {
      title: 'NuGet packages',
      summary:
        'Search, install, update, consolidate and uninstall NuGet packages in one or several projects, .NET or .NET Framework.',
      keywords:
        'nuget package packagereference packages.config directory.packages.props central package management versionoverride source feed nuget.config restore update consolidate vulnerability deprecated prerelease licence license dependencies framework compatibility azure artifacts github packages',
      blocks: [
        {
          type: 'p',
          text: 'Right-click the solution, **Manage NuGet packages for the solution…**, or a project (or its **Packages** node), **Manage NuGet packages…**; also “NuGet: manage the packages…” in the palette ({key:commandPalette}) and the **Manage** button of the References section of the project properties. The **scope** chooses the whole solution or one project.',
        },
        {
          type: 'list',
          items: [
            '**Browse**: search on the sources of `nuget.config` (all of them, or one), prereleases included when the switch is on.',
            '**Installed**: the packages of the projects in scope, with their version; a badge tells of an update, a known vulnerability or a deprecated package.',
            '**Updates**: the packages with a newer version **usable by the frameworks of their projects** (a newer incompatible version is pointed out, never offered), and **Update all**.',
            '**Consolidate**: one package in several versions across the projects; choose the version and consolidate.',
            '**Filters** (Installed, Updates, Consolidate): update available (major, minor, patch), vulnerable (by severity: low, moderate, high, critical), deprecated, prereleases, latest version incompatible with the frameworks of the projects; the filters add up and combine with the search text.',
            '**Export…**: the shown list (or every installed package) as CSV, JSON or Markdown, one row per package or per project, with the chosen columns: installed version, available version compatible with the frameworks, latest version, update, vulnerability and severity, security advisories, deprecation and replacement, prerelease, project format, file, source.',
          ],
        },
        {
          type: 'steps',
          items: [
            'Choose a package in the list: its details show (description, authors, licence, dependencies per framework, security advisories, replacement of a deprecated package).',
            'Choose the version, then tick the projects: the compatibility with their frameworks shows.',
            'Install, update or uninstall: the projects are changed, then the packages restored in the **Output** panel.',
          ],
        },
        { type: 'h', text: 'Dependencies and build order' },
        {
          type: 'p',
          text: '**Project dependencies and build order…** (menu of the solution or of a project in the explorer, palette), as in Visual Studio: for a project, the projects built before it. Its project references are checked and fixed; the other boxes are dependencies written in the solution (`ProjectDependencies` of a `.sln`, `BuildDependency` of a `.slnx`), which MSBuild follows. A box that would make a circular dependency is disabled; the **Build order** tab shows the resulting order.',
        },
        {
          type: 'p',
          text: 'After **Build** or **Rebuild solution**, starting a project (Debug, Run) does not build it again when nothing changed. A **.NET Framework** program starts without debugger (netcoredbg only debugs .NET): its output goes to the Output panel, without a console window.',
        },
        { type: 'h', text: 'Project formats' },
        {
          type: 'table',
          head: ['Format', 'What Baku changes'],
          rows: [
            [
              '`PackageReference` (SDK or classic)',
              'The version of the reference where it is written (the project, or `Directory.Build.props`), else a new reference in the project; restored by `dotnet restore`.',
            ],
            [
              'Central package management (`Directory.Packages.props`)',
              'The central `PackageVersion` (one version for every project), or the `VersionOverride` of a project that has one; the project gets a reference without version.',
            ],
            [
              '`packages.config` (.NET Framework)',
              'The package and its dependencies are downloaded into the `packages/` folder; `packages.config`, the `HintPath` references and the `build/` imports of the project are updated.',
            ],
          ],
        },
        {
          type: 'tip',
          text: '`packages.config`: content files, `install.ps1` scripts and `web.config` transformations are not applied (a notification says so). Uninstalling a package leaves its dependencies and the `packages/` folder.',
        },
        { type: 'h', text: 'Sources and credentials' },
        {
          type: 'p',
          text: 'Sources come from the `nuget.config` files (folder of the solution and its parents, then the user’s and the machine’s), read as `dotnet` reads them. Private feeds (Azure Artifacts, GitHub Packages…) use the credentials of `nuget.config` or of the installed NuGet credential providers: Baku stores none and never shows them. Searches wait for the typing to end and keep their answers a few minutes; **Refresh** reads everything again.',
        },
      ],
    },
    retarget: {
      title: 'Change target framework',
      summary:
        'Move a whole solution (or a few projects) to another framework in one operation: net8.0 → net10.0, net48 → net481, multi-targeting.',
      keywords:
        'target framework retarget targetframework targetframeworks targetframeworkversion multi-targeting net10.0 net9.0 net8.0 netstandard net48 net481 .net framework directory.build.props global.json sdk langversion nullable packages.config requirereinstallation nu1701 upgrade',
      blocks: [
        {
          type: 'p',
          text: 'Right-click the solution or a project, **Change target framework…**; also “Solution: change target framework…” in the palette ({key:commandPalette}) and the link of the Build section of the [project properties](#projects). Opened on a project, the window ticks only that one (and the projects that share its definition).',
        },
        {
          type: 'steps',
          items: [
            'Choose the **target framework**: the known frameworks and those of the installed SDKs; the SDK that builds it is shown.',
            'Choose how it applies: **Same family** replaces net8.0 with net10.0 and keeps netstandard2.0, **Replace** keeps the target only, **Add** multi-targets.',
            'Check each project: current → new frameworks, the file that changes (the project, or `Directory.Build.props` for every project that depends on it), the notes and the packages.',
            'Untick what must not change, then apply: everything is written, or nothing. The packages are then restored in the **Output** panel and the explorer reads the projects again.',
          ],
        },
        { type: 'h', text: 'What Baku checks' },
        {
          type: 'list',
          items: [
            '**Where the framework is defined**: it is changed once, where it is written (formatting and comments kept); `TargetFramework` becomes `TargetFrameworks` in place, and back. A computed or conditioned value is reported, to change by hand.',
            '**NuGet packages**: those without files for the new framework, or with .NET Framework files only (warning NU1701), with the newest version that has some, to update in the same operation; platform packages (EF Core, Microsoft.Extensions…) can be aligned on the new .NET version.',
            '**SDK**: a warning when no installed SDK builds the target, or when `global.json` pins an SDK that is too old (Baku offers to update it).',
            '**C#**: the default C# version that changes, a pinned `LangVersion`, `Nullable` on a framework without its attributes (for information).',
          ],
        },
        {
          type: 'tip',
          text: '.NET Framework projects without SDK move from one version to another (`TargetFrameworkVersion`, v4.7.2 → v4.8.1); their `packages.config` follows, and the packages whose files change are marked `requireReinstallation`, as Visual Studio does. Converting them to SDK-style projects to move to .NET is a separate step this tool does not take.',
        },
      ],
    },
    editor: {
      title: 'Editor',
      summary: 'File tabs, preview, highlighting, saving, go to file and back / forward.',
      keywords:
        'search everywhere double shift go to all types actions text recent editor file tab preview pin save modified highlighting monaco go to file quick open fuzzy symbol back forward history navigation local history versions restore timeline',
      blocks: [
        {
          type: 'p',
          text: 'A **click** on a file of the [explorer](#explorer) opens it as a **preview** (italic title): the next file replaces it. A **double click**, **Enter** or an edit keeps it open.',
        },
        {
          type: 'list',
          items: [
            '**Save**: {key:save}; a dot on the tab shows a modified file.',
            '**Close** the tab: {key:closeTab}, its cross or a middle click; Baku asks for confirmation for a modified file.',
            '**Right click** on a tab: close, close others, close all; **Copy** gives the file name, the path of its folder, its full path or its relative path (also in the palette, {key:commandPalette}, for the active file).',
            'Highlighting: C#, Razor, TypeScript, JavaScript, HTML, Angular templates, CSS, SCSS, Sass, Less, JSON, XML (projects), YAML, Markdown, SQL, PL/SQL, PowerShell, shell, Dockerfile, .http and .env files; the language of a file is changed from the status bar ([editor groups](#groups)).',
            'A very large file opens read-only, without highlighting, to stay fluid.',
          ],
        },
        { type: 'h', text: 'Go to file, symbol, back and forward' },
        {
          type: 'list',
          items: [
            '**Go to file**: {key:quickOpen}, then a few letters of its name or path, in any order of words: the file name counts more than its folders, word starts and capitals (`oc` for `OrdersController.cs`) more than letters inside a word. The files of the attached folders are included; what `.gitignore` excludes is not.',
            'In the same field, `@` lists the **symbols of the open file** and `#` searches the **symbols of the workspace** (from the language servers); `>` switches to the commands.',
            '**Back** ({key:navigateBack}) and **forward** ({key:navigateForward}) return to the places you left by a jump: go to definition, a search result, the Error List, go to file or symbol, a file opened from the explorer, or a move of more than ten lines that you did not type.',
          ],
        },
        { type: 'h', text: 'Search everywhere' },
        {
          type: 'p',
          text: '**Search everywhere** ({key:searchEverywhere}) finds anything of the workspace from one field, as in Rider, in its tabs **All**, **Files**, **Types**, **Symbols**, **Actions**, **Text** and **Settings**; **Tab** goes to the next tab.',
        },
        {
          type: 'list',
          items: [
            'The files come first, at once (from the index of the workspace); the types and symbols of the language servers (C# and TypeScript) follow as each server answers.',
            '**Text** searches the content of the files, as the [search](#search) panel does.',
            'The items chosen recently come first; with an empty field, they are listed alone.',
          ],
        },
        { type: 'h', text: 'Local history' },
        {
          type: 'p',
          text: 'Baku keeps a copy of each file each time it is saved, outside the workspace (and, the first time, the version before). **Local history…** in the tab menu, or the **Local history of the file** command of the palette ({key:commandPalette}), lists the versions and compares the chosen one with the current text; **Restore this version** puts it back in the editor, as one undoable edit. The last 100 versions of a file are kept, for 30 days at most.',
        },
      ],
    },
    intelligence: {
      title: 'Code assistance (C#, TypeScript, Angular)',
      summary:
        'Completion, hovers, signatures, navigation, diagnostics and colours of the C#, TypeScript / JavaScript and Angular language servers.',
      keywords:
        'code action actions light bulb quick fix refactoring extract introduce inline organize imports format formatting intellisense completion suggestion hover tooltip signature parameters definition implementation references rename symbols diagnostic error warning roslyn typescript javascript angular node tsserver semantic colours readonly const language server lsp download offline ngserver template component inlay hints parameter names inferred types',
      blocks: [
        {
          type: 'p',
          text: 'The first C# file of a tab starts the Roslyn **language server** (VS Code’s, MIT licence) for that tab. It loads the opened solution or project, then completion, hovers and diagnostics come; the status bar shows how far it is.',
        },
        {
          type: 'list',
          items: [
            '**Completion** as you type, or {key:triggerSuggest}; {key:triggerSuggest} again shows the documentation of the selected item.',
            '**Parameters** of a method when the parenthesis opens, or {key:parameterHints}.',
            '**Hover**: pointing at a symbol shows its declaration and documentation.',
            '**Go to definition**: {key:goToDefinition} or {key:mod}+click, even in another file, or into the framework or a NuGet package ([decompiled sources](#decompiled)); {key:peekDefinition} shows it in a peek.',
            '**Implementations**: {key:goToImplementation}; **references**: {key:findReferences}, in a peek: the list of references on the left, grouped by file, and the code on the right; a double click opens the file.',
            '**Diagnostics**: errors and warnings underlined as you type, details on hover; {key:nextProblem} goes to the next one.',
            '**Rename**: {key:rename} on a symbol (also in the right-click menu), type the new name: the preview lists every change, file by file, before and after; uncheck a file to leave it as it is. Open files change in their editor (undo there takes the rename back), the others are written to the disk.',
            'Types, functions, methods, variables, parameters and properties recognised by the server take the colours of the palette; **declarations** are in bold, and **read-only** symbols (`const`, `readonly`) take their own colour.',
            '**Inlay hints**: the name of the parameter before an argument that does not already say it (`quantity: 2`, `total: order.Sum()`) and the type of a `var`, a lambda parameter or an inferred return (`: Order`), discreetly in the code. **Settings › Editor** ({key:settings}): always, only while holding {key:inlayHold}, or never.',
            '**References above members** (C#, Rust): the number of references of each type and method; a click shows them in the peek view. Set in **Settings › Editor**, with the commands of the tests.',
          ],
        },
        { type: 'h', text: 'Code actions and formatting' },
        {
          type: 'list',
          items: [
            'A **light bulb** in the margin shows that the server offers actions at the cursor: quick fixes of the diagnostics (add a `using` or an `import`, change a type…), refactorings (extract a method or a constant, introduce a variable or a parameter, inline…) and source actions (organise the imports). Open the menu with {key:codeActions} or a click on the bulb; **Refactor...** and **Source Action...** of the right-click menu show only those kinds.',
            'When the server offers several variants of an action (Roslyn: “Introduce local”, “Fix All” in the document, the project or the solution), they are listed as “Action › Variant”.',
            'An action that changes one file applies at once (undo takes it back); one that changes several files opens the same preview as the rename, file by file, before it applies. After an extraction (TypeScript), the rename of the new name follows.',
            '**Format the document**: {key:formatDocument}; **the selection**: {key:formatSelection}; both are in the right-click menu. The server follows the settings of the project (`.editorconfig` for C#).',
            '**Format on save**: **Settings › Editor** ({key:settings}), off by default; trailing whitespace and the final newline: see [Whitespace and indentation](#whitespace).',
          ],
        },
        { type: 'h', text: 'First use' },
        {
          type: 'p',
          text: 'The server (about 65 MB) is downloaded once from nuget.org, checked (SHA-256 digest) and installed in Baku’s data. The editor stays usable meanwhile; the cross in the status bar cancels the download.',
        },
        {
          type: 'tip',
          text: 'Roslyn needs the **.NET 10 SDK** (its runtime at least): without it, the status bar says so and the editor keeps highlighting only. Projects may target an older .NET.',
        },
        { type: 'h', text: 'TypeScript and JavaScript' },
        {
          type: 'p',
          text: 'The first `.ts`, `.tsx`, `.js` or `.jsx` file of a tab (Angular `.component.ts` files included) starts **typescript-language-server** (Apache 2.0 licence) on the **Node.js** of the machine. In a [trusted folder](#trust), it uses the TypeScript of the workspace (`node_modules/typescript`) when there is one, else the one Baku downloads (about 5 MB from the npm registry, checked the same way).',
        },
        {
          type: 'list',
          items: [
            'An **attached folder** with its own `tsconfig.json`, `jsconfig.json` or `package.json` gets its own server, named after it in the status bar: its files are checked with its settings and its TypeScript.',
            'Completion offers the exports of the other files and packages: choosing one adds its `import`.',
          ],
        },
        {
          type: 'tip',
          text: 'The server needs **Node.js 22.22.2** or newer (an LTS version from nodejs.org): without it, the status bar says so; once Node.js is installed, click the item to start the server again.',
        },
        { type: 'h', text: 'Angular' },
        {
          type: 'p',
          text: 'In an **Angular project** (a folder with an `angular.json`, or an Nx `project.json` that builds with Angular, in the workspace or in an [attached folder](#explorer) such as a `UI` front-end), the first template or component starts **@angular/language-server** (MIT licence) on the same Node.js, next to the TypeScript server. In a [trusted folder](#trust), it uses the workspace’s `@angular/language-service` and TypeScript when it has them, else the pair Baku downloads (about 5 MB from the npm registry, checked the same way, with TypeScript if it is not there yet).',
        },
        {
          type: 'list',
          items: [
            'In the **templates** (`.html` files and inline `template`): completion of the component’s members, of the `@for` variables, pipes, blocks and elements; hovers; go to the definition of a property in its component; references; rename; the template’s errors underlined (an unknown property, a missing pipe).',
            'In a **component**’s `.ts` file, TypeScript keeps everything outside Angular; inside the `@Component` decorator (inline template, `templateUrl`, `styleUrl`), both servers answer and Baku joins their results without duplicates. References and rename of a property include its uses in the templates.',
            'Templates keep their highlighting: the Angular server does not colour them.',
          ],
        },
        { type: 'h', text: 'Without internet access' },
        {
          type: 'steps',
          items: [
            'On a connected machine, in Baku’s sources: `npm run tools:bundle -- --platform win-x64` (or `linux-x64`, `osx-arm64`).',
            'Copy the resulting `baku-tools-….zip` file to the offline machine.',
            'In the [command palette](#commands), choose **Import language servers (offline bundle)…** then the file.',
          ],
        },
        {
          type: 'p',
          text: 'A failed server: click its status bar item, or **Restart the language server** in the palette. The servers of a tab stop with it.',
        },
      ],
    },
    diagrams: {
      title: 'Diagrams',
      summary:
        'Project dependencies, class diagrams and usages, explored with the keyboard or the mouse, and exported.',
      keywords:
        'diagram graph dependencies projects references cycle classes uml inheritance interface association calls usages callers hierarchy mermaid plantuml svg png export',
      blocks: [
        {
          type: 'p',
          text: 'Three diagrams, shown in a window that can be maximised: right-click in the explorer (the solution, a project, a folder, a file), in the editor (**Show class diagram**, **Show usages diagram**) or in the palette ({key:commandPalette}, “Diagram: …”).',
        },
        { type: 'h', text: 'The three diagrams' },
        {
          type: 'list',
          items: [
            '**Project dependencies**: the references between the projects, read from their files, then refined by the MSBuild evaluation (target frameworks on each project). **Cycles** are flagged in red. Options: NuGet and npm packages, attached folders, a solution folder filter, and **highlight** the dependencies or the dependents of the chosen project.',
            '**Class diagram** of a file, a folder, a project or the type at the cursor: the types with their members (visibility `+ # ~ -`, static underlined, abstract in italics), inheritance, implemented interfaces and associations (field and property types). **Add a type…** brings in another one.',
            '**Usages** of the member at the cursor: its callers on the left, what it calls on the right, grouped by type and by project. The **+** of a node (or the **I** and **O** keys) shows the next level.',
          ],
        },
        { type: 'h', text: 'Moving around' },
        {
          type: 'list',
          items: [
            'Drag the background to move the view, wheel to scroll, **Ctrl** + wheel to zoom; the overview at the bottom right shows where you are.',
            'With the keyboard: **Tab** enters the diagram, the **arrows** go to the next node, **Enter** opens the code, **Space** selects, **+**, **-** and **0** zoom or fit, **Shift** + arrows move the view.',
            'A click on a node or a relation shows its details on the right: members, relations, places in the code. A double click opens the code.',
            'The **List** view shows the same graph as an accessible tree: each item and its relations.',
          ],
        },
        {
          type: 'p',
          text: '**Export**: SVG or PNG image (in the colours of the theme), Mermaid text (in a Markdown file the preview draws) or PlantUML, saved or copied.',
        },
        {
          type: 'tip',
          text: 'Class and usage diagrams come from the language servers (Roslyn for C#, TypeScript): they wait until the server has loaded the projects. A very big graph folds its biggest groups; a click on a folded group unfolds it.',
        },
      ],
    },
    markdown: {
      title: 'Markdown',
      summary:
        'The formatted document next to its source, lists and tables as you type, pasted images, link checks and export to HTML.',
      keywords:
        'markdown md readme preview side by side reading mermaid diagram table task footnote alert emoji link image outline list continue format table paste image assets completion anchor broken link markdownlint lint diagnostics export html',
      blocks: [
        {
          type: 'p',
          text: 'A `.md` or `.markdown` file open in the [editor](#editor) offers three views, right of its tabs: **Source**, **Side by side** and **Preview**. Baku remembers the choice of each file.',
        },
        {
          type: 'list',
          items: [
            '**Side by side**: the preview follows your typing (a moment after the last key) and both sides scroll together, both ways.',
            '**Preview**: the document alone, to read it. Tab gives it the focus; the arrows and Page Down scroll it.',
            'With the keyboard, the left and right arrows move from one view to another; the [command palette](#commands) offers **Markdown: preview to the side** and the two others.',
          ],
        },
        { type: 'h', text: 'What the preview shows' },
        {
          type: 'list',
          items: [
            'GitHub Markdown: tables, task lists, footnotes, emoji (`:rocket:`), headings with their anchors.',
            'Alerts: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` and `[!CAUTION]`, in colour.',
            'Code blocks highlighted as in the editor (`cs`, `ts`, `bash`, `json`…).',
            '**Mermaid** diagrams (a `mermaid` block), in the colours of the theme; on an error, the message and the source are shown.',
            'The HTML of the document is cleaned: no script, no style, no form.',
          ],
        },
        {
          type: 'code',
          title: 'README.md',
          code: '> [!TIP]\n> `dotnet watch` reloads the API on every save.\n\n```mermaid\nflowchart LR\n  Web --> Api --> Db\n```',
        },
        { type: 'h', text: 'Links and images' },
        {
          type: 'list',
          items: [
            'A link to a file of the workspace (`docs/architecture.md`) opens it in the editor; `#anchor` scrolls the preview; a web address opens in the browser.',
            'Images: web images and the image files of the workspace (PNG, JPEG, GIF, WebP, SVG…, 8 MB at most) are shown. In [restricted mode](#trust), web images wait for a click: loading them tells their server that you read the document.',
            'Jira keys, GitHub references and Confluence links of the enabled plugins are links too ([Jira, Confluence, GitHub](#integrations)).',
          ],
        },
        { type: 'h', text: 'Writing' },
        {
          type: 'list',
          items: [
            '**Enter** at the end of a list item continues the list (`- `, `2. `, `- [ ] `, `> `); on an empty item, it ends the list.',
            '**Markdown: format the table** (palette or right-click) aligns the columns of the table under the cursor, its alignments kept.',
            '**Paste an image** (a screenshot): it is saved in an `assets/` folder next to the document and linked (`![](assets/…png)`).',
            'In a link, `](` offers the files of the workspace (relative paths) and `#` the headings of the document, or of the file before the `#`.',
            '**Markdown: export to HTML…** writes one HTML file: the workspace’s images embedded, light or dark as the reader’s system.',
          ],
        },
        { type: 'h', text: 'Diagnostics' },
        {
          type: 'p',
          text: 'Links to missing files and anchors without a heading are underlined, as are the rules of **markdownlint** (MIT licence; it runs apart, typing never waits). Configure it with a `.markdownlint.json` at the root of the workspace; without one, every rule but the line length (MD013).',
        },
        {
          type: 'code',
          title: '.markdownlint.json',
          code: '{\n  "default": true,\n  "MD013": false,\n  "MD033": { "allowed_elements": ["kbd"] }\n}',
        },
        {
          type: 'tip',
          text: 'The preview shows the current text, unsaved changes included. A file too large for highlighting has no preview.',
        },
      ],
    },
    panels: {
      title: 'Panels',
      summary:
        'Explorer, Search, Output, Terminal…: dockable panels around the centre, arranged the way you like.',
      keywords:
        'pin unpin auto hide panel panels dock docking layout zone group drag guides resize collapse explorer search outline output errors error list terminal tasks reset',
      blocks: [
        {
          type: 'p',
          text: 'The tools of Baku are **panels** docked around the centre: on the left, on the right, at the bottom (under the centre) or at the very bottom (full width). Several panels of a zone share a group of tabs, or several groups side by side or stacked, as in Visual Studio.',
        },
        {
          type: 'table',
          head: ['Panel', 'Default place', 'Content'],
          rows: [
            ['Explorer', 'left', 'the files and projects: [Explorer](#explorer)'],
            ['Search', 'left', 'find and replace in files: [Search](#search)'],
            [
              'Outline',
              'right (closed)',
              'the symbols of the active document: [Outline](#outline)',
            ],
            ['Output', 'bottom', 'the output of tasks and builds: [Tasks](#tasks)'],
            ['Error List', 'bottom', 'errors and warnings: [Build](#build)'],
            ['Terminal', 'bottom', 'shells: [Terminal](#terminal)'],
            ['Tasks', 'bottom', 'scripts and tasks: [Tasks](#tasks)'],
            ['Tests', 'bottom', 'the tests of the workspace: [Tests](#tests)'],
            ['Logs', 'bottom (closed)', 'log files, sources and traces: [Logs](#logs)'],
            ['Findings', 'bottom (closed)', 'CodeQL and SonarQube results: [Analysis](#analysis)'],
            ['Debug Console', 'bottom (closed)', 'output and expressions: [Debugging](#debug)'],
            [
              'Variables, Watch',
              'bottom (closed)',
              'values of a stopped program: [Debugging](#debug)',
            ],
            [
              'Call Stack, Breakpoints',
              'bottom (closed)',
              'frames and breakpoints: [Debugging](#debug)',
            ],
            ['Plugin views', 'right (closed)', 'Jira, Confluence, GitHub…: [Plugins](#plugins)'],
            ['AI assistant', 'right (closed)', 'chat and edits: [AI assistant](#ai)'],
          ],
        },
        {
          type: 'p',
          text: 'The closed ones open when they are needed (the debugging panels at the first stop) or from the **Panels** menu.',
        },
        { type: 'h', text: 'Show or close' },
        {
          type: 'list',
          items: [
            'The **Panels** button, on the right of the title bar, lists every panel: a check mark for the open ones, and their zone. The menu stays open to toggle several of them.',
            'Shortcuts: Explorer {key:toggleSidebar}, Output {key:togglePanel}, Search {key:findInFiles}, Terminal {key:newTerminal}. A shortcut shows the panel, or closes it when it is already on screen; the one of Search always shows it and puts the cursor in its field.',
            'The [command palette](#commands) offers **Show panel** for each of them.',
          ],
        },
        { type: 'h', text: 'Move a panel' },
        {
          type: 'steps',
          items: [
            '**Drag** the tab of the panel: **guides** appear on the edges of the window and in the middle of each group.',
            'Drop it on an edge guide to dock it in that zone, or on a group guide to **add it as a tab** or create a **new group** on the left, the right, above or below.',
            'Without dragging: **right click** on the tab (or **Shift+F10**) to dock it elsewhere, show it apart, close it or collapse its zone.',
          ],
        },
        { type: 'h', text: 'Pin or auto hide' },
        {
          type: 'list',
          items: [
            'The **pin** in the header of a group **unpins** it, as in Visual Studio: its tabs go to a strip on the edge of the window (left, right or bottom) and the centre takes the room back.',
            'Hover a tab of the strip: its panel slides over the editor, and hides when the pointer leaves. A **click** keeps it open until a click or the focus goes elsewhere.',
            'Keyboard: **Tab** reaches the tabs of the strip, **Enter** opens the panel and puts the focus in it, **Escape** hides it and gives the focus back where it was. The shortcuts and the **Show panel** command open it the same way.',
            'The lying pin of the open panel (or a **right click** on the tab of the strip) puts it back in its place. The pinned state is kept with the layout; with "reduce motion", the panel appears without sliding.',
          ],
        },
        { type: 'h', text: 'Resize' },
        {
          type: 'list',
          items: [
            'Drag the **handle** between a zone and the centre, or between two groups; with the keyboard, focus it and use the arrows.',
            'Double-click on a handle: default size of the zone, or half-and-half between two groups.',
          ],
        },
        {
          type: 'tip',
          text: 'The layout is kept from one session to the next. **Default layout**, at the bottom of the Panels menu or in the palette, puts every panel back in its place.',
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'Terminals in the bottom panel, with the shell of your choice: PowerShell, cmd, Git Bash, WSL, bash, zsh, fish.',
      keywords:
        'terminal console shell command prompt powershell pwsh cmd git bash wsl ubuntu zsh fish copy paste link split find search file link path line shell workspace',
      blocks: [
        {
          type: 'p',
          text: 'The **Terminal** panel runs shells in real pseudo-terminals: colours, full-screen programs (`vim`, `htop`) and resizing work as in a terminal of the system.',
        },
        { type: 'h', text: 'Open a terminal' },
        {
          type: 'steps',
          items: [
            '{key:newTerminal} or the **+** button of the panel opens a terminal with the default shell.',
            'It opens in the folder of the workspace, or in the folder selected in the **Files** view of the [Explorer](#explorer).',
            'Each terminal has its sub-tab: **left and right arrows** move from one to the other, **Del**, middle click or the cross close it.',
          ],
        },
        { type: 'h', text: 'Choose the shell' },
        {
          type: 'list',
          items: [
            'The arrow next to **+** lists the detected shells: on Windows cmd, Windows PowerShell, PowerShell 7, Git Bash and the WSL distributions; on macOS and Linux your login shell, bash, zsh, fish and PowerShell when installed.',
            '**Default shell**: in the same menu, or in **Settings › General** ({key:settings}). **Automatic** takes PowerShell 7 if installed (otherwise Windows PowerShell) on Windows, and your login shell elsewhere.',
            'The terminal follows the theme (its 16 colours included) and the code font chosen in the [appearance](#appearance).',
          ],
        },
        { type: 'h', text: 'Split and find' },
        {
          type: 'list',
          items: [
            '**Split** ({key:terminalSplit}, or the button next to **+**): a second terminal beside the active one, same shell and folder, in the same sub-tab; a click in a pane makes it active.',
            '**Find** ({key:terminalFind} in a terminal, or the magnifier): searches the active terminal’s output; **Enter** and **Shift+Enter** go to the next and previous match, with case or a regular expression; **Escape** goes back to the terminal.',
            '**Shell of this workspace**: in the menu of the arrow, a default shell for the workspace alone, over the one of the settings.',
          ],
        },
        { type: 'h', text: 'Copy, paste, links' },
        {
          type: 'list',
          items: [
            'Selecting text copies it. {key:terminalCopy} also copies the selection, {key:terminalPaste} pastes; Ctrl and the letter stay with the shell (interrupt, etc.).',
            'Web addresses are clickable and open in the browser. File paths too (`src/app.ts:12:5`, `Program.cs(12,5)`, `in /w/Api/OrdersController.cs:line 42`): a click opens the file at that line, relative to the terminal’s folder.',
            'Right click, or Shift+F10: copy, paste, select all, clear the screen, close.',
          ],
        },
        {
          type: 'tip',
          text: 'Terminals belong to their [workspace tab](#tabs): each keeps its own, and closing the tab stops its shells. The shortcuts of Baku (palette, panels, tabs) stay active in a terminal.',
        },
      ],
    },
    tasks: {
      title: 'Tasks and output',
      summary:
        'The npm, pnpm or yarn scripts and your own commands, run from the Tasks panel, their output in colour in the Output panel.',
      keywords:
        'task tasks script scripts npm pnpm yarn package.json angular ng serve build test run stop restart custom command output colours ansi filter export tasks.json',
      blocks: [
        {
          type: 'p',
          text: 'The **Tasks** panel lists what you often run: the scripts of every `package.json` of the workspace (the root as well as an Angular app in `src/`), and your **custom tasks**. Each run has its channel in the **Output** panel.',
        },
        { type: 'h', text: 'npm, pnpm and yarn scripts' },
        {
          type: 'list',
          items: [
            'Scripts are grouped by `package.json`; folders ignored by Git and `node_modules` are not searched.',
            'The package manager (npm, pnpm or yarn) comes from the `packageManager` field or the lock file (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`).',
            '**Run**, **Stop**, **Restart**: the buttons of the row, a double click, **Enter**, or the right click. Stop also ends the processes started by the task (`ng serve` and its workers).',
            'The list updates itself when a `package.json` changes; the refresh button reads it again.',
          ],
        },
        { type: 'h', text: 'Custom tasks' },
        {
          type: 'steps',
          items: [
            'The **+** button of the panel opens the editor: a name, a command, its arguments, a folder relative to the root and environment variables (`NAME=value`).',
            '**Output reading**: automatic from the command, or npm and Angular CLI, TypeScript compiler, MSBuild, plain text.',
            'Tasks are saved in `.baku/tasks.json`, to share with the team through Git. The right click edits or deletes them.',
          ],
        },
        { type: 'h', text: 'Output panel' },
        {
          type: 'list',
          items: [
            'The list at the top left chooses the channel: a task, or the [build](#build). Its state follows: running, done, failed with the exit code.',
            'The **colours** of the tools are kept, in the palette of the appearance; errors and warnings are tinted. A `file:line:column` location is a link: a click opens the file at that line.',
            '**Filter** by level (all, warnings and errors, errors) or by text; **follow the end** resumes the automatic scrolling, paused as soon as you scroll up.',
            '**Clear**, **copy** or **save** the output to a file; the cross closes the channel (and stops its task). {key:togglePanel} shows or closes the panel.',
            '**Structured view** reads the channel as logs: columns, levels, exceptions, filters by request ([Structured logs](#logs)).',
          ],
        },
        {
          type: 'tip',
          text: 'Tasks belong to their [workspace tab](#tabs): closing the tab stops them, as its [terminals](#terminal). An interactive command (waiting for input) is better run in a terminal.',
        },
      ],
    },
    build: {
      title: 'Build a .NET solution',
      summary:
        'Build, rebuild or clean the solution or a project with the .NET SDK, and find the errors in the Error List.',
      keywords:
        'build building rebuild clean dotnet msbuild configuration debug release error errors warning error list project solution sdk sort group column width unload reload project button title bar',
      blocks: [
        {
          type: 'p',
          text: 'Baku builds with the installed **.NET SDK** (`dotnet build`), without Visual Studio. The output is shown in the **Build** channel of the Output panel; errors and warnings fill the **Error List**.',
        },
        { type: 'h', text: 'Start a build' },
        {
          type: 'list',
          items: [
            '**Build the solution**: {key:build}, or the [command palette](#commands), which also offers **Rebuild**, **Clean** and **Cancel the build**.',
            '**One project**: right click on the project in the [Explorer](#explorer) (or on the solution), then Build, Rebuild or Clean. The **Build** button of the title bar builds the [startup project](#debug), its arrow the solution.',
            '**Unload project** (right click on a project): it is greyed in the Explorer, left out of the solution’s builds and of the C# language server, and is no startup project; **Reload project** brings it back. Kept in `.baku/projects.json`, never in the `.sln`.',
            '**Configuration**: the list of the title bar, next to the build commands (`Debug|Any CPU`, `Release|Any CPU`…), kept for each tab. The build, the explorer’s evaluation of the projects and the program that Run and Debug start (its `bin/<configuration>` output) follow it; each project uses the configuration the solution maps it to (Configuration Manager).',
            'While building, the status bar shows the progress; at the end, the result (errors, warnings, duration). A click opens the Error List.',
          ],
        },
        { type: 'h', text: 'Error List' },
        {
          type: 'list',
          items: [
            'As in Visual Studio: the **errors**, **warnings** and **messages** buttons show or hide each severity, with their count; the field filters by text.',
            'Columns: severity, code (`CS0246`, `CA1848`…), description, project, file, line. Errors come first; each one appears once, even when repeated in the summary of MSBuild.',
            '**Sort**: a click (or **Enter**, **Space**) on a column header sorts the list, a second click reverses the order; an arrow shows the sorted column. Equal values are ordered by severity, then file and line.',
            '**Group**: the **Group by** list of the toolbar arranges the errors by project, file, code or severity. Each group shows its number of items and its severities; a click, **Enter**, or the **→** and **←** arrows expand or collapse it, and two buttons expand or collapse all.',
            '**Column widths**: drag the separator between two headers (or the **←** **→** arrows when it has the focus); a double click fits the column to its content. The description takes the remaining space.',
            'Sorting, grouping and widths are kept from one session to the next.',
            'A **click** (or **Enter**) opens the file at the line and column of the error; the arrows move through the list.',
            'In the Explorer, each project shows the number of its errors and warnings in the last build. The list comes forward by itself when a build fails.',
          ],
        },
        { type: 'h', text: 'Without a .NET SDK' },
        {
          type: 'p',
          text: 'When no SDK is found, the status bar says so and the build explains that the **.NET 8 SDK** or newer must be installed (dot.net). The rest of Baku works without it.',
        },
        {
          type: 'tip',
          text: 'MSBuild messages are read in English, with full paths, so that every location is clickable; npm scripts have their own reading ([tasks](#tasks)).',
        },
      ],
    },
    netfx: {
      title: '.NET Framework: Visual Studio’s MSBuild or the compile check',
      summary:
        'On Windows, .NET Framework solutions (legacy or net4x projects) are built with Visual Studio’s MSBuild; without it, and on macOS and Linux, they are compiled with the .NET SDK alone into real assemblies, with their errors in the Error List.',
      keywords:
        'net framework netfx legacy net48 net472 compile check macos linux reference assemblies packages.config wpf ssdt sqlproj msbuild windows mvc visual studio build tools vswhere msb4019 vstoolspath t4 texttemplating transformonbuild roslyn nunit mstest xunit tests web site wcf svc app_code mscorlib cs0103 using',
      blocks: [
        {
          type: 'p',
          text: 'A solution with **.NET Framework** projects (legacy `TargetFrameworkVersion v4.x` projects, or SDK-style `net48`, `net472`…) often imports targets that only Visual Studio has (T4 templates, web applications): `dotnet build` stops on them with `MSB4019`. On Windows, Baku builds such a solution with the **MSBuild of Visual Studio**; without it, and on macOS and Linux, as a **compile check**: the .NET SDK alone compiles real .NET Framework assemblies. Either way, the errors fill the [Error List](#build) as for any build. The status bar says which one is used (**VS MSBuild** or **Compile check**); a click opens this page.',
        },
        { type: 'h', text: 'Visual Studio’s MSBuild (Windows)' },
        {
          type: 'list',
          items: [
            'Baku finds the `MSBuild.exe` of the latest Visual Studio or **Build Tools for Visual Studio** (2017 or later, previews included, with the MSBuild component) with `vswhere`, installed with them.',
            'The build is the one of Visual Studio: restore (`PackageReference` and `packages.config`), parallel build, the configuration and platform of the status bar, outputs in the `bin/` folders. T4 templates set to transform on build run, web applications get their targets.',
            'Rebuild and Clean go through the same MSBuild; stopping a build stops all its processes.',
          ],
        },
        { type: 'h', text: 'What the compile check does' },
        {
          type: 'list',
          items: [
            'Nothing in the repository is changed: Baku writes MSBuild files in its cache and passes them to `dotnet msbuild`. `obj/` and the outputs go to Baku’s cache, **not to the bin/ folders of the projects**.',
            'The **reference assemblies** of the .NET Framework (`Microsoft.NETFramework.ReferenceAssemblies`, MIT) are downloaded by NuGet on the first build, into Baku’s cache.',
            'NuGet packages: the `PackageReference` items of legacy projects are read from NuGet’s restore output; the packages of a `packages.config` are downloaded, then copied into the `packages` folder of the solution, as Visual Studio restores them.',
            'Resources in several cultures (satellite assemblies), ASP.NET MVC applications, legacy WPF projects (XAML compiler of the official .NET SDK). The targets of Visual Studio (T4, web applications, publishing, TypeScript, MSTest, VSIX) are replaced by **empty stand-ins** in Baku’s cache, so an import without a condition no longer fails; they add nothing to compilation.',
            'On Linux only: a file whose name differs from the project only by case (`HomeFilter.cs` for `HomeFIlter.cs`) is compiled anyway, with a warning.',
            'The `Directory.Build.props` of the solution is kept, as are the `CustomBeforeMicrosoftCommonTargets` and `CustomAfterMicrosoftCommonTargets` it sets.',
          ],
        },
        { type: 'h', text: 'What it does not do' },
        {
          type: 'list',
          items: [
            '**Running and tests** of .NET Framework programs still need Windows, as do IIS Express and publishing. **Debugging** them is not possible in Baku: netcoredbg only debugs .NET (CoreCLR).',
            'Razor views are not compiled (as in a default Visual Studio build); T4 templates and EDMX code are not regenerated (the files checked in are compiled). A project that transforms its templates on build (`TransformOnBuild`) gets a note in the Error List (`BAKU006`).',
            'Skipped, with a note in the Error List: SQL Server database projects (SSDT, `.sqlproj`) and C++ projects, which need Visual Studio.',
            'WPF and Windows Forms need Microsoft’s .NET SDK: the SDK of some Linux distributions (built from source) has no Windows desktop support, and those projects are skipped with a warning that says so. On macOS, it is always Microsoft’s SDK (installer, `dotnet-install`, Homebrew).',
            'Windows Workflow Foundation 3 projects compile, but not their XOML workflows (note `BAKU007`): see [Windows Workflow Foundation 3](#wf3).',
          ],
        },
        { type: 'h', text: 'Checks as you type, tests and web sites' },
        {
          type: 'list',
          items: [
            'The **C# server** (Roslyn) gets the same reference assemblies as the compile check (and, without Visual Studio, its empty targets): errors (`CS0103` of an unknown name…) and unnecessary `using`s are right as you type, even for a .NET Framework 4.6 that Visual Studio 2022 no longer installs. The downloads happen when the server starts, once.',
            'A project the server loads badly (a reference not found, an import that fails) shows in the status bar (**C# · 1 project not fully loaded**); a click gives the details.',
            'The **test projects** of the old formats (`packages.config`, `<Reference Include="nunit.framework">`, Visual Studio’s MSTest, the test project type) appear in the Tests panel. On Windows, `dotnet test` runs their built assembly, with the adapter of the `packages` folder; without debugger or coverage.',
            'Visual Studio’s **web sites** (Web Site, WCF `.svc` services without a project file) show as their folder in the solution: `Web.config`, `.svc`, `App_Code`. Chosen as the startup project, they are served by **IIS Express** (Windows) on the `VWDPort` the solution gives them, without a build (ASP.NET compiles them on the first request).',
            '**Settings › Prerequisites › .NET Framework of this workspace** sums it up: projects and versions, Visual Studio’s MSBuild, reference assemblies (Developer Pack installed or downloaded by Baku), `packages.config` packages present in `packages/`, T4 transformation. **Restore** (or the **Restore the .NET Framework packages** command) downloads what is missing in the Output panel, then the C# server loads the projects again.',
            'When the C# server starts, what is missing is downloaded once; the status bar says so (**C# · Restoring the .NET Framework packages**).',
            'An SDK-style project (`Sdk="Microsoft.NET.Sdk"`, net48 included) built by Visual Studio’s MSBuild gets the .NET SDK Baku uses, not the first `dotnet` of the PATH (often the x86 one without SDK); Baku picks a Visual Studio installation that has the .NET SDK resolver. Error `MSB4236` (“The SDK ’Microsoft.NET.Sdk’ specified could not be found”) is explained in the Error List.',
          ],
        },
        { type: 'h', text: 'Choose' },
        {
          type: 'list',
          items: [
            '**Settings › General › MSBuild for .NET Framework** ({key:settings}). **Automatic** (default): Visual Studio’s MSBuild when it is found, the compile check otherwise.',
            '**Visual Studio’s MSBuild**: always; when it is not found, the build says so instead of compiling another way.',
            '**Compile check**: always, even on Windows with Visual Studio (outputs in Baku’s cache).',
            '**dotnet build**: the usual build, which fails on the targets of Visual Studio.',
          ],
        },
        {
          type: 'tip',
          text: 'The first build downloads about 140 MB of reference assemblies per .NET Framework version (once for all solutions); the next ones take a few seconds.',
        },
      ],
    },
    debug: {
      title: 'Debug .NET, Node.js and the browser',
      summary:
        'Breakpoints, stepping, call stack, variables, watches and debug console, with netcoredbg (.NET), vscode-js-debug (Node.js, Chrome, Edge) and probe-rs (Arduino boards); compound sessions.',
      keywords:
        'debug debugging debugger netcoredbg breakpoint condition hit count logpoint step over into out call stack thread variables watch console evaluate exception attach process profile launchsettings iis express web asp.net blazor worker user session startup f5 f9 f10 f11 node nodejs npm javascript typescript chrome edge browser angular react vite source map js-debug compound launch.json configuration attach inspect run without debugging ctrl+f5 framework multi-targeting exception settings just my code run to cursor set next statement net framework arguments command line argument sets commandlineargs',
      blocks: [
        {
          type: 'p',
          text: 'Baku debugs .NET applications (console, ASP.NET Core) with **netcoredbg**, a free debugger (MIT) downloaded on first use (3.5 MB, digest checked). Visual Studio’s debugger (vsdbg) may not be used outside Microsoft’s products.',
        },
        { type: 'h', text: 'Start' },
        {
          type: 'steps',
          items: [
            'Choose the **startup project** in the title bar (the first application by default, remembered per workspace): console and desktop executables, **web** projects (ASP.NET Core MVC, Razor Pages, Blazor Server, Web API), **worker** services, test projects. When it has several, choose its **launch profile** (`Properties/launchSettings.json`: URLs, environment variables, arguments). **IIS Express** profiles are listed but not launched: Baku runs the project itself (`Project` profiles); a profile with `launchBrowser` opens its `launchUrl` in your browser once the server answers.',
            'A legacy **ASP.NET** application (.NET Framework, web application project type) is listed too, marked: it runs in IIS Express, which needs Windows and which Baku does not launch yet. It cannot be debugged by attaching either: **netcoredbg only debugs .NET (CoreCLR)**, not the .NET Framework; debug it with Visual Studio, or move it to .NET 8 or newer.',
            '**Start debugging**: {key:debugStart} or the ▶ button. Baku builds the project first ([build](#build)); when the build fails, it offers to launch the last build.',
            'The program starts as with `dotnet run`: `applicationUrl` becomes `ASPNETCORE_URLS`, the project’s folder is the working directory. Its output shows in the **Debug** channel of the Output panel.',
            '**HTTPS**: an application on an `https://` address needs the .NET development certificate. When it is missing or not trusted, Baku proposes to create and trust it (`dotnet dev-certs https --trust`) before the start; macOS then asks for your password, Windows for a confirmation. **Start without it** starts the program as it is; Baku asks again after its next restart.',
            '**Attach to a process** (button of the title bar, or the palette): a table of the running processes (name, PID, window title or command line, user, kind, session) that grows with the window. **My processes** by default, or **All processes**; the .NET and Node.js ones only, or every one; type to filter, click a header to sort, drag a separator to resize. **Enter** or a double click attaches netcoredbg (.NET) or js-debug (Node.js); stopping the debugger detaches it without ending the process. A **.NET Framework** process (Windows) is listed as such but cannot be attached: netcoredbg only debugs the CoreCLR.',
          ],
        },
        { type: 'h', text: 'Build and run' },
        {
          type: 'list',
          items: [
            '**Build** (hammer next to the startup project): builds the startup project; its arrow builds, rebuilds or cleans the project or the whole solution ({key:build}).',
            '**Run without debugging** ({key:runWithoutDebugging}, or ▷): builds, then starts what {key:debugStart} would debug, without the debugger: the startup project with its launch profile (URLs, variables, `launchBrowser`), or every member of a compound configuration (a browser configuration opens its page in your browser). Each program has its channel in the Output panel; the ■ button next to it stops them all, with every process they started.',
            '**Program arguments** (list next to the profile, as Visual Studio\'s command line arguments): the launch profile\'s (`commandLineArgs`), **No arguments**, or an **argument set**; F5 and {key:runWithoutDebugging} pass the one chosen. **Edit argument sets…** names them, orders them and shows the arguments as the program receives them (quotes keep `"two words"` whole). **Run every argument set** (arrow next to ▶, or the palette) builds once, then starts the project with each set, one after the other, each in its Output channel; a summary gives their exit codes, ■ stops the series. Sets are saved for you in Baku, per project, never in the project.',
            '**Remembered**: the startup project, its profile, its arguments, its framework and the solution configuration (`Release|x64`) come back when you open the solution again or restart Baku.',
            '**Target framework**: when the startup project targets several (`<TargetFrameworks>net9.0;net8.0</TargetFrameworks>`), a list next to the profile chooses the one built (`dotnet build -f`), run and debugged.',
            '**Ways to start** (arrow next to ▶): start debugging, start debugging with the profiler (the Profiler panel follows the program as soon as the debugger knows its process), run without debugging, or run without debugging with the profiler. While debugging, the toolbar’s profiler button follows the current session.',
            '**Up-to-date project**: as Visual Studio’s fast up-to-date check, a start does not run dotnet build when no file of the project, of the projects it references or of their imports (Directory.Build.props, global.json, NuGet.config…) changed since its last successful build; the build channel says so. The Build buttons always build. Setting: Settings › Build.',
            '**Program already running**: a build while a program of the tab runs would fail on its locked files; Baku offers to stop it first. Profiling a program already running (debugged or not) follows its process without starting it again.',
          ],
        },
        { type: 'h', text: 'Node.js, the browser and compound sessions' },
        {
          type: 'p',
          text: 'Node.js programs and web front-ends (Angular, React, Vite) are debugged with **vscode-js-debug** (MIT), downloaded on first use (1.2 MB, digest checked) and run on the Node.js of your machine (version 20 or newer). The browser is your **Chrome** or **Edge**, opened with a profile of its own; Baku says so when it does not find one.',
        },
        {
          type: 'list',
          items: [
            '**Launch configurations** (⚙ button of the title bar, or the palette: *Launch configurations…*): a .NET project and its profile, a Node.js **script** or **npm script** (`npm start` runs `ng serve` or `vite`), an **attach** to `node --inspect`, a **browser** opened on the dev server’s address (`http://localhost:4200`) with the served folder for the source maps.',
            'A **compound configuration** starts several together, for instance the ASP.NET Core API, `ng serve` and Chrome: one {key:debugStart}, one {key:debugStop} stops them all. The .NET projects are built first; the browser waits for its dev server to answer.',
            'Choose what {key:debugStart} starts in the list of the title bar: a startup project, a configuration or a compound one. Breakpoints set in `.ts` files bind through the source maps.',
            'The **Call Stack** shows every session: the processes and pages js-debug debugs under the session that started them, each with its own stack. A click on a session or a frame gives it the focus: the steps, the variables and the debug console follow it.',
          ],
        },
        { type: 'code', title: '.baku/launch.json', code: LAUNCH_EXAMPLE },
        {
          type: 'p',
          text: 'Sketches of Arduino boards (UNO R4, Pico, ESP32-C3…) are debugged on the board through a probe with **probe-rs**: see the **Arduino boards** topic.',
        },
        {
          type: 'tip',
          text: 'The file `.baku/launch.json` is meant to be committed: everyone on the team gets the same configurations. Exceptions: see **Exception settings** below.',
        },
        { type: 'h', text: 'Breakpoints' },
        {
          type: 'list',
          items: [
            '**Click** in the margin left of the line numbers, or {key:toggleBreakpoint} in the editor: adds or removes a breakpoint. A right click in the margin opens its menu; **Shift + click** opens its settings.',
            '**Conditional**: a C# expression (`order.Total > 100`); **hit count**: equal to, at least, multiple of; **logpoint**: a message written to the debug console without stopping, `{expression}` replaced by its value.',
            'The **Breakpoints** panel lists them, with the **function breakpoints** (`Namespace.Class.Method`) and the button **Exception settings…**. **Space** enables or disables, **Enter** edits, **Delete** removes.',
            'A hollow breakpoint is not bound yet (no code on that line, or its module is not loaded). Breakpoints follow the edits of their file and are kept by Baku for each workspace.',
          ],
        },
        { type: 'h', text: 'When the program stops' },
        {
          type: 'table',
          head: ['Action', 'Shortcut'],
          rows: [
            ['Continue', '{key:debugStart}'],
            ['Step over', '{key:stepOver}'],
            ['Step into', '{key:stepInto}'],
            ['Step out', '{key:stepOut}'],
            ['Run to cursor', '{key:runToCursor}'],
            ['Set next statement', '{key:setNextStatement}'],
            ['Break a running program', '{key:debugPause}'],
            ['Restart', '{key:debugRestart}'],
            ['Stop debugging', '{key:debugStop}'],
          ],
        },
        {
          type: 'list',
          items: [
            'The current statement is highlighted in the editor. Hover a variable or an expression (`order.Total`) to see its value.',
            '**Call Stack**: the stopped thread (the list changes it), its frames; the framework’s code is grouped as **[External code]**. A click on a frame opens its line; the variables follow.',
            '**Variables**: the locals of the frame, expanded on demand; a value changed since the previous stop is in red. Right click: copy, or add to the watch.',
            '**Watch**: expressions evaluated again at each stop. **Debug Console**: evaluate an expression in the selected frame (**↑** / **↓** recall the previous ones).',
          ],
        },
        { type: 'h', text: 'Exceptions, Just My Code, run to cursor' },
        {
          type: 'list',
          items: [
            '**Exception settings** (Breakpoints panel, or the palette): the common .NET exception types by namespace, checked to **break when thrown** (a namespace or the whole list at once), a search, and your own types (`Contoso.Shop.OrderRejectedException`). **Unhandled by my code** breaks where your code does not catch an exception. For JavaScript: **caught** and **uncaught** exceptions, with an optional condition (`error.name == "HttpError"`). Saved per workspace, applied at once to running sessions.',
            'A type is matched by its exact name: checking `System.Exception` does not break on the exceptions derived from it.',
            '**Just My Code** (the person button of the title bar, or Settings › General): stepping skips the code of the framework and of `node_modules`. Neither debugger can change it while running: a launched session restarts.',
            '**Run to cursor** ({key:runToCursor}, or the editor’s right click): continues to the cursor’s line (debugging starts first when nothing runs), through a temporary breakpoint; another breakpoint met before stops there.',
            '**Set next statement** ({key:setNextStatement}) needs a debugger that supports it: neither netcoredbg nor js-debug does today, so Baku says why instead of moving it.',
          ],
        },
        {
          type: 'tip',
          text: 'The shortcuts follow the keymap preset ([shortcuts](#shortcuts)): with Rider, {key:debugStart} continues, {key:stepOver} and {key:stepInto} step, {key:toggleBreakpoint} sets a breakpoint.',
        },
      ],
    },
    tests: {
      title: 'Unit tests',
      summary:
        'The Tests panel finds, runs and debugs the xUnit, NUnit and MSTest tests, and the Vitest, Jest, Karma and Playwright ones.',
      keywords:
        'test tests unit explorer xunit nunit mstest vstest testing platform mtp trx vitest jest karma jasmine angular ng test builder unit-test angular.json nx playwright run debug failed stack codelens js-debug breakpoint spec chrome',
      blocks: [
        {
          type: 'p',
          text: 'The **Tests** panel shows the tests of the workspace as a tree: project, then namespace or file, then class or `describe` suite, then test, and the cases of a parameterised test (a theory, a `TestCase`, a `DataRow`). Each one has its status and its duration.',
        },
        { type: 'h', text: 'Frameworks' },
        {
          type: 'table',
          head: ['Kind', 'Found from', 'Run with'],
          rows: [
            [
              '.NET: xUnit (v2, v3), NUnit, MSTest',
              '`IsTestProject`, `Microsoft.NET.Test.Sdk`, `xunit*`, `NUnit*`, `MSTest*` packages',
              '`dotnet test` and a TRX report (VSTest), or the test application and its TRX report (Microsoft.Testing.Platform)',
            ],
            [
              'Vitest, Jest',
              'the `package.json` dependencies and the config files',
              'the package’s own runner, JSON reporter',
            ],
            [
              'Angular: Vitest under the builder',
              'the `@angular/build:unit-test` builder of the `test` target in `angular.json` (or an Nx `project.json`), Angular 21 and later',
              '`ng test <project>`, single run, the builder’s JSON report',
            ],
            [
              'Angular: Karma',
              'the `:karma` builders (or `unit-test` with `runner: "karma"`)',
              '`ng test <project> --watch=false`, Karma’s output',
            ],
            ['Karma alone', '`karma`, `karma.conf.*`', '`ng test --watch=false`; not debugged'],
            [
              'Playwright Test',
              '`@playwright/test`, `playwright.config.*`',
              'JSON reporter; listed, not debugged',
            ],
          ],
        },
        {
          type: 'list',
          items: [
            'The tests come from the sources at once (test attributes in C# and F#, `describe` / `it` / `test` in JavaScript and TypeScript), in the workspace and its attached folders. After a build, `--list-tests` adds the .NET tests the sources do not show (inherited, generated).',
            'The list updates itself when a test file changes and after each build; the refresh button reads it again.',
            'An Angular workspace gives one project per Angular project whose `test` target uses Angular’s builders (marked **ng test** in the tree): its tests are those of its source root. A plain `vitest run` would miss the builder’s compilation and globals, so Baku always goes through `ng test` (or `nx test`).',
          ],
        },
        { type: 'h', text: 'Run and debug' },
        {
          type: 'list',
          items: [
            '**Run all**, **Run the failed tests again**, **Run** the selected project, group or test, from the toolbar, the row’s button or the right click (**Shift+F10**). The palette ({key:commandPalette}) also runs the tests of the current file.',
            '.NET projects are built first ([build](#build)); a build that fails stops the run, its errors in the Error List.',
            'Each project writes its output to its own channel of the [Output panel](#tasks). **Cancel** stops the run and every process it started.',
            '**Debug** a .NET test: Baku builds the project, starts the test host waiting for a debugger and attaches netcoredbg to it, so your [breakpoints](#debug) stop in the test.',
            '**Debug** a Vitest or Jest test: the JavaScript debugger ([js-debug](#debug)) launches the runner itself, in a single worker and without test timeouts, so a breakpoint in a `.test.ts` or `.spec.ts` file stops in the TypeScript source and the test does not fail while it waits. The runner’s output still goes to the project’s channel and the results to the panel; **Cancel** or stopping the debug session ends the run and its processes.',
            '**Debug** a test of Angular’s unit-test builder: `ng test` runs under js-debug in the same way, the builder getting a Vitest configuration of Baku’s (one worker, no timeouts) on top of the project’s own.',
            '**Debug** a Karma test of Angular’s builders: Karma starts without a browser of its own, then the JavaScript debugger opens Karma’s page in Chrome, so the specs run in a browser it debugs from the start and a breakpoint in a `.spec.ts` file stops before the spec runs. Karma does not drop the page while it is paused. When Karma ends, its page closes; stopping the debug session also ends Karma.',
            'Karma without Angular’s builders (a `karma.conf.js` run another way) is run but not debugged: Karma opens its own browser and runs every spec as soon as it connects.',
          ],
        },
        { type: 'h', text: 'Results' },
        {
          type: 'list',
          items: [
            'The **filter** keeps the tests whose name, class or file contains the text; **Failures only** keeps the failed ones.',
            'The selected test shows its message, its stack trace and what it wrote; a location of the stack (`OrderTests.cs:line 15`) opens the file at that line. **Enter** or a double click opens the test itself.',
            'In the editor, **Run** and **Debug** appear above each test method and each `it` / `test`, with the last result next to them.',
          ],
        },
        {
          type: 'tip',
          text: 'A test that waits for a debugger shows **Waiting for debugger attach** in its output: stopping the debug session, or cancelling the run, ends it.',
        },
        {
          type: 'tip',
          text: 'Angular 20’s experimental unit-test builder has neither a report file nor a filter: its whole project runs, and its results are only in the output.',
        },
      ],
    },
    coverage,
    ef,
    wf3,
    boards,
    serial,
    native,
    t4,
    profiler,
    aspire,
    scratch,
    notes,
    stack,
    devtools,
    npm,
    trust,
    styles,
    legacy,
    preview,
    prerequisites,
    integrations,
    git,
    groups,
    patterns,
    whitespace,
    migrate,
    notifications,
    outline,
    decompiled,
    languages,
    logs,
    logSources,
    resources,
    plugins: {
      title: 'Plugins',
      summary:
        'Plugins add commands, panels, analyses and editor help to Baku; each runs on its own and only does what you approved.',
      keywords:
        'plugin plugins extension extensions bakuplugin permissions findings analysis sarif codeql sonarqube security worker install',
      blocks: [
        {
          type: 'p',
          text: 'Plugins are installed in **Settings › Plugins**. Built-in plugins come with Baku; others are installed from a folder or a `.bakuplugin` file. Every plugin is **disabled** until you enable it, for you or only for the workspace of the active tab, and it starts only when needed (a command of the palette, a language, a file of the workspace, a panel shown).',
        },
        { type: 'h', text: 'Permissions' },
        {
          type: 'p',
          text: 'Enabling a plugin shows what it asks for: programs it may run, hosts it may reach, reading or writing the workspace, secrets kept in the system keychain under its own name, findings and editor decorations. Baku refuses anything else. An update that asks for more is approved again.',
        },
        {
          type: 'list',
          items: [
            'A secret setting (a token) goes straight to the keychain: the plugin can use it in its requests, never read it.',
            'A server typed in a plugin setting (SonarQube, Jira Data Center) may be on the local network; other hosts only on the internet.',
            'A plugin that crashes or stops answering is stopped without affecting Baku; **Restart** starts it again.',
          ],
        },
        { type: 'h', text: 'Plugin views' },
        {
          type: 'list',
          items: [
            'A plugin’s views (Jira’s Issues, Confluence’s Pages, GitHub, SonarQube’s quality gate) show in the **Plugin views** panel, on the right. When a plugin is enabled, its first view opens once, with a notification to come back to it.',
            'To open them again: the **Plugin views** button (a puzzle piece) of the title bar, which lists them all; the palette ({key:commandPalette}, **View: Jira · Issues**…); or the plugin’s **Open …** buttons in **Settings › Plugins**.',
            'A bar splits the list and the detail of an item: drag it, or focus it and use the arrow keys (Shift: faster; Enter: default size). **Hide the list** (bar of the view) gives the whole panel to the detail; its ↑ ↓ buttons (or **Alt+↑** / **Alt+↓**) move to the previous or next item. The size and this choice are kept for each view.',
          ],
        },
        { type: 'h', text: 'Findings' },
        {
          type: 'p',
          text: 'Analysis plugins (CodeQL, SonarQube) publish their results in the **Findings** panel: by severity, rule or file, with filters, the rule’s help and the source-to-sink steps of each finding. The editor underlines them. **Dismiss** a finding with a reason: it is written to `.baku/analysis.json` in the workspace, so the team can share it.',
        },
        {
          type: 'tip',
          text: 'Writing a plugin: see `docs/plugins.md` and the sample in `examples/plugins/hello`.',
        },
      ],
    },
    ai,
    analysis: {
      title: 'Code analysis: CodeQL and SonarQube',
      summary:
        'Security and quality findings of CodeQL and SonarQube in the Findings panel, with the tools you installed.',
      keywords:
        'codeql sonarqube sonarcloud sonar scanner security analysis sarif code scanning github alerts quality gate hotspot vulnerability findings',
      blocks: [
        {
          type: 'p',
          text: 'Two **built-in plugins**, disabled until you enable them in **Settings › Plugins**: **CodeQL** and **SonarQube**. Baku drives the tools installed and licensed on your machine (the CodeQL CLI or `gh codeql`, `dotnet-sonarscanner`, `sonar-scanner`) and your SonarQube server through its Web API; it never bundles nor downloads them.',
        },
        { type: 'h', text: 'CodeQL' },
        {
          type: 'list',
          items: [
            'The CLI is the one of the **CodeQL CLI** setting, else `codeql` of the `PATH`, else the GitHub CLI extension `gh codeql`. **Show the CLI in use** gives its version.',
            'Languages: C# (without a build, `build-mode none`, or a **traced build** of the solution) and JavaScript / TypeScript, those of the workspace by default. Query suite: default, security extended, or security and quality, plus your own packs or `.ql` files.',
            'Run **CodeQL: Create or refresh the database**, then **CodeQL: Analyze the workspace** from the palette. The database stays in the plugin’s cache, per workspace and language; a missing one is created first. **Analyze the changed files** shows only the findings of the files changed since the last commit (and since the branch of its setting).',
            'The run is in the **Output** panel (CodeQL channel); **Stop**, the status item or **Cancel the analysis** stops it with its processes.',
            'Each finding shows the rule’s help and its **code flows**: the steps from the source to the sink, each one opens its place.',
          ],
        },
        { type: 'h', text: 'GitHub code scanning' },
        {
          type: 'p',
          text: '**CodeQL: Show the GitHub code scanning alerts** lists the open alerts of the repository (the checked-out branch, else the default branch) next to the local findings, with the account of the **GitHub** plugin (**Settings › Plugins**) or the token of the plugin’s settings. An alert can be dismissed (false positive, won’t fix, used in tests) or reopened on GitHub.',
        },
        { type: 'h', text: 'SonarQube and SonarCloud' },
        {
          type: 'list',
          items: [
            'Settings: the server (SonarCloud by default) and its organization, a user token (kept in the system keychain), the project key (read from `sonar-project.properties` or `SonarQube.Analysis.xml` when empty), the branch or pull request (the checked-out branch by default).',
            '**SonarQube: Refresh the issues and the quality gate** shows the open issues and the security hotspots to review in the Findings panel, the quality gate in the status bar and in the **Plugin views** panel.',
            'On an issue: **Accept**, **Mark as false positive**, **Assign**; on a hotspot: **Review** (safe, fixed, acknowledged). The change is made on the server, after a confirmation.',
            '**SonarQube: Run an analysis** runs `dotnet sonarscanner begin`, `dotnet build`, `dotnet sonarscanner end` for a solution (or `sonar-scanner` otherwise), waits for the server to process it, then refreshes.',
          ],
        },
        {
          type: 'tip',
          text: 'The token never reaches the plugin: Baku puts it into the requests and into `SONAR_TOKEN` for the scanners. See [Plugins](#plugins) for the permissions.',
        },
      ],
    },
    commands: {
      title: 'Command palette',
      summary: 'Every action of Baku, at your fingertips: {key:commandPalette}.',
      keywords: 'palette command commands search action shortcut keyboard',
      blocks: [
        {
          type: 'p',
          text: 'The **command palette** gathers the actions of Baku: open a workspace, manage the tabs, show a panel, open the help… Each command shows its shortcut when it has one.',
        },
        {
          type: 'steps',
          items: [
            'Open it with {key:commandPalette} (the same shortcut closes it).',
            'Type a few letters: they need not follow each other, accents and case are ignored, and word starts count more ("sp" finds **Show panel**).',
            'Pick with the arrows, then **Enter**; **Esc** closes the palette.',
          ],
        },
        {
          type: 'list',
          items: [
            'Without a query, the commands are sorted by group: Workspace, View, Help.',
            'The palette also finds files: {key:quickOpen} opens it on the files of the workspace, and `>` typed first in it comes back to the commands ([Go to file](#editor)).',
            'A command that is not available (for example **Next tab** with a single tab) is not offered.',
          ],
        },
        {
          type: 'tip',
          text: 'Every shortcut is listed in [Keyboard shortcuts](#shortcuts).',
        },
      ],
    },
    appearance: {
      title: 'Appearance and language',
      summary:
        'Light and dark themes, accent colour, density, text size, animations, seasons and holidays, and interface language.',
      keywords:
        'theme themes dark light system darcula one dark nord solarized github visual studio intellij high contrast accent colour color density font size text zoom focus animations motion seasons season holidays christmas new year easter winter spring summer autumn snow petals fireflies leaves fireworks logo hat orthodox hemisphere language french english serbian settings',
      blocks: [
        {
          type: 'p',
          text: 'The appearance is set in the **Settings** ({key:settings}), **Appearance** and **Accessibility** sections. Every change applies at once.',
        },
        { type: 'h', text: 'Themes' },
        {
          type: 'list',
          items: [
            '**Mode**: System (follows the light or dark setting of your system), Dark or Light. A theme is chosen for each mode.',
            '**Dark themes**: Baku dark, Darcula, One Dark, Nord, Solarized dark, GitHub dark, Visual Studio dark, Seasons dark, High contrast dark.',
            '**Light themes**: Baku light, IntelliJ light, GitHub light, Solarized light, Visual Studio light, Seasons light, High contrast light.',
            '**System high contrast**: when macOS or Windows asks for more contrast, the high contrast theme replaces the chosen one.',
          ],
        },
        { type: 'h', text: 'Seasons and holidays' },
        {
          type: 'p',
          text: 'Like a "doodle", Baku follows the calendar: **Christmas** (1 to 29 December), **New Year** (30 December to 2 January), **Easter** (Palm Sunday to Easter Monday), and between the holidays the season: **winter**, **spring**, **summer**, **autumn** (from the day of the equinox or solstice).',
        },
        {
          type: 'list',
          items: [
            '**Seasons dark** and **Seasons light**: themes whose colours change with the occasion (fir and holly at Christmas, midnight blue and gold at New Year, cherry blossom in spring…). A discreet **animated sky** comes with them: snow settling at the bottom of the window, confetti and fireworks, petals, fireflies or falling leaves, pushed aside by the mouse; now and then, someone passes by.',
            '**Seasonal logo**: whatever the theme, the logo of the title bar and of the start page wears the accessory of the occasion (Santa hat, party hat, bunny ears, woolly hat, flower crown, straw hat, beret).',
            '**Occasion**: from the date, or the one you choose all year long. **Hemisphere** South: inverted seasons. Orthodox **holiday calendar**: Easter of the Julian calendar, Christmas on 7 January.',
            'On Christmas, New Year and Easter days and on the first day of each season, the "Seasons" themes send you their wishes, once. The sky never moves without animations; the **Animated sky** setting stops it and keeps the colours. A few surprises are hidden there: up to you to find them.',
          ],
        },
        { type: 'h', text: 'Colours and comfort' },
        {
          type: 'list',
          items: [
            '**Accent colour**: the theme’s own or a custom colour, for buttons, selection and focus. High contrast themes keep theirs.',
            '**Density**: row height in trees and lists (compact, normal or comfortable).',
            '**Code font and size**: for the editor, the terminal and the diffs.',
            '**Text size**: enlarges the whole interface, text, icons and spacing.',
          ],
        },
        { type: 'h', text: 'Accessibility' },
        {
          type: 'list',
          items: [
            'Everything works with the keyboard; **Stronger focus** draws a thick outline around the active element.',
            '**Animations**: turn them off here; they are also off when the system asks to reduce motion.',
          ],
        },
        { type: 'h', text: 'Language' },
        {
          type: 'p',
          text: 'Baku speaks **French**, **English** and **Serbian** (Latin). At the first start, it takes the system language when available, otherwise English; changing it in the Settings is immediate, help included. The code editor’s own menus and widgets (context menu, find, peek, hovers) switch at the next start of Baku; in Serbian, the rarest ones stay in English.',
        },
      ],
    },
    shortcuts: {
      title: 'Keyboard shortcuts',
      summary:
        'The shortcuts of Baku, Rider or Visual Studio, with the keys of your system, and your own.',
      keywords:
        'shortcut shortcuts keyboard keys combination chord gesture keybinding keymap rider visual studio vs code intellij resharper customise',
      blocks: [
        {
          type: 'p',
          text: 'Shortcuts are shown with the keys of your system: Ctrl on Windows and Linux, ⌘ on macOS. This table follows the chosen keymap and your own keys.',
        },
        { type: 'h', text: 'Keymaps' },
        {
          type: 'list',
          items: [
            '**Baku**: the keys of VS Code, which the editor uses.',
            '**Rider**: the default keymap of JetBrains Rider (Windows and Linux, and its macOS variant): go to declaration, find usages, rename, duplicate line, build the solution…',
            '**Visual Studio**: the one of Visual Studio 2022, chords included (two combinations in a row, to comment or rename).',
          ],
        },
        {
          type: 'p',
          text: 'The keymap is chosen at the first start, on the start page, then at any time in **Settings** ({key:settings}), section **Keymap**. The editor, the menus, the palette ({key:commandPalette}) and this help follow at once.',
        },
        { type: 'shortcuts' },
        { type: 'h', text: 'Your own shortcuts' },
        {
          type: 'steps',
          items: [
            'In **Settings**, section **Keymap**, look for a command by its name or by its keys.',
            'Click the pencil, then press the new combination; a second combination right after makes it a chord. **Enter** confirms, **Escape** cancels.',
            'A warning shows keys already taken in the same place (editor, explorer, terminal, or everywhere). The cross removes a shortcut; the arrow restores the keymap’s one.',
          ],
        },
        {
          type: 'tip',
          text: 'Your shortcuts stay when you change keymaps. Previous and next position work anywhere in the window, not only in the editor.',
        },
      ],
    },
    releases: {
      title: 'Release notes',
      summary: 'The new features and fixes of each version of Baku.',
      keywords: 'version versions new features fixes changes update changelog what’s new',
      blocks: [
        {
          type: 'p',
          text: 'After an update, Baku shows these notes once at start-up; **Close and don’t show again** skips them for the next versions. They remain available here.',
        },
        {
          type: 'p',
          text: '**Licences and components** (Settings › About): the components Baku bundles, downloads or uses on the machine, and the npm libraries and Rust crates it is built from, each with its licence, filtered by licence.',
        },
        {
          type: 'p',
          text: '**Updates**: Baku checks at start-up, then regularly, whether a new version is published on GitHub (no account needed). A badge then appears in the title bar: a click shows the version and its notes, and offers to download and install it. The installer is checked (SHA-256 fingerprint and signature) before it runs; without a valid signature, it is refused.',
        },
        { type: 'releases' },
      ],
    },
  },
};
