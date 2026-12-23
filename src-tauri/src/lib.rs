//! Tauri layer of Baku: commands exposing `baku-core` to the UI. The contract with the UI is
//! `src/lib/backend/index.ts`; keep `tauri.ts`, `demo.ts` and these commands aligned.

// AI chat panel (issue #58), on the kit's bestiaire-ai.
mod ai;
// Boards of the Arduino ecosystem (ADR 0019): arduino-cli, sketches, ports, Verify / Upload.
mod arduino;
// GitHub code scanning alerts for the built-in CodeQL plugin (issue #52).
mod code_scanning;
mod commands;
mod connectors;
mod debug;
// Decompiled documents and their SourceLink sources (issue #78).
mod decompiled;
mod decompiler;
mod devtools;
mod diagrams;
mod dotnet_host;
mod git;
// Windows Jump List: the recent workspaces on the taskbar button.
mod jump_list;
// Local history of the files (versions kept at each save).
mod diagnostics;
mod history;
// Notes and "Open in Baku" (shell integration).
mod notes;
mod scratch;
// Project formatters and exclusions (issue #72).
mod languages;
// Structured logs and log files (issue #57).
mod logs;
mod lsp;
mod nuget;
// Plugin host (ADR 0010, issue #53).
mod plugins;
mod process;
// File nesting and the .resx / .settings editors (issues #61, #62).
mod resources;
mod retarget;
mod search;
mod serial;
mod terminal;
mod testing;
mod traced;
mod usb;
// Entity Framework manager (ADR 0018).
mod ef;
mod updater;
mod watch;
mod wf3;

use tauri::{Emitter, Manager};
use tauri_plugin_window_state::StateFlags;

/// Shows the main window, created hidden (tauri.conf.json) so that it appears directly at the
/// size and position restored by window-state.
fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Allows Baku's own origin and local servers (Vite, the preview), sends other `http(s)` pages to
/// the browser.
fn navigation_guard<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            let own = url.scheme() == "tauri"
                || url.host_str() == Some("tauri.localhost")
                || url.scheme() == "about"
                || url.scheme() == "data"
                // Vite in development, and the local servers shown in frames (component
                // preview): some platforms report the navigation of frames too.
                || matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
            if !own && matches!(url.scheme(), "http" | "https") {
                use tauri_plugin_opener::OpenerExt;
                let _ = webview
                    .app_handle()
                    .opener()
                    .open_url(url.as_str(), None::<&str>);
            }
            own
        })
        .build()
}

