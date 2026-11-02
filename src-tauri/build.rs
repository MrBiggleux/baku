fn main() {
    // On Windows the exe icon is a resource compiled here by tauri-build from icons/icon.ico.
    // tauri-build only watches the configuration: without this line, changing the icon does
    // not rerun this script and an incremental build keeps the old icon.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
