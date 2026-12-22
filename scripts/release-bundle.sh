#!/usr/bin/env bash
# Installers of an already compiled Baku (`tauri build --no-bundle`), in release.yml. On macOS,
# signs with the certificate and has the application notarised by Apple when the secrets are there
# (docs/SIGNATURE.md), then checks the result as Gatekeeper will.
# From the environment: BUNDLES, TARGET (options of `tauri bundle`), APPLE_* (secrets).
set -euo pipefail

# MSI versions hold digits only: a prerelease (0.3.0-beta.1) gets the NSIS installer alone.
if node -p "require('./package.json').version" | grep -q -- -; then
  BUNDLES="${BUNDLES/,msi/}"
fi

if [ "$(uname -s)" != Darwin ]; then
  # shellcheck disable=SC2086 # TARGET: several words, or none
  npx tauri bundle --ci --bundles "$BUNDLES" $TARGET
  exit
fi

if [ -z "${APPLE_CERTIFICATE:-}" ]; then
  echo "::warning::APPLE_CERTIFICATE is not set: macOS will block this application at first launch."
  # An empty variable would be read as a certificate. `-`: ad hoc signature, without which an
  # Apple Silicon Mac does not even start the application.
  unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_API_ISSUER APPLE_API_KEY
  export APPLE_SIGNING_IDENTITY=-
  # shellcheck disable=SC2086
  npx tauri bundle --ci --bundles "$BUNDLES" $TARGET
  exit
fi

# A certificate without the rest would give an application that Gatekeeper still refuses.
for name in APPLE_CERTIFICATE_PASSWORD APPLE_API_ISSUER APPLE_API_KEY APPLE_API_PRIVATE_KEY; do
  if [ -z "${!name:-}" ]; then
    echo "::error::$name is not set, APPLE_CERTIFICATE is: the notarisation needs both."
    exit 1
  fi
done
APPLE_API_KEY_PATH="$(mktemp -d)/AuthKey.p8"
export APPLE_API_KEY_PATH
trap 'rm -f "$APPLE_API_KEY_PATH"' EXIT
(umask 077 && printf '%s\n' "$APPLE_API_PRIVATE_KEY" >"$APPLE_API_KEY_PATH")
unset APPLE_API_PRIVATE_KEY

# shellcheck disable=SC2086
npx tauri bundle --ci --bundles "$BUNDLES" $TARGET

app="$(find target -maxdepth 6 -path '*/release/bundle/macos/Baku.app' | head -1)"
codesign --verify --deep --strict --verbose=2 "$app"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=4 "$app"
