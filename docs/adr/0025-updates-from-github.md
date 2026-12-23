# 0025. Updates from the GitHub releases

- Status: **accepted** (2026-12-23, requested by the author)
- Specification: §1 (signed auto-updates)
- Related: [SIGNATURE.md](../SIGNATURE.md), `src-tauri/src/updater.rs`

## Context

Like Gitsune, Baku looked for its updates in the manifest of the Bestiaire website: the repository was
private, so its releases could not be read without a token. Every version then depended on a second
publication (website built and deployed, token between the two repositories, size limit of the
host). The repository is now public.

## Decision

- Baku reads the **list of its GitHub releases** (public API, no account, no token): version, notes,
  files, size and SHA-256 digest. It takes the installer of its system and its `.sig` there.
- The rules of trust do not change: nothing is installed without a digest **and** a minisign
  signature valid for the key compiled in and for the name of the file. The addresses are built by
  Baku from the tag and the name, never taken from the answer.
- A draft, or a release whose installers are not attached yet, is not announced.
- The release workflow no longer tells the website, and `BESTIAIRE_TOKEN` is no longer needed.

## Consequences

- A version is available to everyone as soon as its release is complete.
- GitHub allows 60 anonymous requests per hour and per address. Baku makes one at launch, then one
  every 6 hours: enough, except perhaps behind the shared address of a large company, where the check
  fails and is made again later.
- Copies of 0.2.0 still read the website: the next version has to be installed by hand, once.
- The website may still offer Baku for download; Baku no longer depends on it.
