; Hooks of the NSIS installer (tauri.conf.json, bundle.windows.nsis.installerHooks).
;
; "Open in Baku" in Explorer's context menu is added by Baku itself, for the current user
; (Settings > General, baku_core::shell_integration): the uninstaller removes it, except when
; it runs for an update (the new version keeps it).
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\Classes\*\shell\Baku"
    DeleteRegKey HKCU "Software\Classes\Directory\shell\Baku"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\Baku"
  ${EndIf}
!macroend
