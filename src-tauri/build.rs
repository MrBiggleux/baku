fn main() {
    // On Windows the exe icon is a resource compiled here by tauri-build from icons/icon.ico.
    // tauri-build only watches the configuration: without this line, changing the icon does
    // not rerun this script and an incremental build keeps the old icon.
    println!("cargo:rerun-if-changed=icons");
    require_update_key();
    tauri_build::build()
}

/// A release build carries the public key of the updates (docs/SIGNATURE.md): without it, the
/// installed Baku could never check an update, so it would not install any. Someone who builds
/// Baku for themselves says so with `BAKU_WITHOUT_UPDATES=1`.
fn require_update_key() {
    println!("cargo:rerun-if-env-changed=BAKU_UPDATE_PUBKEY");
    println!("cargo:rerun-if-env-changed=BAKU_WITHOUT_UPDATES");
    let set = |name: &str| std::env::var(name).is_ok_and(|v| !v.trim().is_empty());
    let release = std::env::var("PROFILE").is_ok_and(|p| p == "release");
    if release && !set("BAKU_UPDATE_PUBKEY") && !set("BAKU_WITHOUT_UPDATES") {
        println!(
            "cargo:error=BAKU_UPDATE_PUBKEY is not set: this release build could not check its \
             updates (docs/SIGNATURE.md). For a personal build, set BAKU_WITHOUT_UPDATES=1."
        );
        std::process::exit(1);
    }
}