pub fn run() {
    // First, while this is the only thread: started from the Finder or the Dock, Baku has the
    // minimal launchd PATH; builds and tasks need the user's (npm, sass, dotnet tools…).
    let shell_env = baku_core::shell_env::load_into_process();
    // Windows: same AppUserModelID as the shortcuts, before any window (taskbar button, Jump
    // List).
    jump_list::set_app_user_model_id();
    tauri::Builder::default()
        // First: a second launch is sent to this instance.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            // `baku Other.sln` while Baku runs: opened by this window.
            let paths = baku_core::launch_args::paths_to_open(&argv, std::path::Path::new(&cwd));
            if !paths.is_empty() {
                app.state::<commands::LaunchPaths>().push(paths);
                let _ = app.emit("baku://open", ());
            }
            show_main(app);
        }))
        // Visibility is not restored: a saved "hidden" state must never keep the window invisible.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // The main window only shows Baku's own pages: a link that escaped the click handlers
        // opens in the browser instead of replacing the UI (security audit 2026-11-07).
        .plugin(navigation_guard())
        // Paths of the command line, of a second launch or of the system, for the UI.
        .manage(commands::LaunchPaths::default())
        // Integrated terminal: running shells, by id (terminal.rs).
        .manage(terminal::Terminals::default())
        // Serial Monitor (ADR 0019, E-M2): open serial sessions, by id (serial.rs).
        .manage(baku_core::serial::Serial::default())
        // USB devices and their hotplug watch (usb.rs).
        .manage(baku_core::usb::UsbWatch::default())
        // Find in files: cancellation flags of the running searches.
        .manage(search::Searches::default())
        // .NET workspace hosts, one per main tab (dotnet_host.rs).
        .manage(dotnet_host::DotnetHosts::default())
        .manage(scratch::Scratches::default())
        // Profiling (ADR 0012): the diagnostics host, started on first use.
        .manage(diagnostics::Diagnostics::default())
        // NuGet manager (issue #35): cancellation flags of its requests (nuget.rs).
        .manage(nuget::NugetRequests::default())
        // File watchers, one per main tab (watch.rs).
        .manage(watch::Watchers::default())
        // Watchers of the Git directories, one per main tab in a repository (git.rs, #75).
        .manage(git::GitWatchers::default())
        // Language servers and the tools they are downloaded with (lsp.rs).
        .manage(lsp::LanguageServers::default())
        // Debug sessions, one per run and main tab (debug.rs).
        .manage(debug::Debuggers::default())
        // Unit tests: caches of the scanned sources and listings (testing.rs, issue #45).
        .manage(testing::Tests::default())
        // AI chat panel: the kit's AI service, built on first use (ai.rs, issue #58).
        .manage(ai::AiState::default())
        // Boards (ADR 0019): the ports watch, the Verify / Upload runs (arduino.rs).
        .manage(arduino::Boards::default())
        .setup(move |app| {
            log::info!("Baku {} started", app.package_info().version);
            log::info!("{shell_env}");
            // Before any process: which folders may run their code (ADR 0023).
            baku_core::trust::install(commands::trust_store(app.handle()));
            // Tasks and builds: running processes, by id (process.rs).
            app.manage(process::state(app.handle()));
            // Structured logs: documents of the Output channels and log files (logs.rs).
            app.manage(logs::state(app.handle()));
            // Network reception and .NET companion (issue #60): nothing listens until the
            // settings say so.
            app.manage(baku_core::logs_ingest::Ingest::default());
            app.manage(traced::TracedRuns::default());
            app.manage(baku_core::logs_dotnet::Companions::default());
            // Local history of the files: a version at each save (history.rs).
            app.manage(history::state(app.handle()));
            // Notes: untitled texts kept in the application data (notes.rs).
            app.manage(notes::state(app.handle()));
            // Folders attached to the workspaces (issue #38), in the application data.
            app.manage(commands::attached_store(app.handle()));
            // Plugins: registry, native sides, keychain namespaces (plugins.rs, issue #53).
            app.manage(plugins::state(app.handle()));
            // `baku .`, `baku Shop.sln`, a solution opened from the file manager.
            if let Ok(cwd) = std::env::current_dir() {
                let args: Vec<String> = std::env::args().collect();
                app.state::<commands::LaunchPaths>()
                    .push(baku_core::launch_args::paths_to_open(&args, &cwd));
            }
            // A double-clicked solution starts Baku in its folder: left at once, so that nothing
            // is looked up there (Windows' command interpreter tries the current folder first).
            if let Ok(home) = app.path().home_dir() {
                let _ = std::env::set_current_dir(home);
            }
            show_main(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::workspace_open,
            commands::workspace_save_attached,
            commands::trust_status,
            commands::trust_set,
            commands::trust_list,
            commands::files_list,
            commands::import_sources,
            commands::launch_paths_take,
            jump_list::jump_list_set,
            commands::prerequisites_check,
            commands::npm_search,
            commands::npm_sources,
            commands::npm_metadata,
            commands::npm_version,
            commands::npm_advisories,
            scratch::scratch_start,
            scratch::scratch_request,
            scratch::scratch_stop,
            diagnostics::diagnostics_processes,
            diagnostics::diagnostics_counters_start,
            diagnostics::diagnostics_counters_read,
            diagnostics::diagnostics_counters_stop,
            diagnostics::diagnostics_cpu_start,
            diagnostics::diagnostics_cpu_status,
            diagnostics::diagnostics_cpu_stop,
            diagnostics::diagnostics_gcdump,
            diagnostics::diagnostics_gpu,
            diagnostics::diagnostics_unsupported,
            diagnostics::diagnostics_requests_start,
            diagnostics::diagnostics_requests_read,
            diagnostics::diagnostics_requests_stop,
            traced::traced_env,
            traced::traced_start,
            traced::traced_read,
            traced::traced_stop,
            devtools::tools_hash_file,
            devtools::tools_hash_cancel,
            history::history_record,
            notes::notes_list,
            notes::notes_read,
            notes::notes_write,
            notes::notes_remove,
            notes::shell_integration_status,
            notes::shell_integration_set,
            history::history_list,
            history::history_read,
            commands::update_check,
            commands::update_download,
            commands::update_install,
            // Integrated terminal (terminal.rs).
            terminal::terminal_shells,
            terminal::terminal_spawn,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_kill,
            terminal::terminal_kill_tab,
            serial::serial_sessions,
            serial::serial_open,
            serial::serial_write,
            serial::serial_configure,
            serial::serial_set_signals,
            serial::serial_close,
            serial::serial_close_tab,
            usb::usb_devices,
            usb::usb_watch,
            search::search_start,
            search::search_cancel,
            search::search_replace_preview,
            search::search_replace_apply,
            commands::files_read,
            commands::files_write,
            // File operations of the explorer (issue #31).
            commands::files_create,
            commands::files_create_dir,
            commands::files_rename,
            commands::files_transfer,
            commands::files_import,
            commands::files_scan_folder,
            commands::files_trash,
            commands::files_delete,
            commands::files_reveal,
            // Pattern templates: the user's folder (issue #55).
            commands::templates_user_dir,
            dotnet_host::dotnet_status,
            dotnet_host::dotnet_evaluate_projects,
            dotnet_host::dotnet_stop,
            // Properties window (issue #33) and solution editing (issue #34).
            dotnet_host::dotnet_project_properties,
            dotnet_host::dotnet_set_project_properties,
            dotnet_host::dotnet_file_properties,
            dotnet_host::dotnet_set_file_properties,
            dotnet_host::dotnet_include_files,
            dotnet_host::dotnet_solution_load,
            dotnet_host::dotnet_solution_edit,
            dotnet_host::dotnet_solution_configurations,
            dotnet_host::dotnet_create_key,
            dotnet_host::dotnet_check_regexes,
            dotnet_host::dotnet_edit_configurations,
            dotnet_host::dotnet_project_templates,
            dotnet_host::dotnet_new_project,
            dotnet_host::dotnet_solution_migrate,
            // NuGet package manager (issue #35, nuget.rs).
            nuget::nuget_call,
            nuget::nuget_cancel,
            nuget::nuget_restore,
            // Retargeting of the solution (issue #36, retarget.rs).
            retarget::dotnet_retarget_frameworks,
            retarget::dotnet_retarget,
            // File nesting and the .resx / .settings editors (issues #61, #62, resources.rs).
            resources::nesting_read,
            resources::files_read_base64,
            resources::files_create_base64,
            resources::dotnet_resx_generate,
            resources::dotnet_settings_generate,
            watch::watch_start,
            watch::watch_stop,
            watch::files_find,
            // Tasks, builds and output channels (process.rs).
            process::process_start,
            process::process_stop,
            process::process_restart,
            process::process_stop_tab,
            process::tasks_discover,
            process::native_projects,
            process::tasks_custom_read,
            process::tasks_custom_write,
            process::dotnet_build,
            process::dotnet_build_stamp,
            process::process_kill,
            process::t4_visual_studio,
            process::files_modified,
            process::netfx_diagnose,
            process::netfx_restore,
            process::dotnet_compile_check,
            process::files_save_as,
            logs::logs_open_file,
            logs::logs_create,
            logs::logs_append,
            logs::logs_query,
            logs::logs_rows,
            logs::logs_facets,
            logs::logs_close,
            logs::logs_close_tab,
            logs::logs_open,
            logs::logs_add_source,
            logs::logs_remove_source,
            logs::logs_set_offset,
            logs::logs_sources,
            logs::logs_locate,
            logs::logs_trace,
            logs::logs_ingest_configure,
            logs::logs_ingest_status,
            logs::logs_streams,
            logs::logs_remove_stream,
            logs::logs_dotnet_processes,
            logs::logs_dotnet_profile,
            logs::logs_dotnet_launch,
            logs::logs_dotnet_stop,
            logs::logs_dotnet_sessions,
            logs::loginu_locate,
            logs::loginu_open,
            // Diagrams (diagrams.rs, issue #54).
            diagrams::diagram_projects,
            diagrams::files_save_base64,
            // Language servers and downloaded tools (lsp.rs).
            lsp::lsp_open,
            lsp::lsp_change,
            lsp::lsp_saved,
            lsp::lsp_close,
            lsp::lsp_request,
            lsp::lsp_cancel,
            lsp::lsp_capabilities,
            lsp::lsp_restart,
            lsp::lsp_cancel_start,
            lsp::lsp_stop,
            lsp::tools_status,
            lsp::tools_import,
            // Boards of the Arduino ecosystem (arduino.rs, ADR 0019).
            arduino::arduino_configure,
            arduino::arduino_status,
            arduino::arduino_install,
            arduino::arduino_cancel_install,
            arduino::arduino_update_index,
            arduino::arduino_sketches,
            arduino::arduino_set_defaults,
            arduino::arduino_boards,
            arduino::arduino_cores,
            arduino::arduino_ports,
            arduino::arduino_core_search,
            arduino::arduino_core_run,
            arduino::arduino_libraries,
            arduino::arduino_library_search,
            arduino::arduino_library_run,
            arduino::arduino_example_copy,
            arduino::arduino_debug_command,
            arduino::arduino_watch,
            arduino::arduino_unwatch,
            arduino::arduino_compile,
            arduino::arduino_upload,
            arduino::arduino_run_stop,
            arduino::arduino_stop_tab,
            lsp::lsp_schema_downloads,
            lsp::lsp_decompiled_sources,
            // Documents of assemblies, SourceLink (decompiled.rs, issue #78).
            decompiled::decompiled_read,
            decompiled::source_link_documents,
            decompiled::source_link_fetch,
            // Assembly explorer (decompiler.rs, ADR 0015).
            decompiler::decompiler_outputs,
            decompiler::decompiler_load,
            decompiler::decompiler_members,
            decompiler::decompiler_open,
            decompiler::decompiler_frame,
            decompiler::decompiler_symbols,
            decompiler::decompiler_symbols_remove,
            decompiler::decompiler_search,
            decompiler::decompiler_save_project,
            languages::format_detect,
            languages::format_prettier,
            languages::format_dotnet,
            languages::files_set_exclusions,
            // Debugging (debug.rs, issue #42).
            debug::debug_start,
            debug::debug_cancel_start,
            debug::debug_stop,
            debug::debug_stop_tab,
            debug::debug_request,
            debug::debug_module_path,
            debug::debug_profile_start,
            debug::debug_profile_stop,
            debug::debug_cancel,
            debug::debug_set_breakpoints,
            debug::debug_launch_profiles,
            debug::debug_dev_certificate,
            debug::debug_processes,
            debug::debug_wait_server,
            debug::debug_launch_read,
            debug::debug_launch_write,
            debug::debug_browsers,
            // Unit tests (testing.rs, issue #45).
            testing::tests_discover,
            testing::tests_list,
            testing::tests_command,
            testing::tests_results,
            testing::coverage_branch_changes,
            // Entity Framework manager (ef.rs, ADR 0018).
            ef::ef_discover,
            ef::ef_probe,
            ef::ef_edmx_read,
            ef::ef_migrations,
            ef::ef_context_info,
            ef::ef_run,
            ef::ef_diagram_read,
            ef::ef_diagram_write,
            wf3::wf3_read,
            wf3::wf3_convert,
            wf3::wf3_hosts,
            // Plugins (plugins.rs, ADR 0010, issue #53).
            plugins::plugins_list,
            plugins::plugins_install,
            plugins::plugins_uninstall,
            plugins::plugins_set_enabled,
            plugins::plugins_set_settings,
            plugins::plugins_secret_set,
            plugins::plugins_secret_has,
            plugins::plugins_secret_delete,
            plugins::plugins_workspace_contains,
            plugins::plugins_entry,
            plugins::plugins_stop,
            plugins::plugins_cache_dir,
            plugins::plugins_fetch,
            plugins::plugins_device_start,
            plugins::plugins_device_poll,
            plugins::plugins_device_cancel,
            plugins::plugins_process_start,
            plugins::plugins_native_request,
            plugins::plugins_native_notify,
            plugins::plugins_cancel,
            plugins::plugins_service_call,
            plugins::plugins_read_file,
            plugins::plugins_write_file,
            plugins::plugins_list_files,
            plugins::findings_dismissals_read,
            plugins::findings_dismissals_write,
            // Branch and remotes of a workspace's repository (plugins' `workspace.current`).
            connectors::repo::git_repo_info,
            // Git state and the Gitsune hand-off (git.rs, issue #75).
            git::git_info,
            git::git_status,
            git::git_line_changes,
            git::git_blame,
            git::git_branches,
            git::git_checkout,
            git::git_file_history,
            git::git_file_at,
            git::git_watch_start,
            git::git_watch_stop,
            git::gitsune_installed,
            git::gitsune_open,
            // AI chat panel (ai.rs, issue #58).
            ai::ai_policy,
            ai::ai_key_status,
            ai::ai_set_key,
            ai::ai_check,
            ai::ai_models,
            ai::ai_stream,
            ai::ai_cancel,
            ai::copilot_status,
            ai::copilot_login,
            ai::copilot_login_cancel
        ])
        .build(tauri::generate_context!())
        .expect("error while building Baku")
        .run(|app, event| {
            // Every exit route (last window closed, Cmd+Q, menu or Dock Quit, updater restart)
            // ends here. The managers stop together, so the wait is the longest graceful stop
            // (about four seconds for a language server that does not answer), not their sum.
            // An abrupt end is covered by `baku_core::process::lifetime` (job objects, watchdog,
            // death signal).
            // macOS hands the files opened with Baku (Finder, `open -a Baku x.sln`) as an event.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                let paths: Vec<_> = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .map(|path| baku_core::launch_args::LaunchPath::of(&path))
                    .collect();
                if !paths.is_empty() {
                    app.state::<commands::LaunchPaths>().push(paths);
                    let _ = app.emit("baku://open", ());
                }
            }
            if let tauri::RunEvent::Exit = event {
                std::thread::scope(|scope| {
                    // The hosts also stop by themselves when their stdin closes; this lets them
                    // say goodbye properly.
                    scope.spawn(|| app.state::<dotnet_host::DotnetHosts>().stop_all());
                    scope.spawn(|| app.state::<diagnostics::Diagnostics>().stop());
                    scope.spawn(|| app.state::<watch::Watchers>().stop_all());
                    scope.spawn(|| app.state::<git::GitWatchers>().stop_all());
                    // Shells and what runs in them (`npm start`, `dotnet watch`…).
                    scope.spawn(|| app.state::<terminal::Terminals>().kill_all());
                    // Serial ports opened by the monitor.
                    scope.spawn(|| app.state::<baku_core::serial::Serial>().close_all());
                    // Tasks (`ng serve`…) and builds never outlive Baku.
                    scope.spawn(|| {
                        if let Some(processes) = app.try_state::<baku_core::process::Processes>() {
                            processes.stop_all();
                        }
                    });
                    // Followed log files.
                    scope.spawn(|| {
                        if let Some(logs) = app.try_state::<baku_core::logs::LogStore>() {
                            logs.close_all();
                        }
                    });
                    // Log reception ports and .NET companions (issue #60).
                    scope.spawn(|| {
                        if let Some(ingest) = app.try_state::<baku_core::logs_ingest::Ingest>() {
                            ingest.stop();
                        }
                    });
                    scope.spawn(|| {
                        if let Some(companions) =
                            app.try_state::<baku_core::logs_dotnet::Companions>()
                        {
                            companions.stop_all();
                        }
                    });
                    scope.spawn(|| app.state::<lsp::LanguageServers>().stop_all());
                    // A program under the debugger never outlives Baku either.
                    scope.spawn(|| app.state::<debug::Debuggers>().stop_all());
                    // AI requests (a Copilot CLI run, a sign-in) end with Baku too.
                    scope.spawn(|| app.state::<ai::AiState>().stop_all());
                    // Verify / Upload runs and the ports watch (ADR 0019).
                    scope.spawn(|| app.state::<arduino::Boards>().stop_all());
                    // Native sides and processes of the plugins.
                    scope.spawn(|| {
                        if let Some(plugins) = app.try_state::<plugins::Plugins>() {
                            let processes = app.try_state::<baku_core::process::Processes>();
                            plugins.stop_all(processes.as_deref());
                        }
                    });
                });
            }
        });
}
