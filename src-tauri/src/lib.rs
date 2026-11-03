//! Tauri layer of Baku: commands exposing `baku-core` to the UI. The contract with the UI is
//! `src/lib/backend/index.ts`; keep `tauri.ts`, `demo.ts` and these commands aligned.

// GitHub code scanning alerts for the built-in CodeQL plugin (issue #52).
mod code_scanning;
mod commands;
mod connectors;
mod debug;
mod diagrams;
mod dotnet_host;
mod lsp;
mod nuget;
// Plugin host (ADR 0010, issue #53).
mod plugins;
mod process;
mod retarget;
mod search;
mod terminal;
mod testing;
mod updater;
mod watch;

use tauri::Manager;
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

pub fn run() {
    tauri::Builder::default()
        // First: a second launch is sent to this instance.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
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
        // Integrated terminal: running shells, by id (terminal.rs).
        .manage(terminal::Terminals::default())
        // Find in files: cancellation flags of the running searches.
        .manage(search::Searches::default())
        // .NET workspace hosts, one per main tab (dotnet_host.rs).
        .manage(dotnet_host::DotnetHosts::default())
        // NuGet manager (issue #35): cancellation flags of its requests (nuget.rs).
        .manage(nuget::NugetRequests::default())
        // File watchers, one per main tab (watch.rs).
        .manage(watch::Watchers::default())
        // Language servers and the tools they are downloaded with (lsp.rs).
        .manage(lsp::LanguageServers::default())
        // Debug sessions, one per run and main tab (debug.rs).
        .manage(debug::Debuggers::default())
        // Unit tests: caches of the scanned sources and listings (testing.rs, issue #45).
        .manage(testing::Tests::default())
        .setup(|app| {
            log::info!("Baku {} started", app.package_info().version);
            // Tasks and builds: running processes, by id (process.rs).
            app.manage(process::state(app.handle()));
            // Folders attached to the workspaces (issue #38), in the application data.
            app.manage(commands::attached_store(app.handle()));
            // Plugins: registry, native sides, keychain namespaces (plugins.rs, issue #53).
            app.manage(plugins::state(app.handle()));
            // Jira, Confluence, GitHub and webhooks (issue #49): built on first use.
            app.manage(connectors::state(app.handle()));
            show_main(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::workspace_open,
            commands::workspace_save_attached,
            commands::files_list,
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
            search::search_start,
            search::search_cancel,
            commands::files_read,
            commands::files_write,
            // File operations of the explorer (issue #31).
            commands::files_create,
            commands::files_create_dir,
            commands::files_rename,
            commands::files_transfer,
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
            dotnet_host::dotnet_solution_edit,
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
            watch::watch_start,
            watch::watch_stop,
            watch::files_find,
            // Tasks, builds and output channels (process.rs).
            process::process_start,
            process::process_stop,
            process::process_restart,
            process::process_stop_tab,
            process::tasks_discover,
            process::tasks_custom_read,
            process::tasks_custom_write,
            process::dotnet_build,
            process::dotnet_compile_check,
            process::files_save_as,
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
            // Debugging (debug.rs, issue #42).
            debug::debug_start,
            debug::debug_cancel_start,
            debug::debug_stop,
            debug::debug_stop_tab,
            debug::debug_request,
            debug::debug_cancel,
            debug::debug_set_breakpoints,
            debug::debug_launch_profiles,
            debug::debug_processes,
            debug::debug_launch_read,
            debug::debug_launch_write,
            debug::debug_browsers,
            // Unit tests (testing.rs, issue #45).
            testing::tests_discover,
            testing::tests_list,
            testing::tests_command,
            testing::tests_results,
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
            // Jira, Confluence, GitHub and webhooks through the Bestiaire kit (connectors/, #49).
            connectors::connectors_state,
            connectors::connectors_get_config,
            connectors::connectors_set_config,
            connectors::jira_test,
            connectors::jira_my_issues,
            connectors::jira_query,
            connectors::jira_search,
            connectors::jira_issue,
            connectors::jira_issues,
            connectors::jira_filters,
            connectors::confluence_test,
            connectors::confluence_search,
            connectors::confluence_favourites,
            connectors::confluence_resolve,
            connectors::github_test,
            connectors::github_login_start,
            connectors::github_login_wait,
            connectors::github_login_cancel,
            connectors::github_repositories,
            connectors::github_issues,
            connectors::github_issue,
            connectors::github_create_issue,
            connectors::github_comment_issue,
            connectors::github_pull_requests,
            connectors::github_pull_request,
            connectors::github_reply_thread,
            connectors::github_resolve_thread,
            connectors::github_workflow_runs,
            connectors::github_run_jobs,
            connectors::github_job_log,
            connectors::repo::git_repo_info,
            connectors::webhooks::webhooks_get,
            connectors::webhooks::webhooks_set,
            connectors::webhooks::webhooks_send
        ])
        .build(tauri::generate_context!())
        .expect("error while building Baku")
        .run(|app, event| {
            // The hosts also stop by themselves when their stdin closes; this lets them say
            // goodbye properly.
            if let tauri::RunEvent::Exit = event {
                app.state::<dotnet_host::DotnetHosts>().stop_all();
                app.state::<watch::Watchers>().stop_all();
                // Tasks (`ng serve`…) and builds never outlive Baku.
                if let Some(processes) = app.try_state::<baku_core::process::Processes>() {
                    processes.stop_all();
                }
                app.state::<lsp::LanguageServers>().stop_all();
                // A program under the debugger never outlives Baku either.
                app.state::<debug::Debuggers>().stop_all();
                // Native sides and processes of the plugins.
                if let Some(plugins) = app.try_state::<plugins::Plugins>() {
                    let processes = app.try_state::<baku_core::process::Processes>();
                    plugins.stop_all(processes.as_deref());
                }
            }
        });
}
