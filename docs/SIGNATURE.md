# Signing

Ported from Gitsune `ae9906a` `docs/SIGNATURE.md`; differences: English, Baku names, local
publication (`npm run publication`, nothing is compiled on GitHub Actions) instead of the
release workflow, status of the `.sig` files on the Bestiaire website.

Baku installers are built on the author's machines with the suite's publication script
(`scripts/publication.mjs`): **Windows, Linux and macOS Apple Silicon only**, never macOS Intel
nor universal. Every key, certificate and password below stays on the publishing machine (the
OS keychain or a password manager), never in the repository or in a file next to it.

# Update signature

Baku updates itself from the Bestiaire website (`src-tauri/src/updater.rs`): it reads
`https://bestiaire-apps.runasp.net/telechargements/manifeste.json`, downloads the installer of
its system and checks its size and SHA-256 digest as published there. The digest only protects
against a damaged file: if the website were compromised, the digest would be too. The
**signature** (minisign, the one of `tauri signer`) protects against that case: only the holder
of the private key can sign, and the public key is compiled into Baku. An update
without a digest or a valid signature is refused, and so is an older installer served under a newer
name (the signature covers the name of the file). A build **without** the public key downloads
nothing: it announces the new version and opens the website.

## 1. Create the key pair (once)

```sh
npx tauri signer generate -w ~/.tauri/baku-updates.key
```

Keep the private key and its password safe, with a copy off the machine (password manager):
without them no update can ever be signed again (a version with a new public key would have
to be installed by hand).

## 2. Publish a signed version

Set the variables in the shell that publishes, never in a file of the repository. The private key
file is itself encrypted: only its password has to be typed or read from the keychain.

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

- `BAKU_UPDATE_PUBKEY` (named by the `clePublique` setting of the `publication` section of
  `package.json`) is read at compile time (`option_env!`): the public key is compiled into
  this build. A release build without it **fails** (`src-tauri/build.rs`): the installed Baku could
  never update itself. Someone building Baku for themselves sets `BAKU_WITHOUT_UPDATES=1`.
- With `TAURI_SIGNING_PRIVATE_KEY`, the script signs every installer (`tauri signer sign`):
  `Baku_x.y.z_x64-setup.exe.sig` next to `Baku_x.y.z_x64-setup.exe` in
  `publication/<version>/`, uploaded to the GitHub release with `--release`.
- The script refuses to publish when `BAKU_UPDATE_PUBKEY` is set without the private key (the
  build would require signatures that this version would not publish), and warns when the
  private key is set without the public key.

## 3. Signatures on the website

Baku looks for the signature in the website manifest, under the installer's name followed by
`.sig`. The website lists them since bestiaire#8 (`scripts/lib/fichiers.mjs` attaches each
`.sig` to its installer with the nature `signature`; `scripts/lib/releases.mjs` fetches them
from the GitHub releases).

The first version published must already be built with the key: one built without it would never
install the next ones.

# macOS signing and notarisation

Without a signature, macOS blocks Baku at first launch ("Apple cannot check…"); since macOS 15
the user then has to go through System Settings › Privacy & Security. Signed (**Developer ID
Application** certificate) and **notarised** by Apple, the application opens normally.

## 1. Developer ID Application certificate

It needs the **Account Holder** role of the Apple Developer account. The certificate name
("Developer ID Application: _Name_ (_TEAM_)") is the account's: it is the publisher macOS will
show (an organisation account shows the organisation's name).

On the publishing Mac, either:

- **Xcode** › Settings › Accounts › _the account_ › Manage Certificates › **+** ›
  "Developer ID Application". The certificate and its private key land in the login keychain.
- **developer.apple.com** › Certificates › **+** › "Developer ID Application" (_G2 Sub-CA_
  profile), with a signing request made by Keychain Access › Certificate Assistant › "Request
  a Certificate From a Certificate Authority" (saved to disk). Then open the downloaded `.cer`
  to add it to the keychain.

The certificate is valid for 5 years; applications signed with it stay valid after it expires
(timestamped signature).

## 2. Notarisation

Preferably an **App Store Connect API key** (independent of a person and of two-factor
authentication): App Store Connect › Users and Access › Integrations › **App Store Connect
API** (team keys) › **+**, "Developer" access. Note the **Issuer ID** and the **Key ID**, and
download the `AuthKey_….p8` file (possible once only).

Otherwise: the Apple ID, an **app-specific password** (appleid.apple.com › Sign-In and
Security › App-Specific Passwords) and the **Team ID** (developer.apple.com › Membership).

## 3. Build signed and notarised

Tauri signs and notarises during `tauri build` when these variables are set in the shell that
runs `npm run publication`, for instance:

```sh
export APPLE_SIGNING_IDENTITY='Developer ID Application: Name (TEAMID)'
export APPLE_API_ISSUER='…'
export APPLE_API_KEY='…'
export APPLE_API_KEY_PATH="$HOME/.tauri/AuthKey_….p8"
```

`security find-identity -v -p codesigning` shows the exact name of the certificate. The .NET hosts
bundled as resources hold managed assemblies only: nothing else to sign for the notarisation.

| Variable                                      | Value                                            |
| --------------------------------------------- | ------------------------------------------------ |
| `APPLE_SIGNING_IDENTITY`                      | "Developer ID Application: _Name_ (_TEAM_)"      |
| `APPLE_API_ISSUER`                            | API key: Issuer ID                               |
| `APPLE_API_KEY`                               | API key: Key ID                                  |
| `APPLE_API_KEY_PATH`                          | path of the `.p8` file                           |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | _or_ Apple ID, app-specific password and Team ID |

The three `APPLE_API_*` **or** the three `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` are
enough for the notarisation. Without them the application is signed but not notarised, and
Gatekeeper still blocks it.

## 4. Check

After installation on a Mac:

```sh
spctl --assess --verbose=4 /Applications/Baku.app
# expected: accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Baku.app
```

# Windows signature (Authenticode)

Without a signature, SmartScreen warns at the first launch of the installer and nothing proves
its origin. With a code signing certificate (OV or EV) imported in the user's certificate
store of the publishing machine, Tauri signs the NSIS installer and the executables with
`signtool` when `bundle.windows.certificateThumbprint` (the certificate's thumbprint),
`digestAlgorithm` (`sha256`) and `timestampUrl` are set, for instance in a
`src-tauri/tauri.windows.conf.json` written on the publishing machine and ignored by git (Tauri
merges it on Windows). Without a certificate the installer stays unsigned. A certificate on a hardware token (recent EV) or Azure Trusted Signing needs a
`signCommand` instead.

# Publication chain

- Workflow actions **pinned by SHA** (version in a comment); Dependabot
  (`.github/dependabot.yml`) proposes their updates.
- **Build provenance attestation** of the installers is not available: nothing is compiled
  on GitHub Actions.
