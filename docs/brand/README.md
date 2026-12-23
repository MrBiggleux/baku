# Baku brand

_Baku_ (獏): the yokai that devours nightmares, here bugs. A round, sleepy dream-eater with a
short curled trunk. Same family and style as the other apps of the Bestiaire suite (Gitsune,
Makeneko, Loginu, Datanuki): a diagonal gradient background specific to each app (lavender for
Baku), flat shapes with a light vertical gradient, dark-violet ink and one bright accessory
(here the crescent moon: Baku eats bad dreams at night).

| File                                       | Use                                                                |
| ------------------------------------------ | ------------------------------------------------------------------ |
| [`public/baku.svg`](../../public/baku.svg) | Application icon (title bar, favicon, site)                        |
| [`social-preview.png`](social-preview.png) | Social preview of the GitHub repository (1280 × 640, 1 MB at most) |
| [`social-preview.svg`](social-preview.svg) | Its source (rendered with the Inter and JetBrains Mono fonts)      |

The social preview is not read from the repository: after a change, upload the PNG in the
settings of the repository (General → Social preview).

Colours: background lavender `#a98bf0` → `#4f34a6` (diagonal, top left to bottom right), fur
`#ffffff` → `#e2dcf0`, trunk `#eee9f8` → `#d3c9ea`, ink `#2a2238`, inner ears and cheeks
`#f2b3c8` / `#f7b4c8`, moon `#f5b700`.

Default accent of the UI (`src/styles/themes.css`): lavender `#9B7BEA` on dark themes, a darker
lavender on light themes so that it stays readable on white.

The desktop icons (`src-tauri/icons/`) are generated from the SVG:

```bash
npx tauri icon public/baku.svg -o /tmp/baku-icons   # then copy the files already tracked
```
