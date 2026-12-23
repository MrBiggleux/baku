# Changelog (srpski)

<!--
  Serbian (Latin) translation of CHANGELOG.md (written by release-please from the English
  commits): same versions, same sections and the same items in the same order (checked by
  src/lib/releaseNotes.test.ts). A version not translated yet is shown in English. Add each new
  version here and in fr.md when a release is prepared; never edit CHANGELOG.md by hand.
  `npm run changelog:translations -- --write` adds the skeleton of each version not translated
  yet (headings, English items in comments to replace by their translation).

  Form: a level 2 heading with the version alone (no link, no date: the date comes from
  CHANGELOG.md), level 3 headings starting with the emoji of the English section, then the items
  as a list, the scope in bold followed by ": ".
-->

## 0.3.0

### ✨ Novo

- **otklanjanje grešaka:** pravljenje razvojnog HTTPS sertifikata pre pokretanja
- **ažuriranja:** traženje ažuriranja među verzijama objavljenim na GitHub-u

## 0.2.0

### ✨ Novo

- Podrška za .NET Framework, profiler, pomoć u editoru i pomoć pri prelasku sa drugog IDE-a
- **O programu:** prikaz licenci i komponenti
- **AI:** objašnjenje Izlaza pomoću AI
- **AI:** objašnjenje Izlaza pomoću AI
- **Arduino:** pomoć pri pisanju koda, upravljač bibliotekama i primeri za skečeve (E-M3)
- **Aspire:** panel Aspire sa resursima AppHost-a, kontrolnom tablom i povezivanjem programa za otklanjanje grešaka
- Baku IDE, integracija grane u main
- **ploče:** panel upravljača pločama, dodatne adrese upravljača, „Novi fajl › Arduino skeč“ (E-M1, #83)
- **izgradnja:** konfiguracija na traci sa alatkama, zavisnosti projekata, bez ponovne izgradnje posle izgradnje rešenja
- **otklanjanje grešaka:** skupovi argumenata početnog projekta, zapamćena konfiguracija rešenja
- **otklanjanje grešaka:** tačke prekida u dekompilovanom kodu; nepodržani procesi označeni u profileru
- **otklanjanje grešaka:** otklanjanje grešaka u skečevima na pločama Cortex-M / RISC-V pomoću probe-rs
- **otklanjanje grešaka:** okviri steka bez izvora otvaraju svoju dekompilovanu metodu
- **otklanjanje grešaka:** meni za pokretanje, brza provera ažurnosti, profiler nad pokrenutim programom
- **dekompilacija:** istraživač sklopova sa dekompilacijom u C# i IL
- **dekompilacija:** pretraga članova, čuvanje kao projekat, reference za .NET Framework
- **alati:** alati za programere: JSON, XML, poređenje, heš, GUID i boje
- **.NET:** potpuna svojstva projekta, kartica Potpisivanje i opsezi po platformi
- **.NET:** upravljač konfiguracijama i platformama rešenja
- **.NET:** odeljci za otklanjanje grešaka i Web u svojstvima projekta
- lakši prelazak sa VS Code-a, Ridera i Visual Studija
- **editor:** ključevi konfiguracije i verzije NuGet i npm paketa
- **editor:** stringovi za povezivanje, cron, formati, ključevi prevoda i vrednosti pri prelasku mišem
- **editor:** pomoć za regularne izraze u C#-u, TypeScript-u i HTML-u
- **istraživač:** dodavanje postojećih fajlova, foldera i projekata, i svojstva fajlova
- **istraživač:** otvaranje foldera iz istraživača, i samo foldera rešenja
- kolona Git blame, Git meni i code lens oznake istraživača, raspored pregleda referenci
- scratch fajlovi kao u LINQPad-u, pregled komponenti, upravljač npm paketima i preduslovi
- **nativno:** podrška za Rust i C/C++ uz rust-analyzer, clangd i zadatke za cargo i CMake
- **.NET Framework:** provere tokom kucanja, stariji testovi, veb-sajtovi i T4 u rešenjima za .NET Framework
- **.NET Framework:** dijagnostika, izričito vraćanje paketa, velika rešenja i IIS Express veb-sajtovi
- beleške, poređenje fajlova i mreža grupa editora
- npm paketi u prozoru upravljača NuGet paketima, podrška za Sass i Less
- **pregled:** pregled Blazor komponenti (.razor) uživo
- **profiler:** .NET profiler sa brojačima uživo, plamenim grafikonom procesora, snimcima hipa i AI analizom
- **profiler:** CPU profili Node programa i stranica
- **profiler:** opterećenje GPU-a, koliko svaki sistem dozvoljava
- **profiler:** „pokrenuto pre …“ se redovno osvežava
- **profiler:** memorija i vreme pokretanja svakog procesa
- **profiler:** zahtevi .NET Framework aplikacija preko OpenTelemetry-ja
- **profiler:** prikaz Zahtevi za ASP.NET Core, po uzoru na Stackify Prefix
- **profiler:** pokretanje i profilisanje početnog projekta
- **profiler:** meteri iz System.Diagnostics.Metrics
- nedavni radni prostori u meniju Dock-a na macOS-u
- nedavni radni prostori na Windows listi prečica (Jump List)
- **godišnja doba:** teme „Godišnja doba“ koje prate praznike i godišnja doba
- **bezbednost:** pitanje pre izvršavanja koda iz foldera (ograničeni režim)
- **serijski port:** serijski monitor, ploter i USB uređaji (E-M2), zatvara #84
- **T4:** T4 tekstualni šabloni: isticanje sintakse, pomoć pri pisanju i generisanje
- grupe kartica i putanje, Git oko editora, nazivi radnih prostora
- struktura tekstualnih fajlova, francuski tekstovi učitani po potrebi i ispravka podeljenog rasporeda
- **WF3:** pomoćnik za migraciju sa Windows Workflow Foundation 3, vodiči i savetnik za obrasce

### 🐛 Ispravke

- **AI:** npm, NuGet, Azure, GitLab, Stripe i Slack tajne maskirane pre AI zahteva
- **izgradnja:** otklanjanje grešaka i pokretanje koriste konfiguraciju izabranu na traci sa alatkama
- **otklanjanje grešaka:** netcoredbg dobija Windows putanje u uobičajenom obliku, i prikazan je razlog neuspelog pokretanja
- **zavisnosti:** ažurirane biblioteke sa poznatim ranjivostima
- **.NET:** zavisnosti test projekata i T4 alat koji nije pronađen
- **editor:** nazivi parametara na svakom argumentu, i code lens oznake za reference
- **EF:** konteksti se traže u sklopu izgrađenom pored početnog projekta
- **.NET Framework:** projekti u SDK stilu koje gradi MSBuild iz Visual Studija pronalaze .NET SDK
- **dodaci:** provera argumenata programa i oznaka onih koji imaju pun pristup
- **bezbednost:** zatvorena curenja pronađena bezbednosnom proverom
- **serijski port:** isključen port se na Windows-u prijavljuje kao nepronađen
- **teme:** čitljiva dugmad uz svaku prilagođenu boju isticanja, u mirovanju i pri prelasku mišem
- **teme:** čitljiv tekst na dugmadima za isticanje i greške u svetlim temama
- **teme:** čitljiv tekst na glavnim dugmadima u svetlim temama
- **ažuriranja:** instaliraju se samo potpisana ažuriranja

### ⚡ Performanse

- 31 % manje JavaScript-a pri pokretanju, uz budžet koji to čuva
- **WF3:** WF3 skladište i njegove biblioteke se više ne učitavaju pri pokretanju

### ♻️ Restrukturiranje

- **prevodi:** engleski kao referentni jezik, skeleti za prevod beleški o izdanju

### 📚 Dokumentacija

- **snimci ekrana:** dodati snimci ranijih funkcija grane

### 📦 Build i zavisnosti

- promena licence sa MIT na GPL-3.0-or-later
- MIT licenca, CI za pull request-ove i izdanja izgrađena na GitHub Actions
