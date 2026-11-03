# .NET workspace host (generated)

`npm run dotnet:build` (also run by Tauri before every build and dev session) publishes `dotnet/Baku.WorkspaceHost` here (framework-dependent, not
tracked by git). Tauri bundles this folder as the `dotnet/` resource; Baku starts
`dotnet Baku.WorkspaceHost.dll` from it. This file keeps the folder in git, as the bundle
configuration requires it.
