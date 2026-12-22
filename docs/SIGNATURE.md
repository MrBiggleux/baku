# Releases and signing

The installers are built, signed and published by GitHub Actions
(`.github/workflows/release.yml`): **Windows, Linux and macOS Apple Silicon only**, never macOS
Intel nor universal. This page explains the keys and where to put them. They can also be built on
the author's machines ([below](#publishing-from-a-machine)).

## How a version is published

1. Every merge into `main` updates the pull request "chore(main): release x.y.z" (release-please).
2. Merging that pull request creates the tag and the GitHub release, then compiles the installers,
   one machine per system.
3. When the three systems have succeeded, a last job signs the installers for the updates, attests
   their origin and attaches them to the release. If one system fails, nothing is attached:
   **Re-run failed jobs** goes on from there.
4. The Bestiaire website is told and publishes them; installed copies of Baku see the update there.

**Trial**: Actions › Release › **Run workflow**, `tag` empty. The installers are kept as artifacts of
the run and nothing is published: to do once before the first version. With the tag of an
existing release, its installers are rebuilt and replaced.

## Settings of the repository (once)

Settings › Environments › **New environment**, named `release`; under "Deployment branches and
tags", choose "Selected branches and tags" and add `main`: a workflow started from another branch
cannot read the secrets. Then, in this environment:

| Name                                 | Kind     | Value                                                                                            |
| ------------------------------------ | -------- | ------------------------------------------------------------------------------------------------ |
| `BAKU_UPDATE_PUBKEY`                 | Variable | content of `baku-updates.key.pub`                                                                |
| `TAURI_SIGNING_PRIVATE_KEY`          | Secret   | content of `baku-updates.key`                                                                    |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret   | its password                                                                                     |
| `APPLE_CERTIFICATE`                  | Secret   | Developer ID certificate, exported as `.p12`, in base64                                          |
| `APPLE_CERTIFICATE_PASSWORD`         | Secret   | password of the `.p12`                                                                           |
| `APPLE_API_ISSUER`                   | Secret   | App Store Connect: Issuer ID                                                                     |
| `APPLE_API_KEY`                      | Secret   | App Store Connect: Key ID                                                                        |
| `APPLE_API_PRIVATE_KEY`              | Secret   | content of the `.p8` file                                                                        |
| `BESTIAIRE_TOKEN`                    | Secret   | fine-grained token limited to the `bestiaire` repository, **Contents: Read and write** (website) |

Without the update keys a release fails. Without the Apple secrets the macOS application is built
but blocked at its first launch. Without `BESTIAIRE_TOKEN`, the Publication workflow of the website
has to be run by hand.

The private key of the updates is only read by the last job, which compiles nothing: the npm
packages and the build scripts of the crates never run next to it. Pull requests, those of forks
included, never see a secret.

# Update signature

Ported from Gitsune `ae9906a` `docs/SIGNATURE.md`.

Baku updates itself from the Bestiaire website (`src-tauri/src/updater.rs`): it reads
`https://bestiaire-apps.runasp.net/telechargements/manifeste.json`, downloads the installer of
its system and checks its size and SHA-256 digest as published there. The digest only protects
against a damaged file: if the website were compromised, the digest would be too. The
**signature** (minisign, the one of `tauri signer`) protects against that case: only the holder
of the private key can sign, and the public key is compiled into Baku. An update
without a digest or a valid signature is refused, and so is an older installer served under a newer
name (the signature covers the name of the file). A build **without** the public key downloads
nothing: it announces the new version and opens the website.

## Create the key pair (once)

```sh
npx tauri signer generate -w ~/.tauri/baku-updates.key
```

Keep the private key and its password safe, with a copy off the machine (password manager):
without them no update can ever be signed again (a version with a new public key would have
to be installed by hand).

The first version published must already carry the public key: one built without it would never
install the next ones. A release build without `BAKU_UPDATE_PUBKEY` **fails**
(`src-tauri/build.rs`); someone building Baku for themselves sets `BAKU_WITHOUT_UPDATES=1`.

Baku looks for the signature in the website manifest, under the installer's name followed by `.sig`
(`scripts/lib/fichiers.mjs` and `scripts/lib/releases.mjs` of the `bestiaire` repository).

