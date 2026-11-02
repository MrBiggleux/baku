import type { Messages } from '../../index';

export const explorer: Messages['explorer'] = {
  empty: 'Nema radnog prostora u ovoj kartici.',
  solution: 'Rešenje',
  files: 'Fajlovi',
  showIgnored: 'Prikaži fajlove koje Git ignoriše',
  hideIgnored: 'Sakrij fajlove koje Git ignoriše',
  collapseAll: 'Skupi sve',
  sortByName: 'Sortiraj po imenu',
  sortedByName:
    'Sortirano po imenu (fascikle, pa projekti, pa stavke). Klik: redosled iz fajla rešenja.',
  sortedAsFile: 'Redosled iz fajla rešenja. Klik: sortiraj po imenu.',
  refresh: 'Osveži',
  watchFailed: 'Praćenje datoteka nije dostupno: osvežite Pregledač ručno.',
  dependencies: {
    dependencies: 'Zavisnosti',
    frameworks: 'Frejmvorci',
    packages: 'Paketi',
    projects: 'Projekti',
    unavailable: 'MSBuild evaluacija nije dostupna',
  },
  dotnet: {
    msbuild: 'MSBuild {version}',
    sdk: '.NET SDK {version}',
    missing: '.NET SDK nije pronađen',
    evaluating: 'MSBuild evaluacija…',
    msbuildTip: 'MSBuild {version} iz .NET SDK-a {sdk}\n{path}',
    sdkTip:
      'Instalirani .NET SDK-ovi: {sdks}\nMSBuild evaluira projekte pri prvom otvaranju rešenja.',
    missingTip:
      'Instalirajte .NET 8 SDK ili noviji (dot.net). Pregledač ostaje dostupan, bez MSBuild evaluacije (frejmvorci, paketi, reference).',
  },
};
