//! Windows Jump List (`ICustomDestinationList`): a "Recent workspaces" category on Baku's
//! taskbar button and Start menu entry. Each entry is a shell link to `baku.exe "<path>"`; a
//! click while Baku runs goes to the running window through the single instance plugin
//! (`lib.rs`), like `baku Shop.sln` from a terminal. Choice of the entries and argument quoting:
//! `baku_core::jump_list` (tested). No-op on other systems.

use baku_core::jump_list::JumpListEntry;
use baku_core::{Error, ErrorCode};

/// Gives the process Baku's AppUserModelID, the one the installers write on its shortcuts, so
/// that the window, the pinned button and the Jump List are the same taskbar entry. Called
/// first in `run()`, before any window exists.
pub fn set_app_user_model_id() {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        let id = HSTRING::from(baku_core::jump_list::APP_USER_MODEL_ID);
        // SAFETY: plain Win32 call with a valid, null-terminated string.
        if let Err(e) = unsafe { SetCurrentProcessExplicitAppUserModelID(&id) } {
            log::warn!("AppUserModelID not set: {e}");
        }
    }
}

/// Replaces the "recent workspaces" category of the Jump List (`category`: its title, in the UI
/// language). Returns the paths the user removed from the list since the last update, for the
/// UI to forget them too (Windows refuses a list that shows them again).
#[tauri::command]
pub async fn jump_list_set(
    category: String,
    entries: Vec<JumpListEntry>,
) -> Result<Vec<String>, Error> {
    tauri::async_runtime::spawn_blocking(move || update(&category, &entries))
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

#[cfg(not(windows))]
fn update(_category: &str, _entries: &[JumpListEntry]) -> Result<Vec<String>, Error> {
    Ok(Vec::new())
}

#[cfg(windows)]
fn update(category: &str, entries: &[JumpListEntry]) -> Result<Vec<String>, Error> {
    // One list at a time: two updates must not interleave their BeginList / CommitList.
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let exe = std::env::current_exe().map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    let _com = shell::Com::init();
    // SAFETY: COM calls on this thread, initialised above, with interfaces it created.
    unsafe { shell::build(&exe.to_string_lossy(), category, entries) }
        .map_err(|e| Error::new(ErrorCode::Internal).detail(format!("Jump List: {e}")))
}

#[cfg(windows)]
mod shell {
    use baku_core::jump_list::{
        entries_to_show, quote_argument, unquote_argument, JumpListEntry, APP_USER_MODEL_ID,
    };
    use windows::core::{Interface, Result, HSTRING, PWSTR};
    use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
    use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{
        DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
        SHStrDupW, ShellLink,
    };

    /// COM on this thread for the time of an update (the blocking pool reuses its threads: every
    /// successful initialisation is balanced).
    pub struct Com(bool);

    impl Com {
        pub fn init() -> Self {
            // SAFETY: initialisation of COM on the current thread, undone by `drop`.
            // `RPC_E_CHANGED_MODE` (thread already in another apartment): COM is usable as is.
            Self(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: balances the successful `CoInitializeEx` of `init`.
                unsafe { CoUninitialize() };
            }
        }
    }

    /// Builds and commits the list; returns the paths the user removed.
    pub unsafe fn build(
        exe: &str,
        category: &str,
        entries: &[JumpListEntry],
    ) -> Result<Vec<String>> {
        unsafe {
            let list: ICustomDestinationList =
                CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            list.SetAppID(&HSTRING::from(APP_USER_MODEL_ID))?;
            let mut slots = 0u32;
            let removed_items: IObjectArray = list.BeginList(&mut slots)?;
            let removed = removed_paths(&removed_items);
            let shown = entries_to_show(entries, &removed, slots as usize);
            if !shown.is_empty() {
                let folder_icon = folder_icon();
                let items: IObjectCollection =
                    CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                for entry in &shown {
                    items.AddObject(&link(exe, folder_icon.as_deref(), entry)?)?;
                }
                list.AppendCategory(&HSTRING::from(category), &items.cast::<IObjectArray>()?)?;
            }
            // An empty list (no recent workspace) clears what an earlier update showed.
            list.CommitList()?;
            Ok(removed)
        }
    }

    /// Shell link of an entry: Baku with the quoted path, the entry's title and icon, the path
    /// as tooltip.
    unsafe fn link(
        exe: &str,
        folder_icon: Option<&str>,
        entry: &JumpListEntry,
    ) -> Result<IShellLinkW> {
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&HSTRING::from(exe))?;
            link.SetArguments(&HSTRING::from(quote_argument(&entry.path)))?;
            link.SetDescription(&HSTRING::from(entry.path.as_str()))?;
            match folder_icon.filter(|_| entry.is_folder) {
                // Closed folder of shell32 (index 3 on every version of Windows).
                Some(shell32) => link.SetIconLocation(&HSTRING::from(shell32), 3)?,
                None => link.SetIconLocation(&HSTRING::from(exe), 0)?,
            }
            // The title of a Jump List item is its `System.Title` property (a VT_LPWSTR).
            let store: IPropertyStore = link.cast()?;
            let mut title = PROPVARIANT::default();
            let value = SHStrDupW(&HSTRING::from(entry.name.as_str()))?;
            (*title.Anonymous.Anonymous).vt = VT_LPWSTR;
            (*title.Anonymous.Anonymous).Anonymous.pwszVal = value;
            let set = store.SetValue(&PKEY_Title, &title);
            // Frees the string (allocated by SHStrDupW with the COM allocator).
            let _ = PropVariantClear(&mut title);
            set?;
            store.Commit()?;
            Ok(link)
        }
    }

    /// Paths of the entries the user removed (links built by `link`; others are ignored).
    unsafe fn removed_paths(items: &IObjectArray) -> Vec<String> {
        unsafe {
            let count = items.GetCount().unwrap_or(0);
            (0..count)
                .filter_map(|i| items.GetAt::<IShellLinkW>(i).ok())
                .filter_map(|link| {
                    let mut buffer = [0u16; 2048];
                    link.GetArguments(&mut buffer).ok()?;
                    let argument = PWSTR(buffer.as_mut_ptr()).to_string().ok()?;
                    unquote_argument(&argument)
                })
                .collect()
        }
    }

    /// `shell32.dll` of the system, for the folder icon.
    fn folder_icon() -> Option<String> {
        let root = std::env::var_os("SystemRoot")?;
        let path = std::path::Path::new(&root)
            .join("System32")
            .join("shell32.dll");
        path.is_file().then(|| path.to_string_lossy().into_owned())
    }
}
