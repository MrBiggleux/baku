// Help topic "Prerequisites": the tools Baku and the projects need, checked and installed from Settings. In the three languages (same blocks, checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Prérequis',
  summary:
    'Vérifier et installer les outils dont Baku et les projets ont besoin : .NET, Node.js, npm, pnpm, Yarn, Git, Docker, dotnet-ef, Arduino CLI, IIS Express.',
  keywords:
    'prérequis outils installer vérifier dotnet sdk node npm pnpm yarn git docker dotnet-ef arduino iis express wsl winget homebrew apt rust cargo cmake c++ version',
  blocks: [
    {
      type: 'p',
      text: '**Réglages › Prérequis** ({key:settings}) liste les outils avec leur version et leur emplacement ; ceux qu’utilise l’espace de travail ouvert viennent en premier, marqués **requis par ce projet**.',
    },
    {
      type: 'list',
      items: [
        '**Installer** ou **Mettre à jour** lance la commande du système dans la Sortie (winget, Homebrew, npm, `dotnet tool`).',
        'Une commande qui demande les droits administrateur (apt, `wsl --install`) est copiée, à coller dans un terminal.',
        'Une version trop ancienne est signalée avec la version minimale.',
        'Les serveurs de langage et débogueurs que Baku télécharge lui-même sont listés à part.',
      ],
    },
    {
      type: 'tip',
      text: 'Rust et C/C++ sont listés à part : rust-analyzer, clangd, cargo et CMake servent aux projets [Rust et C/C++](#native).',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Prerequisites',
  summary:
    'Check and install the tools Baku and the projects need: .NET, Node.js, npm, pnpm, Yarn, Git, Docker, dotnet-ef, Arduino CLI, IIS Express.',
  keywords:
    'prerequisites tools install check dotnet sdk node npm pnpm yarn git docker dotnet-ef arduino iis express wsl winget homebrew apt rust cargo cmake c++ version',
  blocks: [
    {
      type: 'p',
      text: '**Settings › Prerequisites** ({key:settings}) lists the tools with their version and place; those the open workspace uses come first, marked **needed by this project**.',
    },
    {
      type: 'list',
      items: [
        '**Install** or **Update** runs the system’s command in the Output panel (winget, Homebrew, npm, `dotnet tool`).',
        'A command that needs administrator rights (apt, `wsl --install`) is copied, to paste in a terminal.',
        'A version too old is marked with the minimum version.',
        'The language servers and debuggers Baku downloads itself are listed apart.',
      ],
    },
    {
      type: 'tip',
      text: 'Rust and C/C++ are listed apart: rust-analyzer, clangd, cargo and CMake serve the [Rust and C/C++](#native) projects.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Preduslovi',
  summary:
    'Provera i instalacija alata potrebnih Baku-u i projektima: .NET, Node.js, npm, pnpm, Yarn, Git, Docker, dotnet-ef, Arduino CLI, IIS Express.',
  keywords:
    'preduslovi alati instaliraj proveri dotnet sdk node npm pnpm yarn git docker dotnet-ef arduino iis express wsl winget homebrew apt rust cargo cmake c++ verzija',
  blocks: [
    {
      type: 'p',
      text: '**Podešavanja › Preduslovi** ({key:settings}) navodi alate sa verzijom i lokacijom; prvi su oni koje koristi otvoreni radni prostor, označeni sa **potrebno ovom projektu**.',
    },
    {
      type: 'list',
      items: [
        '**Instaliraj** ili **Ažuriraj** pokreće komandu sistema u Izlazu (winget, Homebrew, npm, `dotnet tool`).',
        'Komanda kojoj trebaju administratorska prava (apt, `wsl --install`) se kopira, za lepljenje u terminal.',
        'Previše stara verzija je označena sa minimalnom verzijom.',
        'Jezički serveri i debageri koje Baku sam preuzima navedeni su posebno.',
      ],
    },
    {
      type: 'tip',
      text: 'Rust i C/C++ su navedeni posebno: rust-analyzer, clangd, cargo i CMake služe [Rust i C/C++](#native) projektima.',
    },
  ],
};
