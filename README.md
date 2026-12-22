<p align="center"><img src="public/baku.svg" width="96" alt="Baku"></p>

# Baku

Baku (獏) is the yokai that devours nightmares. Here, it devours bugs.

A free, fast, local-first IDE for .NET and web development (C#, ASP.NET, Angular, React,
TypeScript), member of the Bestiaire suite. No subscription, no account, no telemetry.

> Status: early development. See the [specification](docs/specification.md),
> the [review and decisions](docs/spec-review.md) and the
> [issues](https://github.com/MrBiggleux/baku/issues).

## Development

```bash
git clone --recurse-submodules https://github.com/MrBiggleux/baku
cd baku
npm install
npm run dev   # UI in a browser with the demo engine
npm run app   # desktop application (Tauri)
```

Requirements: Node.js 22+, Rust (stable, installed by `rust-toolchain.toml`), and on Linux the
WebKitGTK development packages; the .NET SDK for the desktop application (`npm run dotnet:build`).
The code shared by the suite is the public submodule `vendor/bestiaire`: in an existing clone,
`git submodule update --init`.

## Licence

[MIT](LICENSE), © 2026 MrBiggleux. The code Baku writes in your projects (templates, snippets,
conversions) is **yours, without conditions**, not even the copyright notice
([EXCEPTIONS.md](EXCEPTIONS.md)). The kit shared by the suite (`vendor/bestiaire`) is under MPL-2.0.

Third-party components: [docs/licenses.md](docs/licenses.md). Security: [SECURITY.md](SECURITY.md).
Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).