# macOS signing and notarisation

Without a signature, macOS blocks Baku at first launch ("Apple cannot check…"); since macOS 15
the user then has to go through System Settings › Privacy & Security. Signed (**Developer ID
Application** certificate) and **notarised** by Apple, the application opens normally.

## 1. Developer ID Application certificate

It needs the **Account Holder** role of the Apple Developer account. The certificate name
("Developer ID Application: _Name_ (_TEAM_)") is the account's: it is the publisher macOS will
show (an organisation account shows the organisation's name).

On a Mac, either:

- **Xcode** › Settings › Accounts › _the account_ › Manage Certificates › **+** ›
  "Developer ID Application". The certificate and its private key land in the login keychain.
- **developer.apple.com** › Certificates › **+** › "Developer ID Application" (_G2 Sub-CA_
  profile), with a signing request made by Keychain Access › Certificate Assistant › "Request
  a Certificate From a Certificate Authority" (saved to disk). Then open the downloaded `.cer`
  to add it to the keychain.

The certificate is valid for 5 years; applications signed with it stay valid after it expires
(timestamped signature).

Then export it **with its private key**: Keychain Access › login › My Certificates › right-click
"Developer ID Application: …" › Export, `.p12` format, with a password. In base64, for the secret:

```sh
base64 -i certificate.p12 | pbcopy
```

Delete the `.p12` file afterwards, or keep it in a password manager. The same certificate signs all
the applications of the account.

## 2. Notarisation

**App Store Connect API key** (independent of a person and of two-factor authentication): App Store
Connect › Users and Access › Integrations › **App Store Connect API** (team keys) › **+**,
"Developer" access. Note the **Issuer ID** and the **Key ID**, and download the `AuthKey_….p8` file
(possible once only).

The .NET hosts bundled as resources hold managed assemblies only: nothing else to sign. The
workflow checks the result as Gatekeeper does (`scripts/release-bundle.sh`).

## 3. Check

After installation on a Mac:

```sh
spctl --assess --verbose=4 /Applications/Baku.app
# expected: accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Baku.app
```

# Windows signature (Authenticode)

The installer is not signed: SmartScreen warns at its first launch ("More info" › "Run anyway"). A
certificate for that is paid, and issued on a hardware token or a cloud service: Tauri would call
it through `bundle.windows.signCommand`. The update signature above does not depend on it.

# Publishing from a machine

`npm run publication -- --release` builds the installers of the system it runs on and adds them to
the release, without Actions. Set the variables in the shell that publishes, never in a file of
the repository.

macOS, Linux:

```sh
export BAKU_UPDATE_PUBKEY="$(cat ~/.tauri/baku-updates.key.pub)"
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/baku-updates.key)"
printf 'Password of the update key: '; read -rs TAURI_SIGNING_PRIVATE_KEY_PASSWORD; echo
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
```

Windows (PowerShell):

```powershell
$env:BAKU_UPDATE_PUBKEY = Get-Content "$HOME\.tauri\baku-updates.key.pub" -Raw
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$HOME\.tauri\baku-updates.key" -Raw
$password = Read-Host 'Password of the update key' -AsSecureString
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Net.NetworkCredential]::new('', $password).Password
```

Then, on each system (the **same** key pair everywhere):

```sh
npm run release:check
npm run publication -- --release
```

`release:check` (`scripts/release-check.mjs`) signs a sample and checks it with the public key,
looks for the tools and, on macOS, asks Apple whether the certificate and the credentials below are
accepted. It shows no value.

On macOS, also:

```sh
export APPLE_SIGNING_IDENTITY='Developer ID Application: Name (TEAMID)'
export APPLE_API_ISSUER='…'
export APPLE_API_KEY='…'
export APPLE_API_KEY_PATH="$HOME/.tauri/AuthKey_….p8"
```

`security find-identity -v -p codesigning` shows the exact name of the certificate.

# Publication chain

- Workflow actions **pinned by SHA** (version in a comment); Dependabot
  (`.github/dependabot.yml`) proposes their updates.
- **Provenance attestation**: `gh attestation verify <installer> -R MrBiggleux/baku` proves that a
  file was built by this repository's workflow, from which commit.
