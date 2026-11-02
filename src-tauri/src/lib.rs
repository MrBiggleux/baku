//! Tauri layer of Baku: commands exposing `baku-core` to the UI. The contract with the UI is
//! `src/lib/backend/index.ts`; keep `tauri.ts`, `demo.ts` and these commands aligned.

mod commands;
mod dotnet_host;
mod lsp;
mod search;
mod terminal;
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
        // File watchers, one per main tab (watch.rs).
        .manage(watch::Watchers::default())
        // Language servers and the tools they are downloaded with (lsp.rs).
        .manage(lsp::LanguageServers::default())
        .setup(|app| {
            log::info!("Baku {} started", app.package_info().version);
            show_main(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::workspace_open,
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
            dotnet_host::dotnet_status,
            dotnet_host::dotnet_evaluate_projects,
            dotnet_host::dotnet_stop,
            watch::watch_start,
            watch::watch_stop,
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
            lsp::tools_import
        ])
        .build(tauri::generate_context!())
        .expect("error while building Baku")
        .run(|app, event| {
            // The hosts also stop by themselves when their stdin closes; this lets them say
            // goodbye properly.
            if let tauri::RunEvent::Exit = event {
                app.state::<dotnet_host::DotnetHosts>().stop_all();
                app.state::<watch::Watchers>().stop_all();
                app.state::<lsp::LanguageServers>().stop_all();
            }
        });
}
