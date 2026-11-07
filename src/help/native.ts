// Help topic "Rust and C/C++" (ADR 0020): rust-analyzer and clangd of the machine, the cargo and CMake tasks, their diagnostics in the Error List. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Rust et C/C++',
  summary:
    'Écrire du Rust et du C/C++ avec rust-analyzer et clangd, générer, tester et exécuter les projets Cargo et CMake depuis le panneau Tâches.',
  keywords:
    'rust cargo rust-analyzer rustup clippy crate c c++ cpp cmake ctest presets cmakepresets clangd compile_commands.json gcc clang msvc natif liste d’erreurs',
  blocks: [
    {
      type: 'p',
      text: 'Le premier fichier `.rs` d’un onglet démarre **rust-analyzer**, le premier `.c`, `.cpp` ou `.h` démarre **clangd** : complétion, survol, navigation, renommage, indications en ligne et diagnostics. Baku prend ceux de la machine, qu’installe [Réglages › Prérequis](#prerequisites) : `rustup component add rust-analyzer` (accordé à la chaîne d’outils) et LLVM pour clangd.',
    },
    {
      type: 'list',
      items: [
        '**Rust** : les espaces de travail Cargo sont lus par `cargo metadata` (rien du projet ne s’exécute) ; rust-analyzer lance `cargo check` à l’enregistrement.',
        '**C/C++** : clangd lit le `compile_commands.json` le plus récent (`build/`, `out/build/<preset>`, `cmake-build-*`) ; sans lui, il devine les options de chaque fichier.',
        'Les croquis Arduino (`.ino`) restent à arduino-cli ([cartes](#boards)).',
      ],
    },
    { type: 'h', text: 'Tâches et liste d’erreurs' },
    {
      type: 'list',
      items: [
        'Le panneau [Tâches](#tasks) liste pour chaque espace Cargo : `build`, `check`, `test`, `clippy` et `run` de chaque binaire.',
        'Pour chaque projet CMake : `configure`, `build` et `test` (ctest) de chacun de ses presets (`CMakePresets.json`, `CMakeUserPresets.json`), sinon dans `build/`. La configuration exporte toujours `compile_commands.json` pour clangd.',
        'Les erreurs et avertissements de rustc, GCC, Clang et MSVC vont dans la **liste d’erreurs**, à leur emplacement exact ; la sortie garde les couleurs du compilateur.',
      ],
    },
    {
      type: 'tip',
      text: 'Après la première configuration CMake, redémarrez clangd (barre d’état) pour qu’il lise le nouveau `compile_commands.json`. Le débogage (CodeLLDB) viendra ensuite.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Rust and C/C++',
  summary:
    'Write Rust and C/C++ with rust-analyzer and clangd, build, test and run Cargo and CMake projects from the Tasks panel.',
  keywords:
    'rust cargo rust-analyzer rustup clippy crate c c++ cpp cmake ctest presets cmakepresets clangd compile_commands.json gcc clang msvc native error list',
  blocks: [
    {
      type: 'p',
      text: 'The first `.rs` file of a tab starts **rust-analyzer**, the first `.c`, `.cpp` or `.h` file starts **clangd**: completion, hover, navigation, rename, inlay hints and diagnostics. Baku uses the machine’s, which [Settings › Prerequisites](#prerequisites) installs: `rustup component add rust-analyzer` (matched to the toolchain) and LLVM for clangd.',
    },
    {
      type: 'list',
      items: [
        '**Rust**: Cargo workspaces are read by `cargo metadata` (nothing of the project runs); rust-analyzer runs `cargo check` on save.',
        '**C/C++**: clangd reads the newest `compile_commands.json` (`build/`, `out/build/<preset>`, `cmake-build-*`); without one it guesses the flags of each file.',
        'Arduino sketches (`.ino`) stay with arduino-cli ([boards](#boards)).',
      ],
    },
    { type: 'h', text: 'Tasks and Error List' },
    {
      type: 'list',
      items: [
        'The [Tasks](#tasks) panel lists for each Cargo workspace: `build`, `check`, `test`, `clippy` and `run` for each binary.',
        'For each CMake project: `configure`, `build` and `test` (ctest) for each of its presets (`CMakePresets.json`, `CMakeUserPresets.json`), else in `build/`. Configuring always exports `compile_commands.json` for clangd.',
        'Errors and warnings of rustc, GCC, Clang and MSVC go to the **Error List**, at their exact location; the output keeps the compiler’s colours.',
      ],
    },
    {
      type: 'tip',
      text: 'After the first CMake configure, restart clangd (status bar) so that it reads the new `compile_commands.json`. Debugging (CodeLLDB) comes next.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Rust i C/C++',
  summary:
    'Pisanje Rust i C/C++ koda uz rust-analyzer i clangd, izgradnja, testiranje i pokretanje Cargo i CMake projekata iz panela Zadaci.',
  keywords:
    'rust cargo rust-analyzer rustup clippy crate c c++ cpp cmake ctest presets cmakepresets clangd compile_commands.json gcc clang msvc nativni lista grešaka',
  blocks: [
    {
      type: 'p',
      text: 'Prvi `.rs` fajl u kartici pokreće **rust-analyzer**, prvi `.c`, `.cpp` ili `.h` fajl pokreće **clangd**: dopuna, opis, navigacija, preimenovanje, umetnuti nagoveštaji i dijagnostika. Baku koristi one sa računara, koje instalira [Podešavanja › Preduslovi](#prerequisites): `rustup component add rust-analyzer` (usklađen sa alatnim lancem) i LLVM za clangd.',
    },
    {
      type: 'list',
      items: [
        '**Rust**: Cargo radni prostori se čitaju sa `cargo metadata` (ništa iz projekta se ne izvršava); rust-analyzer pokreće `cargo check` pri čuvanju.',
        '**C/C++**: clangd čita najnoviji `compile_commands.json` (`build/`, `out/build/<preset>`, `cmake-build-*`); bez njega pogađa opcije svakog fajla.',
        'Arduino skice (`.ino`) ostaju arduino-cli-ju ([ploče](#boards)).',
      ],
    },
    { type: 'h', text: 'Zadaci i lista grešaka' },
    {
      type: 'list',
      items: [
        'Panel [Zadaci](#tasks) navodi za svaki Cargo radni prostor: `build`, `check`, `test`, `clippy` i `run` za svaki izvršni fajl.',
        'Za svaki CMake projekat: `configure`, `build` i `test` (ctest) za svaki njegov preset (`CMakePresets.json`, `CMakeUserPresets.json`), inače u `build/`. Konfiguracija uvek izvozi `compile_commands.json` za clangd.',
        'Greške i upozorenja rustc-a, GCC-a, Clang-a i MSVC-a idu u **listu grešaka**, na tačno mesto; izlaz zadržava boje kompajlera.',
      ],
    },
    {
      type: 'tip',
      text: 'Posle prve CMake konfiguracije, ponovo pokrenite clangd (statusna traka) da bi pročitao novi `compile_commands.json`. Debagovanje (CodeLLDB) dolazi sledeće.',
    },
  ],
};
