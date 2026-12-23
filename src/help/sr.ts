import type { HelpContent } from './types';
import { sr as ai } from './ai';
import { sr as groups } from './editorGroups';
import { sr as integrations } from './integrations';
import { sr as git } from './gitsune';
import { sr as logs } from './logs';
import { sr as logSources } from './logSources';
import { sr as resources } from './resources';
import { sr as patterns } from './patterns';
import { sr as notifications } from './notifications';
import { sr as outline } from './outline';
import { sr as decompiled } from './decompiled';
import { sr as languages } from './languages';
import { sr as coverage } from './coverage';
import { sr as ef } from './ef';
import { sr as boards } from './boards';
import { sr as serial } from './serial';
import { sr as migrate } from './migrate';
import { sr as aspire } from './aspire';
import { sr as scratch } from './scratch';
import { sr as notes } from './notes';
import { sr as stack } from './stack';
import { sr as devtools } from './devtools';
import { sr as npm } from './npm';
import { sr as trust } from './trust';
import { sr as styles } from './styles';
import { sr as native } from './native';
import { sr as t4 } from './t4';
import { sr as profiler } from './profiler';
import { sr as legacy } from './legacy';
import { sr as preview } from './preview';
import { sr as prerequisites } from './prerequisites';
import { sr as whitespace } from './whitespace';
import { sr as wf3 } from './wf3';

/** Example of `.baku/launch.json` (debug topic; the same in every language). */
const LAUNCH_EXAMPLE = `{
  "version": 1,
  "configurations": [
    { "name": "API", "type": "dotnet", "project": "src/Shop.Api/Shop.Api.csproj", "profile": "https" },
    { "name": "ng serve", "type": "node", "npmScript": "start", "cwd": "web" },
    { "name": "Chrome", "type": "chrome", "url": "http://localhost:4200", "webRoot": "web" }
  ],
  "compounds": [{ "name": "API + web", "configurations": ["API", "ng serve", "Chrome"] }]
}`;

/** Help in Serbian, Latin script (same topics and same blocks as fr.ts, the reference). */

export const sr: HelpContent = {
  gestures: [
    ['Zatvaranje kartice radnog prostora', 'srednji klik, ili Del na kartici'],
    ['Prelazak sa kartice na karticu (radni prostori, paneli)', 'strelice levo i desno'],
    ['Meni kartice ili panela', 'desni klik, taster Meni ili Shift+F10'],
    ['Promena veličine oblasti ili grupe panela', 'prevlačenje ručice, ili njene strelice'],
    ['Početna veličina oblasti', 'dvoklik na ručicu'],
    ['Zatvaranje prozora, menija ili palete', 'Esc'],
  ],
  topics: {
    start: {
      title: 'Prvi koraci',
      summary: 'Otvaranje fascikle, rešenja ili projekta, i snalaženje na početnoj stranici.',
      keywords:
        'otvori otvaranje fascikla rešenje sln slnx csproj projekat početna nedavno pokretanje demo statusna traka lista za skok traka zadataka jump list dock macos',
      blocks: [
        {
          type: 'p',
          text: 'Baku je besplatno, brzo i lokalno razvojno okruženje za **.NET** i **veb**. Sve ostaje na vašem računaru: radni prostori, podešavanja i raspored panela.',
        },
        { type: 'h', text: 'Otvaranje radnog prostora' },
        {
          type: 'steps',
          items: [
            'Kliknite na **Otvori fasciklu** da biste radili na bilo kojoj fascikli, ili na **Otvori rešenje ili projekat** da biste izabrali fajl `.sln`, `.slnx` ili `.csproj`. Oba dugmeta su na početnoj stranici, na naslovnoj traci i u istraživaču prazne kartice. Fascikla odgovara aplikaciji koja je samo front-end (Angular, React…): nijedno rešenje se ne evaluira.',
            'Otvoreno rešenje može da se otvori i kao obična fascikla: **Otvori samo fasciklu (bez rešenja)**, u meniju rešenja u istraživaču ili u paleti. Obrnuto, u fascikli, **Otvori kao radni prostor** (meni fajla `.sln`, `.slnx` ili `.csproj`) otvara to rešenje ili projekat.',
            'Radni prostor se otvara u sopstvenoj [kartici](#tabs): u sredini se prikazuju njegovo ime, putanja i korisne prečice.',
            '**Statusna traka**, na dnu, prikazuje vrstu radnog prostora (fascikla, rešenje, projekat), njegovo ime, broj projekata i konfiguraciju builda.',
          ],
        },
        { type: 'h', text: 'Početna stranica' },
        {
          type: 'list',
          items: [
            'Prikazuje se u praznoj kartici: pri prvom pokretanju, ili posle {key:newWorkspaceTab}.',
            '**Nedavno**: poslednji otvoreni radni prostori, sa putanjom i datumom otvaranja. Klik ponovo otvara jedan od njih; krstić ga uklanja sa liste (ništa se ne briše sa diska).',
            'Na Windowsu su isti radni prostori na **listi za skok** (desni klik na dugme Baku na traci zadataka ili na njegovu stavku u meniju Start), pod **Nedavni radni prostori**: klik ga otvara u Baku, u novoj kartici ako je već pokrenut. **Ukloni sa ove liste** ga uklanja i sa početne stranice.',
            'Na macOS-u su u meniju Baku na **Docku** (desni klik na njegovu ikonu, ili dugi klik): klik ga otvara u Baku. Njihov broj prati broj nedavnih stavki podešen u macOS-u (Sistemska podešavanja › Radna površina i Dock), podrazumevano 10.',
            'Instalirana verzija je navedena ispod imena Baku; novine su u [beleškama o izdanju](#releases).',
          ],
        },
        { type: 'h', text: 'Demo režim' },
        {
          type: 'p',
          text: 'Pokrenut u pregledaču umesto kao aplikacija, Baku radi u **demo režimu**: radni prostori su simulirani (Contoso.Shop, Fabrikam.Logging…), a dugmad za otvaranje su onemogućena. Otvorite radni prostor sa liste **Nedavno** da biste upoznali interfejs.',
        },
        {
          type: 'tip',
          text: 'Otvorite fajl iz [Pregledača](#explorer) da biste ga uređivali u sredini prozora, sa [jezičkim serverima](#intelligence) za C# i TypeScript. Sve radnje su i u [paleti komandi](#commands) ({key:commandPalette}).',
        },
      ],
    },
    tabs: {
      title: 'Kartice radnih prostora',
      summary: 'Jedna kartica po radnom prostoru, na vrhu prozora, ponovo otvorene pri pokretanju.',
      keywords:
        'kartica kartice nova zatvori sledeća prethodna redosled prevlačenje srednji klik vraćanje pokretanje rešenje preimenuj ime alias',
      blocks: [
        {
          type: 'p',
          text: 'Svaki radni prostor (fascikla, rešenje ili projekat) ima svoju **karticu** na naslovnoj traci, kao projekti u Rideru. Otvaranje radnog prostora koji je već otvoren samo vraća njegovu karticu: nikad dve kartice za isto rešenje.',
        },
        { type: 'h', text: 'Otvaranje i zatvaranje' },
        {
          type: 'list',
          items: [
            '**Nova kartica**: dugme **+** desno od kartica, ili {key:newWorkspaceTab}. Prikazuje [početnu stranicu](#start); radni prostor koji tu otvorite zauzima njeno mesto.',
            '**Zatvaranje**: krstić na kartici, **srednji klik**, ili {key:closeWorkspaceTab} za aktivnu karticu. Zatvaranje poslednje kartice ostavlja početnu stranicu.',
            '**Desni klik** na karticu: nova kartica, preimenuj, zatvori ovu karticu, zatvori ostale.',
            '**Sledeća kartica**: {key:nextWorkspaceTab}; **prethodna**: {key:previousWorkspaceTab}.',
          ],
        },
        { type: 'h', text: 'Promena redosleda' },
        {
          type: 'p',
          text: '**Prevucite** karticu ulevo ili udesno: oznaka pokazuje gde će biti spuštena.',
        },
        { type: 'h', text: 'Preimenovanje' },
        {
          type: 'list',
          items: [
            '**Dvostruki klik** na karticu, **F2** kada je u fokusu, **Preimenuj radni prostor…** iz njenog menija ili palete: ime se menja na licu mesta, **Enter** potvrđuje, **Escape** otkazuje. Ovo ime postoji samo u Baku-u (kartica, početna stranica, statusna traka): ništa se ne menja na disku, a opis kartice podseća na izvorno ime.',
            '**Vrati ime** (meni kartice), ili prazno ime, vraća radnom prostoru njegovo ime.',
            'Za preimenovanje samog `.sln` ili `.slnx` fajla: **Preimenuj rešenje…** ({key:renameFile}) na rešenju, u [istraživaču](#explorer).',
          ],
        },
        { type: 'h', text: 'Tastaturom' },
        {
          type: 'list',
          items: [
            '**Strelice levo i desno** prelaze sa kartice na karticu kada je jedna od njih u fokusu.',
            '**Del** zatvara karticu u fokusu; **taster Meni** ili **Shift+F10** otvara njen meni.',
          ],
        },
        {
          type: 'tip',
          text: 'Otvorene kartice se **ponovo otvaraju pri pokretanju**, istim redosledom i sa istom aktivnom karticom; svaki radni prostor se ponovo čita da bi se uzeli u obzir fajlovi izmenjeni u međuvremenu.',
        },
        { type: 'h', text: 'Jedan radni prostor odjednom' },
        {
          type: 'p',
          text: 'Više volite prozor sa jednim radnim prostorom? **Podešavanja › Opšte › Kartice radnih prostora** ({key:settings}): kada je isključeno, otvaranje rešenja zamenjuje ono u tekućoj kartici, a ostale kartice se zatvaraju.',
        },
      ],
    },
    explorer: {
      title: 'Pregledač',
      summary: 'Rešenje i njegovi projekti, ili fajlovi fascikle, sa ikonom za svaku vrstu fajla.',
      keywords:
        'priključi priključena fascikla odvoji rider front-end pregledač rešenje projekat fajlovi fascikla ikone stablo ignorisani git bin obj node_modules zavisnosti paketi nuget frejmvorci reference msbuild sdk disk izmenjen ponovo učitaj praćenje novi fajl šablon klasa interfejs komponenta angular preimenuj obriši kanta iseci kopiraj nalepi premesti prevuci terminal putanja prikaži',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Pregledač** prikazuje radni prostor aktivne kartice. Svaka kartica čuva svoje stablo (otvorene fascikle, izbor).',
        },
        {
          type: 'p',
          text: '**Povezane datoteke su ugnežđene** ispod svoje glavne datoteke, kao u Visual Studiju i Rideru: `Designer.cs` i kulture ispod `.resx`, `appsettings.*.json` ispod `appsettings.json`, `.xaml.cs`, `.razor.css`, `.min.js`, Angular datoteke ispod svoje komponente, datoteke zaključavanja ispod `package.json`… Važe i `DependentUpon` projekata i Visual Studio datoteke `.filenesting.json` (rešenje, pa projekat). **→** rasklapa datoteku sa ugnežđenim datotekama, klik je otvara; dugme za ugnežđivanje na traci (ili Podešavanja) prikazuje sve ravno. Preimenovanje, premeštanje ili brisanje datoteke nudi isto i za njene ugnežđene datoteke.',
        },
        {
          type: 'p',
          text: 'Pregledač prati disk: ono što drugi program napravi, preimenuje ili obriše odmah se pojavljuje, otvorena datoteka izmenjena negde drugde se ponovo učitava, a ako ste je izmenili, uređivač pita koju verziju da zadrži.',
        },
        {
          type: 'p',
          text: 'U prikazu **Rešenje** stavke su sortirane po imenu: fascikle rešenja, pa projekti, pa stavke rešenja. Dugme **A→Z** na traci pregledača vraća redosled iz fajla `.sln`.',
        },
        { type: 'h', text: 'Dva prikaza' },
        {
          type: 'list',
          items: [
            '**Rešenje**: rešenje, njegove fascikle rešenja i projekti, kao u Rideru ili Visual Studiju. Otvoren projekat prikazuje fajlove svoje fascikle.',
            '**Fajlovi**: fascikla onakva kakva je na disku. Fascikla otvorena samostalno (bez rešenja) uvek se ovako prikazuje.',
          ],
        },
        { type: 'h', text: 'Zavisnosti (MSBuild)' },
        {
          type: 'p',
          text: 'Projekti se prikazuju odmah; trenutak kasnije MSBuild (iz instaliranog **.NET SDK-a**) ih evaluira u pozadini. Svaki prošireni C#, F# ili Visual Basic projekat tada prikazuje čvor **Zavisnosti**: njegove **frejmvorke**, NuGet **pakete** sa verzijama (uključujući one iz `Directory.Packages.props`) **projekte** koje referencira i njegove **asemblije** (`.dll` fajlove i COM reference klasičnih projekata). Ciljni frejmvork se diskretno prikazuje i posle imena projekta.',
        },
        {
          type: 'tip',
          text: 'Statusna traka prikazuje verziju MSBuild-a koja se koristi. Bez .NET SDK-a (verzija 8 ili novija) prikazuje „.NET SDK nije pronađen”: pregledač ostaje upotrebljiv, bez zavisnosti. Rezultati se čuvaju u kešu i ponovo računaju kada se promeni fajl projekta ili `Directory.Build.props`.',
        },
        { type: 'h', text: 'Ignorisani fajlovi' },
        {
          type: 'p',
          text: 'Ono što `.gitignore` isključuje (`bin`, `obj`, `node_modules`…) je skriveno. Dugme u obliku oka ga prikazuje, posivljeno.',
        },
        { type: 'h', text: 'Priključene fascikle' },
        {
          type: 'p',
          text: 'Kao „Attach Existing Folder” u Rider-u, priključite rešenju fasciklu koja nije njegov deo, na primer Angular ili React front-end `UI` pored API-ja: desni klik na rešenje, **Priključi fasciklu…** (i u paleti komandi, {key:commandPalette}). Fascikla može biti bilo gde na disku.',
        },
        {
          type: 'list',
          items: [
            'Svaka priključena fascikla je **koren** istraživača, sa sopstvenom ikonom, redosledom priključivanja: pored rešenja u prikazu **Rešenje**, pored fascikle radnog prostora u prikazu **Fajlovi**. Svaka čuva svoje proširene fascikle, a otkrivanje nekog njenog fajla je proširuje.',
            'Sve tamo radi kao i drugde: otvaranje i čuvanje fajlova (opis kartice daje ime fascikle), praćenje diska, [pretraga](#search) (rezultati posle onih iz radnog prostora, ili ograničena na fasciklu sa **Pretraži fasciklu**), npm skripte njenih `package.json` fajlova u [zadacima](#tasks), **Otvori u terminalu**, linkovi pregleda Markdown-a.',
            '**Preimenuj oznaku** ({key:renameFile}) menja prikazano ime, ne ime fascikle; **Odvoji fasciklu** je uklanja iz radnog prostora bez brisanja bilo čega sa diska.',
          ],
        },
        {
          type: 'tip',
          text: 'Baku čuva priključene fascikle u sopstvenim podacima, po rešenju: vraćaju se pri sledećem otvaranju, a vaš `.sln` ili `.csproj` se ne menja.',
        },
        { type: 'h', text: 'Tastaturom' },
        {
          type: 'list',
          items: [
            '**Strelice gore i dole**: prethodna ili sledeća stavka; **Home** i **End**: prva i poslednja.',
            '**Strelica desno** otvara fasciklu ili projekat, **strelica levo** ga zatvara ili ide na roditelja; **Enter** otvara ili zatvara.',
          ],
        },
        { type: 'h', text: 'Desni klik: napravi, preimenuj, premesti' },
        {
          type: 'p',
          text: '**Desni klik** na red (ili taster **Menu**, ili **Shift+F10**) otvara njegove radnje, prema tome šta je: rešenje, projekat, fascikla, fajl ili zavisnost. Desni klik na **prazan prostor** ispod redova (ili **Shift+F10** kada nijedan red nije izabran: **Escape** uklanja izbor) otvara meni prikaza. Prikaz **Rešenje**: **Dodaj** (novi projekat, postojeći projekti, fajlovi ili fascikla, fascikla rešenja), **Priključi fasciklu…**, **Otvori u prikazu Fajlovi**, **Skupi sve**, redosled sortiranja, **Osveži**. Prikaz **Fajlovi**: **Novi fajl…**, **Nova fascikla**, **Dodaj postojeće**, **Nalepi** u koren, **Priključi fasciklu…**, **Osveži**.',
        },
        {
          type: 'list',
          items: [
            '**Novi fajl…**: ime i šablon: C# klasa, interfejs, record, enumeracija ili struktura (imenski prostor projekta i fascikle, na nivou fajla od C# 10), Razor prikaz, TypeScript fajl, samostalna Angular komponenta (njena fascikla sa `.ts`, `.html` i stilskim listom iz angular.json: CSS, SCSS, Sass ili Less, [Sass i Less](#styles)), JSON, Markdown ili prazan fajl. Otvara se u editoru.',
            '**Nova fascikla**, zatim otkucajte njeno ime.',
            '**Dodaj postojeće**, na projektu ili fascikli: **Fajlovi…** ili **Fascikla…** izabrani bilo gde na disku i kopirani tu. Klasičan projekat (bez SDK-a), koji navodi svaki svoj fajl, dobija i njih; repozitorijum, paketi i izlazi kopirane fascikle (`.git`, `node_modules`, `bin` i `obj` projekta) se izostavljaju.',
            '**Svojstva** ({key:itemProperties}), na fajlu .NET projekta: njegova [radnja pri izgradnji](#projects), kopiranje u izlaznu fasciklu, ime ugrađenog resursa.',
            '**Preimenuj** ({key:renameFile}) na licu mesta: **Enter** potvrđuje, **Escape** otkazuje; ime koje sistem odbija ili koje je zauzeto je označeno. Preimenovanje C# fajla još ne preimenuje njegovu klasu.',
            'Na rešenju, **Preimenuj rešenje…** ({key:renameFile}) preimenuje `.sln` ili `.slnx` (ekstenzija ostaje) i ponovo ga otvara u istoj kartici; fajlovi ugnežđeni ispod njega prate ga ako se složite.',
            '**Uredi kao tekst**, na rešenju ili projektu, otvara njegov `.sln`, `.slnx` ili `.csproj` u editoru: čuvanje ponovo čita rešenje i ponovo procenjuje projekat.',
            '**Obriši** ({key:deleteFile}) premešta u sistemsku kantu za otpatke, posle potvrde. Ako nije dostupna, Baku nudi trajno brisanje, uz drugo upozorenje.',
            '**Iseci** ({key:cutFile}), **Kopiraj** ({key:copyFile}), **Nalepi** ({key:pasteFile}) u fasciklu: zauzeto ime postaje `Order (2).cs`.',
            '**Otvori u terminalu**, **Pretraži fasciklu** ([pretraga](#search) ograničena na tu fasciklu), **Prikaži** u File Explorer-u, Finder-u ili menadžeru fajlova, **Kopiraj putanju** i **Kopiraj relativnu putanju**.',
          ],
        },
        {
          type: 'p',
          text: 'U prikazu **Fajlovi**, prevucite fajl ili fasciklu na drugu fasciklu da biste ih premestili (na prazan prostor: u koren). Premeštanje fascikle traži potvrdu; **Escape** otkazuje prevlačenje.',
        },
        {
          type: 'tip',
          text: 'Projekat nudi i Build, Rebuild i Clean; njegova Svojstva stižu sa verzijom 1.',
        },
      ],
    },
    search: {
      title: 'Pretraga u fajlovima',
      summary: 'Pronađite tekst ili regularni izraz u svim fajlovima radnog prostora.',
      keywords:
        'pretraga traži pronađi fajlovi tekst regex regularni izraz velika mala slova cela reč uključi isključi glob ignorisani',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Pretraga** ({key:findInFiles}) pretražuje fajlove radnog prostora aktivne kartice, paralelno i van interfejsa: rezultati stižu čim se pronađu, grupisani po fajlu. Svaka kartica čuva svoju pretragu.',
        },
        { type: 'h', text: 'Pretraga' },
        {
          type: 'list',
          items: [
            '{key:findInFiles} prikazuje panel i stavlja kursor u polje; pretraga počinje čim prestanete da kucate, **Enter** je odmah ponavlja.',
            'Tri dugmeta u polju: **Razlikuj velika i mala slova**, **Cela reč** i **Regularni izraz** (Rust sintaksa, kao ripgrep).',
            'Rezime daje broj rezultata i fajlova. Preko 20.000 rezultata pretraga se zaustavlja: suzite je.',
            'Kvadrat zaustavlja dugu pretragu (ili **Esc** u polju); krstić briše pretragu.',
          ],
        },
        { type: 'h', text: 'Fajlovi koje treba uključiti ili isključiti' },
        {
          type: 'list',
          items: [
            'Dugme filtera prikazuje dva polja: obrasci odvojeni zarezima, u sintaksi `.gitignore` (`*.cs`, `src/**`, `tests/`).',
            'Ono što `.gitignore` isključuje (`bin`, `obj`, `node_modules`…) se preskače; dugme sa okom ga dodaje pretrazi. Binarni fajlovi i fajlovi veći od 4 MB se uvek izostavljaju.',
          ],
        },
        { type: 'h', text: 'Tastaturom' },
        {
          type: 'list',
          items: [
            '**Strelica nadole** iz polja prelazi na rezultate; **strelice gore i dole**, **Home** i **End** se kreću kroz njih.',
            '**Strelica desno** širi fajl, **strelica levo** ga skuplja ili se vraća na fajl; **Enter** otvara rezultat.',
          ],
        },
        { type: 'h', text: 'Zamena u fajlovima' },
        {
          type: 'list',
          items: [
            '{key:replaceInFiles}, ili strelica levo od polja, prikazuje polje **Zameni**; **Enter** ili dugme **Zameni sve…** otvara pregled.',
            'Sa regularnim izrazom, `$1`, `$2`… vraćaju grupe, `$0` ceo pronađeni tekst, `\\n` pravi novi red (onaj iz fajla).',
            'Pregled prikazuje svaku zamenu, fajl po fajl: isključite fajl ili jednu pojavu da je ostavite.',
            'Otvoreni fajlovi se menjaju u editoru (mogu se poništiti, treba ih sačuvati); ostali se upisuju na disk u svom kodiranju i svojim krajevima redova, osim ako su se promenili posle pregleda.',
          ],
        },
        {
          type: 'tip',
          text: '**Poništi** u obaveštenju, ili **Poništi poslednju zamenu u fajlovima** u paleti, vraća celu zamenu, dok god se fajlovi u međuvremenu nisu promenili.',
        },
      ],
    },
    projects: {
      title: 'Projekti i rešenje',
      summary:
        'Svojstva projekta (kao u Rideru) i izmena rešenja: projekti, fascikle rešenja, stavke.',
      keywords:
        'svojstva fajla radnja pri izgradnji ugrađeni resurs embeddedresource content kopiranje izlazna fascikla prilagođena alatka logicalname getmanifestresourcestream postojeća fascikla svojstva projekat csproj msbuild directory.build.props targetframework višestruko ciljanje nullable langversion defineconstants konfiguracija debug release paket nuget verzija reference referenca dll asemblij hintpath com ciklus rešenje sln slnx fascikla rešenja novi projekat dotnet new šablon dodaj ukloni premesti prevuci pretvori migriraj',
      blocks: [
        {
          type: 'p',
          text: 'Desni klik na C#, F# ili Visual Basic projekat u prikazu **Rešenje**, **Svojstva** (i „Projekat: svojstva…“ u paleti, {key:commandPalette}): otvara se prozor svojstava projekta, kao u Rideru.',
        },
        { type: 'h', text: 'Svojstva projekta' },
        {
          type: 'list',
          items: [
            '**Aplikacija**: ime asemblija, korenski imenski prostor, tip izlaza, početni objekat, ikona, manifest, WPF i Windows Forms; informacije o sklopu (kompanija, proizvod, autorska prava, verzije asemblija, fajla i informativna, neutralni jezik).',
            '**Bildovanje**: ciljni frejmvorci (više njih: višestruko ciljanje), konfiguracije, nullable referentni tipovi, implicitni using-i, verzija jezika, platforme, ciljna platforma, prednost 32 bita, unsafe kod, provera prekoračenja, simboli prevođenja, optimizacija, determinističko bildovanje; **Upozorenja i greške** (nivo, upozorenja kao greške ili potisnuta); **Izlaz i simboli** (fascikle, XML dokumentacija, simboli za debagovanje); **Analiza koda** (.NET analizatori, nivo, stil koda pri bildovanju).',
            '**Paket**: identifikator, verzija, naslov, autori, opis, beleške o izdanju, oznake, adresa projekta, ikona, README, licenca (izraz ili fajl), repozitorijum, pravljenje paketa i simbola pri bildovanju.',
            '**Potpisivanje**: potpisivanje asemblija ključem jakog imena (`.snk`), odloženo ili javno potpisivanje; **Novi ključ…** pravi par RSA ključeva pored projekta i bira ga.',
            '**Debagovanje** (SDK projekti): profili pokretanja iz `Properties/launchSettings.json`, oni koje Pokreni i Debaguj (F5) pokreću sa trake alata. Dodajte profil **Projekat** (kao `dotnet run`) ili **Izvršni fajl**, duplirajte ga, preimenujte ili obrišite; podesite komandu, argumente, radnu fasciklu, adrese (`ASPNETCORE_URLS`), otvaranje pregledača i promenljive okruženja. Fajl se pravi ako ne postoji; ostali ključevi se čuvaju.',
            '**Veb**: za ASP.NET Core, adresa, SSL port i autentifikacija IIS Express-a (`iisSettings` iz `launchSettings.json`); za klasičan ASP.NET projekat (MVC 5, Web Forms), IIS Express adresa (`IISUrl`, ona koju Baku služi pri pokretanju), server, SSL port, 64-bitni IIS Express i autentifikacija, upisani u fajl projekta kao što to radi Visual Studio.',
            '**Reference**: referencirani projekti (dodaj projekat rešenja, ukloni) i spisak NuGet paketa sa verzijama; **Upravljaj** otvara [NuGet menadžer](#nuget).',
          ],
        },
        {
          type: 'p',
          text: 'Svaka vrednost dolazi iz MSBuild-a (instaliranog .NET SDK-a) i kaže odakle potiče: **Fajl projekta**, uvezeni fajl kao `Directory.Build.props` (klik na oznaku ga otvara), **Podrazumevano (SDK)** ili **Nije postavljeno**. Simboli prevođenja, optimizacija, ciljna platforma, izlazna fascikla i upozorenja podešavaju se za **sve** konfiguracije ili za jednu (Debug, Release); projekat sa više platformi nudi i svaki par (`Release|x64`).',
        },
        {
          type: 'tip',
          text: 'Čuvanje upisuje vrednost tamo gde je definisana: u `Directory.Build.props` se menja za sve projekte ispod njega. Dugme **Upiši u projekat** je zadržava samo za ovaj projekat. Fajlovi zadržavaju formatiranje i komentare; menjaju se i klasični projekti (bez SDK-a, sa `packages.config`).',
        },
        { type: 'h', text: 'Reference' },
        {
          type: 'list',
          items: [
            'Desni klik na projekat, **Dodaj referencu**, ili na njegov čvor **Zavisnosti** ili jednu od njegovih grupa: **Dodaj NuGet paket…** otvara [NuGet menadžer](#nuget) na projektu, kartica Pregledaj.',
            '**Dodaj referencu na projekat…**: označite jedan ili više projekata rešenja. Projekat koji bi zatvorio kružnu zavisnost (lanac je prikazan) ili čiji ciljni frejmvorci ne odgovaraju projektu (`net48` ne može da referencira `net8.0`) ne može se označiti, uz razlog.',
            '**Dodaj referencu na asemblij ili fajl…**: `.dll` (ili `.exe`, `.winmd`) iz repozitorijuma, predložen dok kucate, ili pronađen sa **Pregledaj…**; projekat dobija `Reference` sa `HintPath` putanjom relativnom u odnosu na njega. COM reference klasičnih projekata se prikazuju i uklanjaju, ali ne dodaju.',
            '**Ukloni referencu** na referenciranom projektu ili asembliju, posle potvrde; **Ukloni** na paketu (vidi [NuGet](#nuget)).',
            'Baku upisuje fajl projekta uz očuvano formatiranje, zatim vraća pakete (panel Izlaz) i ponovo evaluira projekte. U paleti ({key:commandPalette}): „Projekat: dodaj referencu na projekat…”, „Projekat: dodaj referencu na asemblij…”.',
          ],
        },
        { type: 'h', text: 'Svojstva fajla' },
        {
          type: 'p',
          text: 'Desni klik na fajl projekta, **Svojstva** ({key:itemProperties}; i „Fajl: svojstva…“ u paleti za aktivni dokument).',
        },
        {
          type: 'list',
          items: [
            '**Radnja pri izgradnji**: `Compile`, `Content`, `EmbeddedResource`, `None`…, ili **Isključen iz projekta** (fajl ostaje na disku).',
            '**Kopiranje u izlaznu fasciklu**: nikad, ako je noviji, ili uvek.',
            '**Ime resursa**, za ugrađeni fajl: ime koje daje njegova putanja prikazano je sa kodom koji ga čita (`GetManifestResourceStream("App.Assets.logo.svg")`), spremnim za kopiranje; unesite drugo da biste ga zadali (`LogicalName`).',
            '**Prilagođena alatka** i njen imenski prostor, na primer `PublicResXFileCodeGenerator` za `.resx` fajl.',
          ],
        },
        {
          type: 'p',
          text: 'Baku upisuje najmanje redova u fajl projekta, a nijedan kada .NET SDK već daje traženu vrednost. **Uključuje ga** kaže šta uvodi fajl u projekat: njegov sopstveni red, uvezeni fajl ili SDK.',
        },
        { type: 'h', text: 'Izmena rešenja' },
        {
          type: 'list',
          items: [
            'Desni klik na rešenje ili fasciklu rešenja, **Dodaj**: **Novi projekat…** (šabloni komande `dotnet new`: biblioteka, konzola, veb API, testovi…), **Postojeći projekti…**, **Postojeća fascikla…**, **Postojeći fajlovi…**, **Nova fascikla rešenja…**.',
            '**Postojeći projekti…** i **Postojeći fajlovi…** uzimaju više njih odjednom, otkucanih uz predloge ili preko **Pregledaj**. Fajlovi dodati na samo rešenje idu u **Solution Items**, koja se pravi po potrebi: rešenje nema drugo mesto za njih.',
            '**Postojeća fascikla…** pokazuje šta fascikla sadrži: označite njene projekte i dodajte ili ne ostale fajlove. Njene podfascikle postaju fascikle rešenja (`tools/Seeder/Seeder.csproj` ide u **tools**). Ništa se ne premešta niti kopira na disku.',
            'U prozoru **Novi projekat** šabloni su grupisani (Veb, Desktop i mobilni, Testovi, Biblioteke, Oblak i ostalo); svaki ima ikonicu za svoju vrstu projekta (konzola, veb API, Blazor, xUnit, WPF, MAUI, Aspire…) i oznaku za svoj jezik (C#, F#, VB), koja prati polje **Jezik**.',
            'Fascikla rešenja se može **preimenovati** ili **ukloniti**; projekat se može **ukloniti iz rešenja**. Njegovi fajlovi ostaju na disku, osim ako je označeno polje „premesti i njegove fajlove u kantu“.',
            'Prevlačenje projekta ili fascikle rešenja na drugu fasciklu (ili na rešenje) premešta ga tamo.',
            'Rešenje `.sln` se može **pretvoriti u .slnx** (desni klik na rešenje): `.slnx` se upisuje pored njega i otvara u kartici.',
          ],
        },
        {
          type: 'p',
          text: 'Fajlove `.sln` i `.slnx` upisuje biblioteka Visual Studija i .NET SDK-a: identifikatori projekata i konfiguracije se čuvaju. Izmena napravljena van Bakua (projekat ili rešenje) se sama uzima u obzir.',
        },
        { type: 'h', text: 'Upravljač konfiguracijama' },
        {
          type: 'p',
          text: 'Birač konfiguracije u naslovnoj traci (`Debug|Any CPU`, levo od početnog projekta) završava se stavkom **Upravljač konfiguracijama…** (i u paleti): gore, aktivna konfiguracija i platforma rešenja, svaka sa **Novo**, **Preimenuj** i **Ukloni**; ispod, za svaki projekat, konfiguracija i platforma koju gradi u aktivnoj konfiguraciji rešenja, i polja **Izgradi** i **Postavi**. Svaka izmena se odmah upisuje u `.sln` ili `.slnx`.',
        },
        {
          type: 'list',
          items: [
            'Nova konfiguracija (Staging…) ili platforma (x64, x86, ARM64…) **kopira podešavanja** postojeće: izbor svakog projekta se zadržava.',
            'Uz **Napravi i u projektima**, svaki projekat je deklariše (`<Configurations>`, `<Platforms>` SDK projekta) i dobija kopiju grupa svojstava kopirane (simboli, optimizacija…); klasičan projekat dobija svoje grupe `Configuration|Platform`, sa `PlatformTarget` za platformu.',
            'Preimenovanje ili uklanjanje menja samo rešenje: konfiguracije projekata ostaju u njihovim datotekama. Poslednja konfiguracija ili platforma se ne može ukloniti.',
          ],
        },
      ],
    },
    nuget: {
      title: 'NuGet paketi',
      summary:
        'Pretraga, instalacija, ažuriranje, usklađivanje i deinstalacija NuGet paketa u jednom ili više projekata, .NET ili .NET Framework.',
      keywords:
        'nuget paket package packagereference packages.config directory.packages.props centralno upravljanje versionoverride izvor nuget.config vracanje restore azuriranje uskladivanje ranjivost zastareo pretpremijerna licenca zavisnosti frejmvork kompatibilnost azure artifacts github packages',
      blocks: [
        {
          type: 'p',
          text: 'Desni klik na soluciju, **Upravljaj NuGet paketima solucije…**, ili na projekat (ili njegov čvor **Paketi**), **Upravljaj NuGet paketima…**; takođe „NuGet: upravljaj paketima…“ u paleti ({key:commandPalette}) i dugme **Upravljaj** u odeljku Reference svojstava projekta. **Opseg** bira celu soluciju ili jedan projekat.',
        },
        {
          type: 'list',
          items: [
            '**Pretraga**: pretraga po izvorima iz `nuget.config` (svim, ili jednom), sa pretpremijernim verzijama kada je prekidač uključen.',
            '**Instalirani**: paketi projekata u opsegu, sa verzijom; oznaka ukazuje na ažuriranje, poznatu ranjivost ili zastareo paket.',
            '**Ažuriranja**: paketi koji imaju noviju verziju **upotrebljivu za okvire njihovih projekata** (novija nekompatibilna verzija se označava, nikad ne nudi), i **Ažuriraj sve**.',
            '**Usklađivanje**: isti paket u više verzija po projektima; izaberite verziju i uskladite.',
            '**Filteri** (Instalirani, Ažuriranja, Usklađivanje): dostupno ažuriranje (velika, manja, zakrpa), ranjivi (po ozbiljnosti: niska, umerena, visoka, kritična), zastareli, pred-izdanja, najnovija verzija nekompatibilna sa okvirima projekata; filteri se sabiraju i kombinuju sa tekstom pretrage.',
            '**Izvezi…**: prikazanu listu (ili sve instalirane pakete) u CSV, JSON ili Markdown, jedan red po paketu ili po projektu, sa izabranim kolonama: instalirana verzija, dostupna verzija kompatibilna sa okvirima, najnovija verzija, ažuriranje, ranjivost i ozbiljnost, bezbednosna upozorenja, zastarelost i zamena, pred-izdanje, format projekta, datoteka, izvor.',
          ],
        },
        {
          type: 'steps',
          items: [
            'Izaberite paket na listi: prikazuju se detalji (opis, autori, licenca, zavisnosti po frejmvorku, bezbednosna upozorenja, zamena za zastareo paket).',
            'Izaberite verziju, pa označite projekte: prikazuje se kompatibilnost sa njihovim frejmvorcima.',
            'Instalirajte, ažurirajte ili deinstalirajte: projekti se menjaju, a paketi se vraćaju u panelu **Izlaz**.',
          ],
        },
        { type: 'h', text: 'Zavisnosti i redosled izgradnje' },
        {
          type: 'p',
          text: '**Zavisnosti i redosled izgradnje projekata…** (meni rešenja ili projekta u istraživaču, paleta), kao u Visual Studiju: za projekat, projekti koji se grade pre njega. Njegove reference na projekte su označene i fiksne; ostala polja su zavisnosti upisane u rešenje (`ProjectDependencies` u `.sln`, `BuildDependency` u `.slnx`), koje MSBuild poštuje. Polje koje bi napravilo kružnu zavisnost je onemogućeno; kartica **Redosled izgradnje** prikazuje dobijeni redosled.',
        },
        {
          type: 'p',
          text: 'Posle **Izgradi** ili **Ponovo izgradi rešenje**, pokretanje projekta (Debaguj, Pokreni) ga ne gradi ponovo kada se ništa nije promenilo. **.NET Framework** program se pokreće bez debagera (netcoredbg debaguje samo .NET): njegov izlaz ide u panel Izlaz, bez prozora konzole.',
        },
        { type: 'h', text: 'Formati projekata' },
        {
          type: 'table',
          head: ['Format', 'Šta Baku menja'],
          rows: [
            [
              '`PackageReference` (SDK ili klasičan)',
              'Verziju reference tamo gde je upisana (projekat ili `Directory.Build.props`), inače novu referencu u projektu; vraćanje komandom `dotnet restore`.',
            ],
            [
              'Centralno upravljanje (`Directory.Packages.props`)',
              'Centralni `PackageVersion` (jedna verzija za sve projekte), ili `VersionOverride` projekta koji ga ima; projekat dobija referencu bez verzije.',
            ],
            [
              '`packages.config` (.NET Framework)',
              'Paket i njegove zavisnosti se preuzimaju u fasciklu `packages/`; ažuriraju se `packages.config`, `HintPath` reference i `build/` uvozi projekta.',
            ],
          ],
        },
        {
          type: 'tip',
          text: '`packages.config`: datoteke sadržaja, `install.ps1` skripte i transformacije `web.config` se ne primenjuju (obaveštenje to kaže). Deinstalacija paketa ostavlja njegove zavisnosti i fasciklu `packages/`.',
        },
        { type: 'h', text: 'Izvori i pristupni podaci' },
        {
          type: 'p',
          text: 'Izvori dolaze iz datoteka `nuget.config` (fascikla solucije i nadređene, zatim korisnikove i sistemske), pročitanih kao što ih čita `dotnet`. Privatni izvori (Azure Artifacts, GitHub Packages…) koriste pristupne podatke iz `nuget.config` ili instaliranih NuGet dobavljača pristupnih podataka: Baku ih ne čuva i nikad ih ne prikazuje. Pretrage čekaju kraj kucanja i pamte odgovore nekoliko minuta; **Osveži** sve ponovo čita.',
        },
      ],
    },
    retarget: {
      title: 'Promena ciljnog frameworka',
      summary:
        'Prebacite celo rešenje (ili nekoliko projekata) na drugi framework jednom operacijom: net8.0 → net10.0, net48 → net481, više ciljeva.',
      keywords:
        'ciljni framework retarget targetframework targetframeworks targetframeworkversion vise ciljeva net10.0 net9.0 net8.0 netstandard net48 net481 .net framework directory.build.props global.json sdk langversion nullable packages.config requirereinstallation nu1701 nadogradnja',
      blocks: [
        {
          type: 'p',
          text: 'Desni klik na rešenje ili projekat, **Promeni ciljni framework…**; takođe „Rešenje: promeni ciljni framework…“ u paleti ({key:commandPalette}) i veza u odeljku Gradnja [svojstava projekta](#projects). Otvoren na projektu, prozor čekira samo njega (i projekte koji dele njegovu definiciju).',
        },
        {
          type: 'steps',
          items: [
            'Izaberite **ciljni framework**: poznate frameworke i one iz instaliranih SDK-ova; prikazan je SDK koji ga pravi.',
            'Izaberite kako se primenjuje: **Ista porodica** zamenjuje net8.0 sa net10.0 i zadržava netstandard2.0, **Zameni** zadržava samo cilj, **Dodaj** pravi više ciljeva.',
            'Proverite svaki projekat: trenutni → novi frameworci, datoteka koja se menja (projekat, ili `Directory.Build.props` za sve projekte koji od njega zavise), napomene i paketi.',
            'Odčekirajte ono što ne treba menjati, pa primenite: sve se upisuje, ili ništa. Paketi se zatim vraćaju u panelu **Izlaz**, a istraživač ponovo čita projekte.',
          ],
        },
        { type: 'h', text: 'Šta Baku proverava' },
        {
          type: 'list',
          items: [
            '**Gde je framework definisan**: menja se jednom, tamo gde je upisan (formatiranje i komentari ostaju); `TargetFramework` postaje `TargetFrameworks` na istom mestu, i obratno. Izračunata ili uslovna vrednost se prijavljuje, da se promeni ručno.',
            '**NuGet paketi**: oni bez datoteka za novi framework, ili samo sa .NET Framework datotekama (upozorenje NU1701), sa najnovijom verzijom koja ih ima, za ažuriranje u istoj operaciji; paketi platforme (EF Core, Microsoft.Extensions…) mogu se uskladiti sa novom verzijom .NET-a.',
            '**SDK**: upozorenje kada nijedan instaliran SDK ne pravi cilj, ili kada `global.json` fiksira prestar SDK (Baku nudi da ga ažurira).',
            '**C#**: podrazumevana verzija C# koja se menja, fiksiran `LangVersion`, `Nullable` na frameworku bez njegovih atributa (informativno).',
          ],
        },
        {
          type: 'tip',
          text: '.NET Framework projekti bez SDK-a prelaze sa jedne verzije na drugu (`TargetFrameworkVersion`, v4.7.2 → v4.8.1); njihov `packages.config` prati, a paketi čije se datoteke menjaju označavaju se sa `requireReinstallation`, kao u Visual Studiju. Pretvaranje u SDK projekte radi prelaska na .NET je poseban korak koji ovaj alat ne radi.',
        },
      ],
    },
    editor: {
      title: 'Uređivač',
      summary: 'Kartice fajlova, pregled, isticanje, čuvanje, idi na fajl, nazad i napred.',
      keywords:
        'pretraži svuda dvaput shift idi na sve tipovi radnje tekst nedavno uređivač fajl kartica pregled zakači sačuvaj izmenjen isticanje monaco idi na fajl brzo otvaranje simbol nazad napred istorija navigacija lokalna istorija verzije vrati timeline',
      blocks: [
        {
          type: 'p',
          text: '**Klik** na fajl u [pregledaču](#explorer) otvara ga kao **pregled** (naslov u kurzivu): sledeći fajl ga zamenjuje. **Dvoklik**, **Enter** ili izmena ga zadržava otvorenim.',
        },
        {
          type: 'list',
          items: [
            '**Sačuvaj**: {key:save}; tačka na kartici označava izmenjen fajl.',
            '**Zatvori** karticu: {key:closeTab}, krstić ili srednji klik; Baku traži potvrdu za izmenjen fajl.',
            '**Desni klik** na karticu: zatvori, zatvori ostale, zatvori sve; **Kopiraj** daje ime fajla, putanju njegove fascikle, punu putanju ili relativnu putanju (i u paleti, {key:commandPalette}, za aktivni fajl).',
            'Isticanje: C#, Razor, TypeScript, JavaScript, HTML, Angular šabloni, CSS, SCSS, Sass, Less, JSON, XML (projekti), YAML, Markdown, SQL, PL/SQL, PowerShell, shell, Dockerfile, .http i .env fajlovi; jezik fajla se menja iz statusne trake ([grupe editora](#groups)).',
            'Veoma veliki fajl se otvara samo za čitanje, bez isticanja, da bi ostao brz.',
          ],
        },
        { type: 'h', text: 'Idi na fajl, na simbol, nazad i napred' },
        {
          type: 'list',
          items: [
            '**Idi na fajl**: {key:quickOpen}, pa nekoliko slova njegovog imena ili putanje, reči bilo kojim redom: ime fajla vredi više od njegovih fascikli, počeci reči i velika slova (`oc` za `OrdersController.cs`) više od slova usred reči. Fajlovi priključenih fascikli su uključeni; ono što `.gitignore` isključuje nije.',
            'U istom polju, `@` navodi **simbole otvorenog fajla**, a `#` traži **simbole radnog prostora** (od jezičkih servera); `>` se vraća na komande.',
            '**Nazad** ({key:navigateBack}) i **napred** ({key:navigateForward}) vraćaju na mesta koja ste napustili skokom: idi na definiciju, rezultat pretrage, lista grešaka, idi na fajl ili simbol, fajl otvoren iz pregledača, ili pomeranje veće od deset redova koje niste otkucali.',
          ],
        },
        { type: 'h', text: 'Pretraži svuda' },
        {
          type: 'p',
          text: '**Pretraži svuda** ({key:searchEverywhere}) pronalazi bilo šta u radnom prostoru iz jednog polja, kao u Rideru, u karticama **Sve**, **Fajlovi**, **Tipovi**, **Simboli**, **Radnje**, **Tekst** i **Podešavanja**; **Tab** prelazi na sledeću karticu.',
        },
        {
          type: 'list',
          items: [
            'Fajlovi stižu prvi, odmah (iz indeksa radnog prostora); tipovi i simboli jezičkih servera (C# i TypeScript) slede kako koji server odgovori.',
            '**Tekst** pretražuje sadržaj fajlova, kao panel [pretrage](#search).',
            'Nedavno izabrane stavke dolaze prve; kada je polje prazno, prikazuju se same.',
          ],
        },
        { type: 'h', text: 'Lokalna istorija' },
        {
          type: 'p',
          text: 'Baku čuva kopiju svake datoteke pri svakom čuvanju, van radnog prostora (i, prvi put, prethodnu verziju). **Lokalna istorija…** u meniju kartice, ili komanda **Lokalna istorija datoteke** u paleti ({key:commandPalette}), prikazuje verzije i poredi izabranu sa trenutnim tekstom; **Vrati ovu verziju** je vraća u editor, kao jednu izmenu koja se može poništiti. Čuva se poslednjih 100 verzija datoteke, najviše 30 dana.',
        },
      ],
    },
    intelligence: {
      title: 'Pomoć pri kucanju (C#, TypeScript, Angular)',
      summary:
        'Dovršavanje, opisi, potpisi, navigacija, dijagnostika i boje C#, TypeScript / JavaScript i Angular jezičkih servera.',
      keywords:
        'radnje radnja kod sijalica brza ispravka refaktorisanje izdvajanje uvođenje umetanje sređivanje uvoza formatiranje intellisense dovršavanje predlog opis potpis parametri definicija implementacija reference preimenuj simboli dijagnostika greška upozorenje roslyn typescript javascript angular node tsserver semantičke boje readonly const jezički server lsp preuzimanje van mreže ngserver šablon komponenta umetnuti nagoveštaji inlay hints imena parametara izvedeni tipovi',
      blocks: [
        {
          type: 'p',
          text: 'Prvi C# fajl u kartici pokreće Roslyn **jezički server** (onaj iz VS Code-a, MIT licenca) za tu karticu. On učitava otvoreno rešenje ili projekat, a zatim stižu dovršavanje, opisi i dijagnostika; statusna traka pokazuje dokle je stigao.',
        },
        {
          type: 'list',
          items: [
            '**Dovršavanje** tokom kucanja, ili {key:triggerSuggest}; {key:triggerSuggest} ponovo prikazuje dokumentaciju izabrane stavke.',
            '**Parametri** metode pri otvaranju zagrade, ili {key:parameterHints}.',
            '**Opis**: prelazak mišem preko simbola prikazuje njegovu deklaraciju i dokumentaciju.',
            '**Idi na definiciju**: {key:goToDefinition} ili {key:mod}+klik, i u drugom fajlu, ili u framework ili NuGet paket ([dekompajlirani izvori](#decompiled)); {key:peekDefinition} je prikazuje u pregledu.',
            '**Implementacije**: {key:goToImplementation}; **reference**: {key:findReferences}, u pregledu: lista referenci levo, grupisana po fajlu, i kod desno; dupli klik otvara fajl.',
            '**Dijagnostika**: greške i upozorenja podvučeni tokom kucanja, detalji pri prelasku mišem; {key:nextProblem} prelazi na sledeći.',
            '**Preimenuj**: {key:rename} na simbolu (i u meniju desnog klika), pa novo ime: pregled navodi svaku izmenu, fajl po fajl, pre i posle; poništite izbor fajla da ga ostavite kakav jeste. Otvoreni fajlovi se menjaju u svom editoru (poništavanje tamo vraća preimenovanje), ostali se upisuju na disk.',
            'Tipovi, funkcije, metode, promenljive, parametri i svojstva koje server prepozna dobijaju boje palete; **deklaracije** su podebljane, a simboli **samo za čitanje** (`const`, `readonly`) imaju svoju boju.',
            '**Umetnuti nagoveštaji**: ime parametra ispred argumenta koji ga već ne kaže (`quantity: 2`, `total: order.Sum()`) i tip `var` promenljive, parametra lambde ili izvedene povratne vrednosti (`: Order`), diskretno u kodu. **Podešavanja › Editor** ({key:settings}): uvek, samo dok držite {key:inlayHold}, ili nikad.',
            '**Reference iznad članova** (C#, Rust): broj referenci svakog tipa i metode; klik ih prikazuje u pregledu. Podešava se u **Podešavanja › Editor**, zajedno sa komandama testova.',
          ],
        },
        { type: 'h', text: 'Radnje nad kodom i formatiranje' },
        {
          type: 'list',
          items: [
            '**Sijalica** na margini pokazuje da server nudi radnje na mestu kursora: brze ispravke dijagnostike (dodavanje `using` ili `import`, promena tipa…), refaktorisanja (izdvajanje metode ili konstante, uvođenje promenljive ili parametra, umetanje…) i radnje nad izvorom (sređivanje uvoza). Meni otvara {key:codeActions} ili klik na sijalicu; **Refaktoriši...** i **Radnja nad izvorom...** u kontekstnom meniju prikazuju samo te vrste.',
            'Kada server nudi više varijanti jedne radnje (Roslyn: „Introduce local“, „Fix All“ u dokumentu, projektu ili rešenju), navode se kao „Radnja › Varijanta“.',
            'Radnja koja menja jedan fajl primenjuje se odmah (poništavanje je vraća); radnja koja menja više fajlova otvara isti pregled kao preimenovanje, fajl po fajl, pre primene. Posle izdvajanja (TypeScript) sledi preimenovanje novog imena.',
            '**Formatiranje dokumenta**: {key:formatDocument}; **izbora**: {key:formatSelection}; oba su i u kontekstnom meniju. Server prati podešavanja projekta (`.editorconfig` za C#).',
            '**Formatiranje pri čuvanju**: **Podešavanja › Uređivač** ({key:settings}), podrazumevano isključeno; razmaci na kraju reda i poslednji kraj reda: videti [Razmaci i uvlačenje](#whitespace).',
          ],
        },
        { type: 'h', text: 'Prva upotreba' },
        {
          type: 'p',
          text: 'Server (oko 65 MB) se preuzima samo jednom sa nuget.org, proverava (SHA-256 otisak) i instalira u Bakuove podatke. Editor ostaje upotrebljiv za to vreme; krstić u statusnoj traci otkazuje preuzimanje.',
        },
        {
          type: 'tip',
          text: 'Roslyn traži **.NET 10 SDK** (bar njegov runtime): bez njega statusna traka to javlja, a editor zadržava samo bojenje. Projekti mogu ciljati stariji .NET.',
        },
        { type: 'h', text: 'TypeScript i JavaScript' },
        {
          type: 'p',
          text: 'Prvi `.ts`, `.tsx`, `.js` ili `.jsx` fajl u kartici (uključujući Angular `.component.ts` fajlove) pokreće **typescript-language-server** (Apache 2.0 licenca) na **Node.js**-u računara. U [folderu od poverenja](#trust) koristi TypeScript radnog prostora (`node_modules/typescript`) kad postoji, a inače onaj koji Baku preuzme (oko 5 MB iz npm registra, provereno na isti način).',
        },
        {
          type: 'list',
          items: [
            '**Priključena fascikla** sa sopstvenim `tsconfig.json`, `jsconfig.json` ili `package.json` dobija svoj server, nazvan po njoj u statusnoj traci: njeni fajlovi se proveravaju njenim podešavanjima i njenim TypeScript-om.',
            'Dovršavanje nudi izvoze drugih fajlova i paketa: izbor jednog dodaje njegov `import`.',
          ],
        },
        {
          type: 'tip',
          text: 'Server traži **Node.js 22.22.2** ili noviji (LTS verziju sa nodejs.org): bez njega statusna traka to javlja; kad se Node.js instalira, klik na stavku ponovo pokreće server.',
        },
        { type: 'h', text: 'Angular' },
        {
          type: 'p',
          text: 'U **Angular projektu** (fascikla sa `angular.json`, ili Nx `project.json` koji se kompajlira Angularom, u radnom prostoru ili u [priključenoj fascikli](#explorer) kao što je front-end `UI`), prvi šablon ili komponenta pokreće **@angular/language-server** (MIT licenca) na istom Node.js-u, pored TypeScript servera. U [folderu od poverenja](#trust) koristi `@angular/language-service` i TypeScript radnog prostora kad ih ima, a inače par koji Baku preuzme (oko 5 MB iz npm registra, provereno na isti način, uz TypeScript ako ga još nema).',
        },
        {
          type: 'list',
          items: [
            'U **šablonima** (`.html` fajlovi i `template` u kodu): dovršavanje članova komponente, `@for` promenljivih, pipe-ova, blokova i elemenata; opisi; idi na definiciju svojstva u njegovoj komponenti; reference; preimenovanje; greške šablona podvučene (nepoznato svojstvo, nepostojeći pipe).',
            'U `.ts` fajlu **komponente** TypeScript zadržava sve što nije Angular; u dekoratoru `@Component` (šablon u kodu, `templateUrl`, `styleUrl`) odgovaraju oba servera, a Baku spaja njihove rezultate bez duplikata. Reference i preimenovanje svojstva obuhvataju i njegove upotrebe u šablonima.',
            'Šabloni zadržavaju bojenje: Angular server ih ne boji.',
          ],
        },
        { type: 'h', text: 'Bez pristupa internetu' },
        {
          type: 'steps',
          items: [
            'Na povezanom računaru, u Bakuovim izvorima: `npm run tools:bundle -- --platform win-x64` (ili `linux-x64`, `osx-arm64`).',
            'Kopirati dobijeni fajl `baku-tools-….zip` na računar van mreže.',
            'U [paleti komandi](#commands) izabrati **Uvezi jezičke servere (paket van mreže)…**, zatim fajl.',
          ],
        },
        {
          type: 'p',
          text: 'Server u grešci: kliknuti na njegovu stavku u statusnoj traci, ili **Ponovo pokreni jezički server** u paleti. Serveri kartice se zaustavljaju sa njom.',
        },
      ],
    },
    diagrams: {
      title: 'Dijagrami',
      summary:
        'Zavisnosti projekata, dijagrami klasa i upotreba, za istraživanje tastaturom ili mišem i za izvoz.',
      keywords:
        'dijagram graf zavisnosti projekti reference ciklus klase uml nasleđivanje interfejs asocijacija pozivi upotrebe hijerarhija mermaid plantuml svg png izvoz',
      blocks: [
        {
          type: 'p',
          text: 'Tri dijagrama, u prozoru koji može da se uveća: desnim klikom u istraživaču (rešenje, projekat, fascikla, datoteka), u uređivaču (**Prikaži dijagram klasa**, **Prikaži dijagram upotreba**) ili u paleti ({key:commandPalette}, „Dijagram: …”).',
        },
        { type: 'h', text: 'Tri dijagrama' },
        {
          type: 'list',
          items: [
            '**Zavisnosti projekata**: reference između projekata, pročitane iz njihovih datoteka, pa precizirane MSBuild procenom (ciljni okviri na svakom projektu). **Ciklusi** su označeni crvenom bojom. Opcije: NuGet i npm paketi, pridružene fascikle, filter po fascikli rešenja i **isticanje** zavisnosti ili zavisnih projekata izabranog projekta.',
            '**Dijagram klasa** datoteke, fascikle, projekta ili tipa pod kursorom: tipovi sa članovima (vidljivost `+ # ~ -`, statički podvučeni, apstraktni u kurzivu), nasleđivanje, implementirani interfejsi i asocijacije (tipovi polja i svojstava). **Dodaj tip…** dodaje još jedan.',
            '**Upotrebe** člana pod kursorom: pozivaoci levo, ono što poziva desno, grupisano po tipu i projektu. **+** na čvoru (ili tasteri **I** i **O**) prikazuje sledeći nivo.',
          ],
        },
        { type: 'h', text: 'Kretanje' },
        {
          type: 'list',
          items: [
            'Prevucite pozadinu da pomerite prikaz, točkić za pomeranje, **Ctrl** + točkić za zum; pregled dole desno pokazuje gde ste.',
            'Tastaturom: **Tab** ulazi u dijagram, **strelice** idu na susedni čvor, **Enter** otvara kod, **Razmak** bira, **+**, **-** i **0** zumiraju ili uklapaju, **Shift** + strelice pomeraju prikaz.',
            'Klik na čvor ili vezu prikazuje detalje desno: članove, veze, mesta u kodu. Dvostruki klik otvara kod.',
            'Prikaz **Lista** prikazuje isti graf kao pristupačno stablo: svaki element i njegove veze.',
          ],
        },
        {
          type: 'p',
          text: '**Izvoz**: SVG ili PNG slika (u bojama teme), Mermaid tekst (u Markdown datoteci koju pregled crta) ili PlantUML, za čuvanje ili kopiranje.',
        },
        {
          type: 'tip',
          text: 'Dijagrami klasa i upotreba dolaze od jezičkih servera (Roslyn za C#, TypeScript): čekaju da server učita projekte. Veoma veliki graf skuplja najveće grupe; klik na skupljenu grupu je otvara.',
        },
      ],
    },
    markdown: {
      title: 'Markdown',
      summary:
        'Formatiran dokument pored izvora, liste i tabele dok kucate, nalepljene slike, provera linkova i izvoz u HTML.',
      keywords:
        'markdown md readme pregled jedno pored drugog čitanje mermaid dijagram tabela zadaci fusnota upozorenje emoji link slika struktura lista nastavak formatiranje tabele nalepiti sliku assets dopuna sidro pokvaren link markdownlint dijagnostika izvoz html',
      blocks: [
        {
          type: 'p',
          text: 'Fajl `.md` ili `.markdown` otvoren u [editoru](#editor) nudi tri prikaza, desno od njegovih kartica: **Izvor**, **Jedno pored drugog** i **Pregled**. Baku pamti izbor za svaki fajl.',
        },
        {
          type: 'list',
          items: [
            '**Jedno pored drugog**: pregled prati kucanje (trenutak posle poslednjeg tastera), a obe strane se pomeraju zajedno, u oba smera.',
            '**Pregled**: samo dokument, za čitanje. Tab mu daje fokus; strelice i Page Down ga pomeraju.',
            'Sa tastature, strelice levo i desno prelaze s jednog prikaza na drugi; [paleta komandi](#commands) nudi **Markdown: pregled sa strane** i druga dva.',
          ],
        },
        { type: 'h', text: 'Šta pregled prikazuje' },
        {
          type: 'list',
          items: [
            'GitHub Markdown: tabele, liste zadataka, fusnote, emoji (`:rocket:`), naslovi sa svojim sidrima.',
            'Upozorenja: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` i `[!CAUTION]`, u boji.',
            'Blokovi koda istaknuti kao u editoru (`cs`, `ts`, `bash`, `json`…).',
            '**Mermaid** dijagrami (blok `mermaid`), u bojama teme; kod greške se prikazuju poruka i izvor.',
            'HTML dokumenta se čisti: bez skripti, stilova i formulara.',
          ],
        },
        {
          type: 'code',
          title: 'README.md',
          code: '> [!TIP]\n> `dotnet watch` ponovo učitava API pri svakom čuvanju.\n\n```mermaid\nflowchart LR\n  Web --> Api --> Db\n```',
        },
        { type: 'h', text: 'Linkovi i slike' },
        {
          type: 'list',
          items: [
            'Link ka fajlu radnog prostora (`docs/architecture.md`) otvara ga u editoru; `#sidro` pomera pregled; web adresa se otvara u pregledaču.',
            'Slike: web slike i fajlovi slika radnog prostora (PNG, JPEG, GIF, WebP, SVG…, najviše 8 MB) se prikazuju. U [ograničenom režimu](#trust) web slike čekaju klik: učitavanje govori njihovom serveru da čitate dokument.',
            'Jira ključevi, GitHub reference i Confluence linkovi uključenih dodataka su takođe linkovi ([Jira, Confluence, GitHub](#integrations)).',
          ],
        },
        { type: 'h', text: 'Pisanje' },
        {
          type: 'list',
          items: [
            '**Enter** na kraju stavke liste nastavlja listu (`- `, `2. `, `- [ ] `, `> `); na praznoj stavci završava listu.',
            '**Markdown: formatiraj tabelu** (paleta ili desni klik) poravnava kolone tabele pod kursorom, uz zadržana poravnanja.',
            '**Nalepite sliku** (snimak ekrana): čuva se u fascikli `assets/` pored dokumenta i povezuje (`![](assets/…png)`).',
            'U linku, `](` nudi fajlove radnog prostora (relativne putanje), a `#` naslove dokumenta, ili fajla napisanog pre `#`.',
            '**Markdown: izvezi u HTML…** piše jedan HTML fajl: slike radnog prostora uključene, svetao ili taman prema sistemu čitaoca.',
          ],
        },
        { type: 'h', text: 'Dijagnostika' },
        {
          type: 'p',
          text: 'Linkovi ka fajlovima koji ne postoje i sidra bez naslova su podvučeni, kao i pravila **markdownlinta** (MIT licenca; radi odvojeno, kucanje nikad ne čeka). Podesite ga datotekom `.markdownlint.json` u korenu radnog prostora; bez nje, sva pravila osim dužine linije (MD013).',
        },
        {
          type: 'code',
          title: '.markdownlint.json',
          code: '{\n  "default": true,\n  "MD013": false,\n  "MD033": { "allowed_elements": ["kbd"] }\n}',
        },
        {
          type: 'tip',
          text: 'Pregled prikazuje trenutni tekst, uključujući nesačuvane izmene. Fajl prevelik za isticanje sintakse nema pregled.',
        },
      ],
    },
    panels: {
      title: 'Paneli',
      summary:
        'Pregledač, Pretraga, Izlaz, Terminal…: paneli usidreni oko sredine, raspoređeni po vašoj želji.',
      keywords:
        'zakači otkači automatski sakrij panel paneli usidri sidrenje raspored oblast grupa prevlačenje vodiči veličina skupi pregledač pretraga struktura izlaz greške lista grešaka terminal zadaci početni',
      blocks: [
        {
          type: 'p',
          text: 'Alati Bakua su **paneli** usidreni oko sredine: levo, desno, dole (ispod sredine) ili sasvim dole (celom širinom). Više panela jedne oblasti deli grupu kartica, ili više grupa jednu pored druge ili jednu iznad druge, kao u Visual Studiju.',
        },
        {
          type: 'table',
          head: ['Panel', 'Početno mesto', 'Sadržaj'],
          rows: [
            ['Pregledač', 'levo', 'fajlovi i projekti: [Pregledač](#explorer)'],
            ['Pretraga', 'levo', 'pretraga i zamena u fajlovima: [Pretraga](#search)'],
            ['Struktura', 'desno (zatvoren)', 'simboli aktivnog dokumenta: [Struktura](#outline)'],
            ['Izlaz', 'dole', 'izlaz zadataka i buildova: [Zadaci](#tasks)'],
            ['Lista grešaka', 'dole', 'greške i upozorenja: [Build](#build)'],
            ['Terminal', 'dole', 'šelovi: [Terminal](#terminal)'],
            ['Zadaci', 'dole', 'skripte i zadaci: [Zadaci](#tasks)'],
            ['Testovi', 'dole', 'testovi radnog prostora: [Testovi](#tests)'],
            ['Logovi', 'dole (zatvoren)', 'log fajlovi, izvori i tragovi: [Logovi](#logs)'],
            ['Nalazi', 'dole (zatvoren)', 'rezultati CodeQL-a i SonarQubea: [Analiza](#analysis)'],
            ['Konzola debagovanja', 'dole (zatvoren)', 'izlaz i izrazi: [Debagovanje](#debug)'],
            [
              'Promenljive, Praćenje',
              'dole (zatvoren)',
              'vrednosti zaustavljenog programa: [Debagovanje](#debug)',
            ],
            [
              'Stek poziva, Tačke prekida',
              'dole (zatvoren)',
              'pozivi i tačke prekida: [Debagovanje](#debug)',
            ],
            [
              'Prikazi dodataka',
              'desno (zatvoren)',
              'Jira, Confluence, GitHub…: [Dodaci](#plugins)',
            ],
            ['AI asistent', 'desno (zatvoren)', 'razgovor i izmene: [AI asistent](#ai)'],
          ],
        },
        {
          type: 'p',
          text: 'Zatvoreni paneli se otvaraju kada su potrebni (paneli debagovanja pri prvom zaustavljanju) ili iz menija **Paneli**.',
        },
        { type: 'h', text: 'Prikazivanje i zatvaranje' },
        {
          type: 'list',
          items: [
            'Dugme **Paneli**, desno na naslovnoj traci, navodi sve panele: kvačica za otvorene i njihova oblast. Meni ostaje otvoren da biste uključili ili isključili više njih.',
            'Prečice: Pregledač {key:toggleSidebar}, Izlaz {key:togglePanel}, Pretraga {key:findInFiles}, Terminal {key:newTerminal}. Prečica prikazuje panel, ili ga zatvara ako je već na ekranu; prečica Pretrage ga uvek prikazuje i stavlja kursor u njeno polje.',
            '[Paleta komandi](#commands) nudi **Prikaži panel** za svaki od njih.',
          ],
        },
        { type: 'h', text: 'Premeštanje panela' },
        {
          type: 'steps',
          items: [
            '**Prevucite** karticu panela: **vodiči** se pojavljuju na ivicama prozora i u sredini svake grupe.',
            'Spustite je na vodič ivice da biste je usidrili u toj oblasti, ili na vodič grupe da biste je **dodali kao karticu** ili napravili **novu grupu** levo, desno, iznad ili ispod.',
            'Bez prevlačenja: **desni klik** na karticu (ili **Shift+F10**) da biste je usidrili drugde, prikazali zasebno, zatvorili ili skupili njenu oblast.',
          ],
        },
        { type: 'h', text: 'Zakačiti ili automatski sakriti' },
        {
          type: 'list',
          items: [
            '**Čioda** u zaglavlju grupe je **otkačinje**, kao u Visual Studiju: njeni jezičci prelaze u traku na ivici prozora (levo, desno ili dole) i centar vraća prostor.',
            'Pređite mišem preko jezička trake: njegov panel klizi preko uređivača i skriva se kada pokazivač ode. **Klik** ga drži otvorenim dok klik ili fokus ne odu drugde.',
            'Tastatura: **Tab** stiže do jezičaka trake, **Enter** otvara panel i stavlja fokus u njega, **Escape** ga skriva i vraća fokus tamo gde je bio. Prečice i komanda **Prikaži panel** ga otvaraju na isti način.',
            'Položena čioda otvorenog panela (ili **desni klik** na jezičak trake) vraća ga na mesto. Stanje zakačenosti se čuva sa rasporedom; uz „smanji animacije”, panel se pojavljuje bez klizanja.',
          ],
        },
        { type: 'h', text: 'Promena veličine' },
        {
          type: 'list',
          items: [
            'Prevucite **ručicu** između oblasti i sredine, ili između dve grupe; tastaturom, stavite je u fokus i koristite strelice.',
            'Dvoklik na ručicu: početna veličina oblasti, ili pola-pola između dve grupe.',
          ],
        },
        {
          type: 'tip',
          text: 'Raspored se čuva od jedne sesije do druge. **Početni raspored**, na dnu menija Paneli ili u paleti, vraća svaki panel na njegovo mesto.',
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'Terminali u donjem panelu, sa shell-om po izboru: PowerShell, cmd, Git Bash, WSL, bash, zsh, fish.',
      keywords:
        'terminal konzola shell komandna linija powershell pwsh cmd git bash wsl ubuntu zsh fish kopiraj nalepi veza podeli pretraga link fajl putanja red shell radni prostor',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Terminal** pokreće shell-ove u pravim pseudo-terminalima: boje, programi preko celog ekrana (`vim`, `htop`) i promena veličine rade kao u terminalu sistema.',
        },
        { type: 'h', text: 'Otvaranje terminala' },
        {
          type: 'steps',
          items: [
            '{key:newTerminal} ili dugme **+** u panelu otvara terminal sa podrazumevanim shell-om.',
            'Otvara se u fascikli radnog prostora, ili u fascikli izabranoj u prikazu **Fajlovi** [Pregledača](#explorer).',
            'Svaki terminal ima svoju podkarticu: **strelice levo i desno** za prelazak, **Del**, srednji klik ili krstić za zatvaranje.',
          ],
        },
        { type: 'h', text: 'Izbor shell-a' },
        {
          type: 'list',
          items: [
            'Strelica pored **+** prikazuje pronađene shell-ove: na Windows-u cmd, Windows PowerShell, PowerShell 7, Git Bash i WSL distribucije; na macOS-u i Linuxu vaš shell za prijavu, bash, zsh, fish i PowerShell ako su instalirani.',
            '**Podrazumevani shell**: u istom meniju, ili u **Podešavanja › Opšte** ({key:settings}). **Automatski** uzima PowerShell 7 ako je instaliran (inače Windows PowerShell) na Windows-u, a vaš shell za prijavu drugde.',
            'Terminal prati temu (uključujući njenih 16 boja) i font koda izabran u [izgledu](#appearance).',
          ],
        },
        { type: 'h', text: 'Podela i pretraga' },
        {
          type: 'list',
          items: [
            '**Podeli** ({key:terminalSplit}, ili dugme pored **+**): drugi terminal pored aktivnog, isti shell i fascikla, u istoj podkartici; klik u okno ga čini aktivnim.',
            '**Pretraga** ({key:terminalFind} u terminalu, ili lupa): traži u izlazu aktivnog terminala; **Enter** i **Shift+Enter** idu na sledeće i prethodno podudaranje, sa velikim i malim slovima ili regularnim izrazom; **Escape** vraća u terminal.',
            '**Shell ovog radnog prostora**: u meniju strelice, podrazumevani shell samo za radni prostor, ispred onog iz podešavanja.',
          ],
        },
        { type: 'h', text: 'Kopiranje, lepljenje, veze' },
        {
          type: 'list',
          items: [
            'Izabrani tekst se kopira. {key:terminalCopy} takođe kopira izbor, {key:terminalPaste} lepi; Ctrl i slovo ostaju shell-u (prekid, itd.).',
            'Veb adrese su klikabilne i otvaraju se u pregledaču. Putanje fajlova takođe (`src/app.ts:12:5`, `Program.cs(12,5)`, `in /w/Api/OrdersController.cs:line 42`): klik otvara fajl u tom redu, relativno u odnosu na fasciklu terminala.',
            'Desni klik, ili Shift+F10: kopiraj, nalepi, izaberi sve, obriši ekran, zatvori.',
          ],
        },
        {
          type: 'tip',
          text: 'Terminali pripadaju svojoj [kartici radnog prostora](#tabs): svaka čuva svoje, a zatvaranje kartice zaustavlja njene shell-ove. Prečice Bakua (paleta, paneli, kartice) ostaju aktivne u terminalu.',
        },
      ],
    },
    tasks: {
      title: 'Zadaci i izlaz',
      summary:
        'Skripte npm, pnpm ili yarn i vaše komande, pokrenute iz panela Zadaci, njihov izlaz u bojama u panelu Izlaz.',
      keywords:
        'zadatak zadaci skripta skripte npm pnpm yarn package.json angular ng serve build test pokreni zaustavi ponovo prilagođen komanda izlaz boje ansi filter izvoz tasks.json',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Zadaci** prikazuje ono što često pokrećete: skripte svakog `package.json` radnog prostora (u korenu kao i Angular aplikacije u `src/`) i vaše **prilagođene zadatke**. Svako pokretanje ima svoj kanal u panelu **Izlaz**.',
        },
        { type: 'h', text: 'Skripte npm, pnpm i yarn' },
        {
          type: 'list',
          items: [
            'Skripte su grupisane po `package.json`; fascikle koje Git ignoriše i `node_modules` se ne pretražuju.',
            'Menadžer paketa (npm, pnpm ili yarn) dolazi iz polja `packageManager` ili iz datoteke zaključavanja (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`).',
            '**Pokreni**, **Zaustavi**, **Ponovo pokreni**: dugmad u redu, dvoklik, **Enter** ili desni klik. Zaustavljanje završava i procese koje je zadatak pokrenuo (`ng serve` i njegove radnike).',
            'Lista se sama osvežava kada se `package.json` promeni; dugme za osvežavanje je ponovo čita.',
          ],
        },
        { type: 'h', text: 'Prilagođeni zadaci' },
        {
          type: 'steps',
          items: [
            'Dugme **+** u panelu otvara uređivač: naziv, komanda, njeni argumenti, fascikla u odnosu na koren i promenljive okruženja (`NAZIV=vrednost`).',
            '**Čitanje izlaza**: automatski prema komandi, ili npm i Angular CLI, TypeScript kompajler, MSBuild, običan tekst.',
            'Zadaci se čuvaju u `.baku/tasks.json`, da ih delite sa timom preko Gita. Desni klik ih menja ili briše.',
          ],
        },
        { type: 'h', text: 'Panel Izlaz' },
        {
          type: 'list',
          items: [
            'Lista gore levo bira kanal: zadatak ili [build](#build). Prikazuje se i stanje: u toku, završeno, neuspeh sa izlaznim kodom.',
            '**Boje** alata se čuvaju, u paleti izgleda; greške i upozorenja su obojeni. Lokacija `datoteka:linija:kolona` je veza: klik otvara datoteku na toj liniji.',
            '**Filtrirajte** po nivou (sve, upozorenja i greške, greške) ili po tekstu; **praćenje kraja** nastavlja automatsko pomeranje, pauzirano čim se pomerite nagore.',
            '**Obrišite**, **kopirajte** ili **sačuvajte** izlaz u datoteku; krstić zatvara kanal (i zaustavlja zadatak). {key:togglePanel} prikazuje ili zatvara panel.',
            '**Strukturirani prikaz** čita kanal kao logove: kolone, nivoi, izuzeci, filteri po zahtevu ([Strukturirani logovi](#logs)).',
          ],
        },
        {
          type: 'tip',
          text: 'Zadaci pripadaju svojoj [kartici radnog prostora](#tabs): zatvaranje kartice ih zaustavlja, kao i njene [terminale](#terminal). Interaktivnu komandu (koja čeka unos) bolje je pokrenuti u terminalu.',
        },
      ],
    },
    build: {
      title: 'Build .NET rešenja',
      summary:
        'Izgradite, ponovo izgradite ili očistite rešenje ili projekat pomoću .NET SDK-a i pronađite greške u listi grešaka.',
      keywords:
        'build izgradnja izgradi rebuild clean očisti dotnet msbuild konfiguracija debug release greška greške upozorenje lista grešaka projekat rešenje sdk sortiraj grupiši kolona širina isključi ponovo učitaj projekat dugme naslovna traka',
      blocks: [
        {
          type: 'p',
          text: 'Baku gradi pomoću instaliranog **.NET SDK-a** (`dotnet build`), bez Visual Studija. Izlaz se prikazuje u kanalu **Izgradnja** panela Izlaz; greške i upozorenja popunjavaju **listu grešaka**.',
        },
        { type: 'h', text: 'Pokretanje builda' },
        {
          type: 'list',
          items: [
            '**Izgradi rešenje**: {key:build}, ili [paleta komandi](#commands), koja nudi i **Ponovo izgradi**, **Očisti** i **Otkaži build**.',
            '**Jedan projekat**: desni klik na projekat u [istraživaču](#explorer) (ili na rešenje), zatim Izgradi, Ponovo izgradi ili Očisti.',
            '**Isključi projekat** (desni klik na projekat): posivljen je u istraživaču, izostavljen iz izgradnji rešenja i iz C# jezičkog servera, i nije početni projekat; **Ponovo učitaj projekat** ga vraća. Čuva se u `.baku/projects.json`, nikad u `.sln`. Dugme **Izgradi** naslovne trake izgrađuje [početni projekat](#debug), njegova strelica rešenje.',
            '**Konfiguracija**: lista u naslovnoj traci, pored komandi za izgradnju (`Debug|Any CPU`, `Release|Any CPU`…), posebna za svaku karticu. Izgradnja, evaluacija projekata u istraživaču i program koji pokreću Pokreni i Otklanjanje grešaka (njegov izlaz `bin/<konfiguracija>`) prate je; svaki projekat koristi konfiguraciju koju mu rešenje dodeljuje (Upravljač konfiguracijama).',
            'Tokom izgradnje statusna traka prikazuje napredak; na kraju rezultat (greške, upozorenja, trajanje). Klik otvara listu grešaka.',
          ],
        },
        { type: 'h', text: 'Lista grešaka' },
        {
          type: 'list',
          items: [
            'Kao u Visual Studiju: dugmad **greške**, **upozorenja** i **poruke** prikazuju ili skrivaju svaku ozbiljnost, sa brojem; polje filtrira po tekstu.',
            'Kolone: ozbiljnost, kod (`CS0246`, `CA1848`…), opis, projekat, datoteka, linija. Greške su prve; svaka se pojavljuje jednom, čak i kada je ponovljena u rezimeu MSBuilda.',
            '**Sortiranje**: klik (ili **Enter**, **Space**) na zaglavlje kolone sortira listu, drugi klik obrće redosled; strelica pokazuje sortiranu kolonu. Pri jednakim vrednostima redosled određuju ozbiljnost, pa datoteka i linija.',
            '**Grupisanje**: lista **Grupiši** na traci alata raspoređuje greške po projektu, datoteci, kodu ili ozbiljnosti. Svaka grupa prikazuje broj stavki i njihove ozbiljnosti; klik, **Enter** ili strelice **→** i **←** je proširuju ili skupljaju, a dva dugmeta proširuju ili skupljaju sve.',
            '**Širina kolona**: prevucite razdelnik između dva zaglavlja (ili strelice **←** **→** kada ima fokus); dvostruki klik prilagođava kolonu sadržaju. Opis zauzima preostali prostor.',
            'Sortiranje, grupisanje i širine se čuvaju od jedne sesije do druge.',
            '**Klik** (ili **Enter**) otvara datoteku na liniji i koloni greške; strelice se kreću kroz listu.',
            'U istraživaču svaki projekat prikazuje broj svojih grešaka i upozorenja iz poslednjeg builda. Lista se sama prikazuje kada build ne uspe.',
          ],
        },
        { type: 'h', text: 'Bez .NET SDK-a' },
        {
          type: 'p',
          text: 'Kada SDK nije pronađen, statusna traka to kaže, a build objašnjava da treba instalirati **.NET 8 SDK** ili noviji (dot.net). Ostatak Bakua radi i bez njega.',
        },
        {
          type: 'tip',
          text: 'Poruke MSBuilda se čitaju na engleskom, sa punim putanjama, da bi svaka lokacija bila klikabilna; npm skripte imaju svoje čitanje ([zadaci](#tasks)).',
        },
      ],
    },
    netfx: {
      title: '.NET Framework: MSBuild Visual Studija ili provera kompajliranja',
      summary:
        'Na Windowsu se .NET Framework rešenja (stari ili net4x projekti) grade MSBuild-om Visual Studija; bez njega, i na macOS-u i Linuxu, kompajliraju se samo pomoću .NET SDK-a u prave sklopove, sa greškama u listi grešaka.',
      keywords:
        'net framework netfx stari legacy net48 net472 provera kompajliranja compile check macos linux referentni sklopovi packages.config wpf ssdt sqlproj msbuild windows mvc visual studio build tools vswhere msb4019 vstoolspath t4 texttemplating transformonbuild roslyn nunit mstest xunit tests web site wcf svc app_code mscorlib cs0103 using',
      blocks: [
        {
          type: 'p',
          text: 'Rešenje sa **.NET Framework** projektima (stari projekti `TargetFrameworkVersion v4.x` ili SDK projekti `net48`, `net472`…) često uvozi ciljeve koje ima samo Visual Studio (T4 šabloni, veb aplikacije): `dotnet build` se na njima zaustavlja sa `MSB4019`. Na Windowsu Baku takvo rešenje gradi **MSBuild-om Visual Studija**; bez njega, i na macOS-u i Linuxu, kao **proveru kompajliranja**: sam .NET SDK kompajlira prave .NET Framework sklopove. U oba slučaja greške popunjavaju [listu grešaka](#build) kao kod svake izgradnje. Statusna traka kaže šta se koristi (**VS MSBuild** ili **Provera kompajliranja**); klik otvara ovu stranicu.',
        },
        { type: 'h', text: 'MSBuild Visual Studija (Windows)' },
        {
          type: 'list',
          items: [
            'Baku pronalazi `MSBuild.exe` najnovijeg Visual Studija ili **Build Tools za Visual Studio** (2017 ili noviji, uključujući pregledne verzije, sa komponentom MSBuild) pomoću alata `vswhere`, koji se instalira sa njima.',
            'Izgradnja je ista kao u Visual Studiju: vraćanje (`PackageReference` i `packages.config`), paralelna izgradnja, konfiguracija i platforma iz statusne trake, izlazi u folderima `bin/`. T4 šabloni koji se transformišu pri izgradnji se izvršavaju, veb aplikacije dobijaju svoje ciljeve.',
            'Ponovna izgradnja i čišćenje idu kroz isti MSBuild; zaustavljanje izgradnje zaustavlja sve njene procese.',
          ],
        },
        { type: 'h', text: 'Šta radi provera kompajliranja' },
        {
          type: 'list',
          items: [
            'Ništa u repozitorijumu se ne menja: Baku piše MSBuild fajlove u svoj keš i prosleđuje ih komandi `dotnet msbuild`. `obj/` i izlazi idu u Bakuov keš, **ne u bin/ foldere projekata**.',
            '**Referentni sklopovi** .NET Frameworka (`Microsoft.NETFramework.ReferenceAssemblies`, MIT) preuzimaju se pomoću NuGeta pri prvoj izgradnji, u Bakuov keš.',
            'NuGet paketi: `PackageReference` stavke starih projekata čitaju se iz rezultata NuGet vraćanja (restore); paketi iz `packages.config` se preuzimaju, pa kopiraju u folder `packages` rešenja, kao što ih Visual Studio vraća.',
            'Resursi na više kultura (satelitski sklopovi), ASP.NET MVC aplikacije, stari WPF projekti (XAML kompajler zvaničnog .NET SDK-a). Ciljevi Visual Studija (T4, veb aplikacije, objavljivanje, TypeScript, MSTest, VSIX) zamenjuju se **praznim zamenama** u Bakuovom kešu, pa uvoz bez uslova više ne pada; ne doprinose kompajliranju.',
            'Samo na Linuxu: fajl čije se ime od onog u projektu razlikuje samo po velikim i malim slovima (`HomeFilter.cs` umesto `HomeFIlter.cs`) ipak se kompajlira, uz upozorenje.',
            '`Directory.Build.props` rešenja se zadržava, kao i `CustomBeforeMicrosoftCommonTargets` i `CustomAfterMicrosoftCommonTargets` koje ono postavlja.',
          ],
        },
        { type: 'h', text: 'Šta ne radi' },
        {
          type: 'list',
          items: [
            '**Pokretanje i testovi** .NET Framework programa i dalje traže Windows, kao i IIS Express i objavljivanje. **Debagovanje** im nije moguće u Baku-u: netcoredbg debaguje samo .NET (CoreCLR).',
            'Razor prikazi se ne kompajliraju (kao ni u podrazumevanoj izgradnji Visual Studija); T4 šabloni i EDMX kod se ne generišu ponovo (kompajliraju se fajlovi iz repozitorijuma). Projekat koji transformiše svoje šablone pri izgradnji (`TransformOnBuild`) dobija napomenu u listi grešaka (`BAKU006`).',
            'Preskočeni, uz napomenu u listi grešaka: projekti SQL Server baza podataka (SSDT, `.sqlproj`) i C++ projekti, koji traže Visual Studio.',
            'WPF i Windows Forms traže Microsoftov .NET SDK: SDK nekih Linux distribucija (izgrađen iz izvornog koda) nema podršku za Windows desktop, pa se ti projekti preskaču uz upozorenje koje to kaže. Na macOS-u je uvek Microsoftov SDK (instaler, `dotnet-install`, Homebrew).',
            'Windows Workflow Foundation 3 projekti se kompajliraju, ali ne i njihovi XOML tokovi rada (napomena `BAKU007`): vidite [Windows Workflow Foundation 3](#wf3).',
          ],
        },
        { type: 'h', text: 'Provera tokom kucanja, testovi i veb sajtovi' },
        {
          type: 'list',
          items: [
            '**C# server** (Roslyn) dobija iste referentne sklopove kao provera kompajliranja (i, bez Visual Studija, njene prazne ciljeve): greške (`CS0103` za nepoznato ime…) i nepotrebni `using` su tačni tokom kucanja, čak i za .NET Framework 4.6 koji Visual Studio 2022 više ne instalira. Preuzimanja se obavljaju pri pokretanju servera, jednom.',
            'Projekat koji server loše učita (referenca nije pronađena, import ne uspeva) prikazuje se u statusnoj traci (**C# · 1 projekat nije potpuno učitan**); klik daje detalje.',
            '**Projekti testova** starih formata (`packages.config`, `<Reference Include="nunit.framework">`, MSTest iz Visual Studija, tip test projekta) pojavljuju se u panelu Testovi. Na Windowsu, `dotnet test` pokreće njihov prevedeni sklop, sa adapterom iz foldera `packages`; bez debagera i pokrivenosti.',
            '**Veb sajtovi** Visual Studija (Web Site, WCF `.svc` servisi bez fajla projekta) prikazuju se kao svoj folder u rešenju: `Web.config`, `.svc`, `App_Code`. Izabrani kao početni projekat, služi ih **IIS Express** (Windows) na portu `VWDPort` koji im rešenje daje, bez izgradnje (ASP.NET ih kompajlira pri prvom zahtevu).',
            '**Podešavanja › Preduslovi › .NET Framework ovog radnog prostora** daje pregled: projekti i verzije, MSBuild Visual Studija, referentni sklopovi (instaliran Developer Pack ili preuzeo Baku), `packages.config` paketi u `packages/`, T4 transformacija. **Vrati** (ili komanda **Vrati .NET Framework pakete**) preuzima ono što nedostaje u panelu Izlaz, zatim C# server ponovo učitava projekte.',
            'Pri pokretanju C# servera, ono što nedostaje preuzima se jednom; statusna traka to pokazuje (**C# · Restoring the .NET Framework packages**).',
            'Projekat u SDK formatu (`Sdk="Microsoft.NET.Sdk"`, uključujući net48) koji gradi MSBuild Visual Studija dobija .NET SDK koji Baku koristi, ne prvi `dotnet` iz PATH-a (često x86 verzija bez SDK-a); Baku bira instalaciju Visual Studija koja ima .NET SDK resolver. Greška `MSB4236` („The SDK ’Microsoft.NET.Sdk’ specified could not be found“) objašnjena je u listi grešaka.',
          ],
        },
        { type: 'h', text: 'Izbor' },
        {
          type: 'list',
          items: [
            '**Podešavanja › Opšte › MSBuild za .NET Framework** ({key:settings}). **Automatski** (podrazumevano): MSBuild Visual Studija kada je pronađen, inače provera kompajliranja.',
            '**MSBuild Visual Studija**: uvek; kada nije pronađen, izgradnja to kaže umesto da kompajlira na drugi način.',
            '**Provera kompajliranja**: uvek, čak i na Windowsu sa Visual Studijem (izlazi u Bakuovom kešu).',
            '**dotnet build**: uobičajena izgradnja, koja ne uspeva na ciljevima Visual Studija.',
          ],
        },
        {
          type: 'tip',
          text: 'Prva izgradnja preuzima oko 140 MB referentnih sklopova po verziji .NET Frameworka (jednom za sva rešenja); sledeće traju nekoliko sekundi.',
        },
      ],
    },
    debug: {
      title: 'Debagovanje .NET-a, Node.js-a i pregledača',
      summary:
        'Tačke prekida, korak po korak, stek poziva, promenljive, praćenja i konzola debagovanja, uz netcoredbg (.NET), vscode-js-debug (Node.js, Chrome, Edge) i probe-rs (Arduino ploče); složene sesije.',
      keywords:
        'debagovanje debager debug netcoredbg tačka prekida breakpoint uslov broj prolaza beleženje logpoint korak stek poziva nit promenljive praćenje watch konzola izračunaj izuzetak poveži proces profil launchsettings iis express veb asp.net blazor worker korisnik sesija početni f5 f9 f10 f11 node nodejs npm javascript typescript chrome edge pregledač angular react vite source map mapa izvornog koda js-debug složena launch.json konfiguracija priključi inspect pokreni bez debagovanja ctrl+f5 framework višestruko ciljanje podešavanja izuzetaka samo moj kod do kursora sledeća naredba net framework argumenti komandna linija skupovi argumenata commandlineargs',
      blocks: [
        {
          type: 'p',
          text: 'Baku debaguje .NET aplikacije (konzolne, ASP.NET Core) pomoću **netcoredbg**, slobodnog debagera (MIT) koji se preuzima pri prvoj upotrebi (3,5 MB, otisak proveren). Debager Visual Studija (vsdbg) ne sme da se koristi van Microsoftovih proizvoda.',
        },
        { type: 'h', text: 'Pokretanje' },
        {
          type: 'steps',
          items: [
            'Izaberite **početni projekat** u naslovnoj traci (podrazumevano prva aplikacija, pamti se po radnom prostoru): konzolni i desktop izvršni fajlovi, **veb** projekti (ASP.NET Core MVC, Razor Pages, Blazor Server, Web API), **worker** servisi, projekti testova. Ako ih ima više, izaberite njegov **profil pokretanja** (`Properties/launchSettings.json`: URL-ovi, promenljive okruženja, argumenti). Profili **IIS Express** su na listi, ali se ne pokreću: Baku sam pokreće projekat (profili `Project`); profil sa `launchBrowser` otvara svoj `launchUrl` u vašem pregledaču čim server odgovori.',
            'Starija **ASP.NET** aplikacija (.NET Framework, tip projekta veb aplikacija) je takođe na listi, označena: radi u IIS Express-u, koji zahteva Windows i koji Baku još ne pokreće. Ne može da se debaguje ni povezivanjem: **netcoredbg debaguje samo .NET (CoreCLR)**, ne .NET Framework; debagujte je u Visual Studiju ili je prebacite na .NET 8 ili noviji.',
            '**Pokreni debagovanje**: {key:debugStart} ili dugme ▶. Baku prvo izgrađuje projekat ([izgradnja](#build)); ako izgradnja ne uspe, nudi pokretanje poslednje izgradnje.',
            'Program se pokreće kao sa `dotnet run`: `applicationUrl` postaje `ASPNETCORE_URLS`, fascikla projekta je radna fascikla. Njegov izlaz se prikazuje u kanalu **Debagovanje** panela Izlaz.',
            '**HTTPS**: aplikaciji na `https://` adresi potreban je razvojni sertifikat .NET-a. Kada ga nema ili nije pouzdan, Baku predlaže da ga napravi i označi kao pouzdan (`dotnet dev-certs https --trust`) pre pokretanja; macOS tada traži vašu lozinku, a Windows potvrdu. **Pokreni bez njega** pokreće program takav kakav je; Baku ponovo pita posle svog sledećeg pokretanja.',
            '**Poveži se sa procesom** (dugme naslovne trake ili paleta): tabela pokrenutih procesa (ime, PID, naslov prozora ili komandna linija, korisnik, vrsta, sesija) koja raste sa prozorom. Podrazumevano **Moji procesi**, ili **Svi procesi**; samo .NET i Node.js procesi, ili svi; kucajte za filtriranje, kliknite na zaglavlje za sortiranje, prevucite razdelnik za promenu širine. **Enter** ili dvostruki klik povezuje netcoredbg (.NET) ili js-debug (Node.js); zaustavljanje debagera ga odvaja bez gašenja procesa. **.NET Framework** proces (Windows) je označen kao takav, ali ne može da se poveže: netcoredbg debaguje samo CoreCLR.',
          ],
        },
        { type: 'h', text: 'Izgradnja i pokretanje' },
        {
          type: 'list',
          items: [
            '**Izgradi** (čekić pored početnog projekta): izgrađuje početni projekat; njegova strelica izgrađuje, ponovo izgrađuje ili čisti projekat ili celo rešenje ({key:build}).',
            '**Pokreni bez debagovanja** ({key:runWithoutDebugging}, ili ▷): izgrađuje, pa pokreće ono što bi {key:debugStart} debagovao, bez debagera: početni projekat sa njegovim profilom pokretanja (URL-ovi, promenljive, `launchBrowser`), ili svakog člana složene konfiguracije (konfiguracija pregledača otvara svoju stranicu u vašem pregledaču). Svaki program ima svoj kanal u panelu Izlaz; dugme ■ pored zaustavlja sve, sa svim procesima koje su pokrenuli.',
            '**Argumenti programa** (lista pored profila, kao argumenti komandne linije u Visual Studio-u): oni iz profila pokretanja (`commandLineArgs`), **Bez argumenata**, ili **skup argumenata**; F5 i {key:runWithoutDebugging} prosleđuju izabrani. **Uredi skupove argumenata…** ih imenuje, ređa i prikazuje argumente onako kako ih program dobija (navodnici čuvaju `"dve reči"` celim). **Pokreni sve skupove argumenata** (strelica pored ▶, ili paleta) izgrađuje jednom, pa pokreće projekat sa svakim skupom, jednim za drugim, svaki u svom kanalu Izlaz; rezime daje njihove izlazne kodove, ■ zaustavlja seriju. Skupovi se čuvaju za vas u Baku-u, po projektu, nikada u projektu.',
            '**Zapamćeno**: početni projekat, njegov profil, argumenti, framework i konfiguracija rešenja (`Release|x64`) vraćaju se kada ponovo otvorite rešenje ili pokrenete Baku.',
            '**Ciljni framework**: kada početni projekat cilja više njih (`<TargetFrameworks>net9.0;net8.0</TargetFrameworks>`), lista pored profila bira onaj koji se izgrađuje (`dotnet build -f`), pokreće i debaguje.',
            '**Načini pokretanja** (strelica pored ▶): pokreni debagovanje, pokreni debagovanje sa profajlerom (panel Profajler prati program čim debager sazna njegov proces), pokreni bez debagovanja, ili pokreni bez debagovanja sa profajlerom. Tokom debagovanja, dugme profajlera na traci alata prati trenutnu sesiju.',
            '**Ažuran projekat**: kao brza provera ažurnosti Visual Studija, pokretanje ne pokreće dotnet build kada se nijedna datoteka projekta, projekata koje referencira ili njihovih uvoza (Directory.Build.props, global.json, NuGet.config…) nije promenila od poslednjeg uspešnog prevođenja; kanal prevođenja to kaže. Dugmad Prevedi uvek prevode. Podešavanje: Podešavanja › Build.',
            '**Program je već pokrenut**: prevođenje dok program kartice radi ne bi uspelo zbog zaključanih datoteka; Baku nudi da ga prvo zaustavi. Profilisanje već pokrenutog programa (debagovanog ili ne) prati njegov proces bez ponovnog pokretanja.',
          ],
        },
        { type: 'h', text: 'Node.js, pregledač i složene sesije' },
        {
          type: 'p',
          text: 'Node.js programi i veb aplikacije (Angular, React, Vite) debaguju se uz **vscode-js-debug** (MIT), preuzet pri prvoj upotrebi (1,2 MB, otisak proveren) i pokrenut Node.js-om sa vašeg računara (verzija 20 ili novija). Pregledač je vaš **Chrome** ili **Edge**, otvoren sa sopstvenim profilom; Baku to kaže kada ga ne pronađe.',
        },
        {
          type: 'list',
          items: [
            '**Konfiguracije pokretanja** (dugme ⚙ na naslovnoj traci, ili paleta: *Konfiguracije pokretanja…*): .NET projekat i njegov profil, Node.js **skripta** ili **npm skripta** (`npm start` pokreće `ng serve` ili `vite`), **priključivanje** na `node --inspect`, **pregledač** otvoren na adresi razvojnog servera (`http://localhost:4200`) sa posluživanom fasciklom za mape izvornog koda.',
            '**Složena konfiguracija** pokreće nekoliko njih zajedno, na primer ASP.NET Core API, `ng serve` i Chrome: jedan {key:debugStart}, jedan {key:debugStop} ih sve zaustavlja. .NET projekti se prvo grade; pregledač čeka da njegov razvojni server odgovori.',
            'Izaberite šta {key:debugStart} pokreće na listi naslovne trake: projekat za pokretanje, konfiguraciju ili složenu konfiguraciju. Tačke prekida u `.ts` fajlovima vezuju se preko mapa izvornog koda.',
            '**Stek poziva** prikazuje sve sesije: procese i stranice koje js-debug debaguje ispod sesije koja ih je pokrenula, svaku sa sopstvenim stekom. Klik na sesiju ili okvir daje joj fokus: koraci, promenljive i konzola debagovanja je prate.',
          ],
        },
        { type: 'code', title: '.baku/launch.json', code: LAUNCH_EXAMPLE },
        {
          type: 'p',
          text: 'Skečevi Arduino ploča (UNO R4, Pico, ESP32-C3…) debaguju se na ploči preko sonde uz **probe-rs**: videti temu **Arduino ploče**.',
        },
        {
          type: 'tip',
          text: 'Fajl `.baku/launch.json` je namenjen komitovanju: ceo tim dobija iste konfiguracije. Izuzeci: videti **Podešavanja izuzetaka** niže.',
        },
        { type: 'h', text: 'Tačke prekida' },
        {
          type: 'list',
          items: [
            '**Klik** na marginu levo od brojeva redova, ili {key:toggleBreakpoint} u uređivaču: dodaje ili uklanja tačku prekida. Desni klik na marginu otvara njen meni; **Shift + klik** otvara njena podešavanja.',
            '**Uslovna**: C# izraz (`order.Total > 100`); **broj prolaza**: jednak, najmanje, umnožak; **tačka beleženja**: poruka upisana u konzolu debagovanja bez zaustavljanja, `{expression}` zamenjen vrednošću.',
            'Panel **Tačke prekida** ih navodi, sa **tačkama prekida funkcija** (`Prostor.Klasa.Metoda`) i dugmetom **Podešavanja izuzetaka…**. **Razmak** uključuje ili isključuje, **Enter** menja, **Delete** uklanja.',
            'Šuplja tačka prekida još nije vezana (nema koda u tom redu, ili modul nije učitan). Tačke prekida prate izmene datoteke i Baku ih čuva za svaki radni prostor.',
          ],
        },
        { type: 'h', text: 'Kada se program zaustavi' },
        {
          type: 'table',
          head: ['Radnja', 'Prečica'],
          rows: [
            ['Nastavi', '{key:debugStart}'],
            ['Korak preko', '{key:stepOver}'],
            ['Korak u', '{key:stepInto}'],
            ['Korak napolje', '{key:stepOut}'],
            ['Izvrši do kursora', '{key:runToCursor}'],
            ['Postavi sledeću naredbu', '{key:setNextStatement}'],
            ['Prekini program koji radi', '{key:debugPause}'],
            ['Ponovo pokreni', '{key:debugRestart}'],
            ['Zaustavi debagovanje', '{key:debugStop}'],
          ],
        },
        {
          type: 'list',
          items: [
            'Trenutna naredba je istaknuta u uređivaču. Pređite mišem preko promenljive ili izraza (`order.Total`) da vidite vrednost.',
            '**Stek poziva**: zaustavljena nit (lista je menja), njeni okviri; kod okruženja je grupisan kao **[Spoljni kod]**. Klik na okvir otvara njegov red; promenljive ga prate.',
            '**Promenljive**: lokalne promenljive okvira, otvaraju se na zahtev; vrednost promenjena od prethodnog zaustavljanja je crvena. Desni klik: kopiraj, ili dodaj u praćenje.',
            '**Praćenje**: izrazi ponovo izračunati pri svakom zaustavljanju. **Konzola debagovanja**: izračunajte izraz u izabranom okviru (**↑** / **↓** vraćaju prethodne).',
          ],
        },
        { type: 'h', text: 'Izuzeci, Samo moj kod, do kursora' },
        {
          type: 'list',
          items: [
            '**Podešavanja izuzetaka** (panel Tačke prekida, ili paleta): uobičajeni tipovi .NET izuzetaka po imenskom prostoru, označeni da **zaustave pri bacanju** (imenski prostor ili cela lista odjednom), pretraga i vaši sopstveni tipovi (`Contoso.Shop.OrderRejectedException`). **Neobrađeni u mom kodu** zaustavlja tamo gde vaš kod ne hvata izuzetak. Za JavaScript: **uhvaćeni** i **neuhvaćeni** izuzeci, sa opcionim uslovom (`error.name == "HttpError"`). Čuvaju se po radnom prostoru i odmah važe za pokrenute sesije.',
            'Tip se poredi po tačnom imenu: označavanje `System.Exception` ne zaustavlja na izuzecima izvedenim iz njega.',
            '**Samo moj kod** (dugme sa osobom u naslovnoj traci, ili Podešavanja › Opšte): korak po korak preskače kod framework-a i `node_modules`. Nijedan debager ga ne menja dok radi: pokrenuta sesija se ponovo pokreće.',
            '**Izvrši do kursora** ({key:runToCursor}, ili desni klik u uređivaču): nastavlja do reda kursora (debagovanje se prvo pokreće ako ništa ne radi), preko privremene tačke prekida; druga tačka prekida na koju naiđe pre toga zaustavlja tamo.',
            '**Postavi sledeću naredbu** ({key:setNextStatement}) traži debager koji to podržava: ni netcoredbg ni js-debug to danas ne rade, pa Baku kaže zašto umesto da je pomeri.',
          ],
        },
        {
          type: 'tip',
          text: 'Prečice prate podešavanje tastature ([prečice](#shortcuts)): uz Rider, {key:debugStart} nastavlja, {key:stepOver} i {key:stepInto} idu korak po korak, {key:toggleBreakpoint} postavlja tačku prekida.',
        },
      ],
    },
    tests: {
      title: 'Jedinični testovi',
      summary:
        'Panel Testovi pronalazi, pokreće i debaguje xUnit, NUnit i MSTest testove, kao i Vitest, Jest, Karma i Playwright testove.',
      keywords:
        'test testovi jedinicni jedinični istrazivac xunit nunit mstest vstest testing platform mtp trx vitest jest karma jasmine angular ng test builder unit-test angular.json nx playwright pokreni debaguj neuspesan neuspešan stek codelens js-debug tacka prekida tačka spec',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Testovi** prikazuje testove radnog prostora kao stablo: projekat, zatim imenski prostor ili datoteka, zatim klasa ili `describe` grupa, zatim test, i slučajevi parametrizovanog testa (teorija, `TestCase`, `DataRow`). Svaki ima svoje stanje i trajanje.',
        },
        { type: 'h', text: 'Okviri' },
        {
          type: 'table',
          head: ['Vrsta', 'Pronađeno po', 'Pokreće se sa'],
          rows: [
            [
              '.NET: xUnit (v2, v3), NUnit, MSTest',
              '`IsTestProject`, paketi `Microsoft.NET.Test.Sdk`, `xunit*`, `NUnit*`, `MSTest*`',
              '`dotnet test` i TRX izveštaj (VSTest), ili test aplikacija i njen TRX izveštaj (Microsoft.Testing.Platform)',
            ],
            [
              'Vitest, Jest',
              'zavisnosti iz `package.json` i konfiguracione datoteke',
              'izvršilac samog paketa, JSON izveštaj',
            ],
            [
              'Angular: Vitest pod builderom',
              'builder `@angular/build:unit-test` cilja `test` u `angular.json` (ili u Nx `project.json`), Angular 21 i noviji',
              '`ng test <projekat>`, jedno izvršavanje, JSON izveštaj buildera',
            ],
            [
              'Angular: Karma',
              'builderi `:karma` (ili `unit-test` sa `runner: "karma"`)',
              '`ng test <projekat> --watch=false`, izlaz Karme',
            ],
            ['Samo Karma', '`karma`, `karma.conf.*`', '`ng test --watch=false`; bez debagovanja'],
            [
              'Playwright Test',
              '`@playwright/test`, `playwright.config.*`',
              'JSON izveštaj; naveden, bez debagovanja',
            ],
          ],
        },
        {
          type: 'list',
          items: [
            'Testovi odmah dolaze iz izvornog koda (atributi testova u C# i F#, `describe` / `it` / `test` u JavaScriptu i TypeScriptu), u radnom prostoru i njegovim priključenim fasciklama. Posle prevođenja, `--list-tests` dodaje .NET testove koje izvorni kod ne pokazuje (nasleđene, generisane).',
            'Lista se sama ažurira kada se datoteka testa promeni i posle svakog prevođenja; dugme za osvežavanje je ponovo čita.',
            'Angular radni prostor daje po jedan projekat za svaki Angular projekat čiji cilj `test` koristi Angularove buildere (označen sa **ng test** u stablu): njegovi testovi su oni iz njegovog korena izvornog koda. Običan `vitest run` bi propustio prevođenje i globalne promenljive buildera, pa Baku uvek ide kroz `ng test` (ili `nx test`).',
          ],
        },
        { type: 'h', text: 'Pokretanje i debagovanje' },
        {
          type: 'list',
          items: [
            '**Pokreni sve testove**, **Ponovo pokreni neuspešne testove**, **Pokreni** izabrani projekat, grupu ili test: iz trake s alatima, dugmetom reda ili desnim klikom (**Shift+F10**). Paleta ({key:commandPalette}) pokreće i testove tekuće datoteke.',
            '.NET projekti se prvo prevode ([prevođenje](#build)); neuspešno prevođenje zaustavlja izvršavanje, a greške su u listi grešaka.',
            'Svaki projekat piše izlaz u sopstveni kanal [panela Izlaz](#tasks). **Otkaži** zaustavlja izvršavanje i sve procese koje je pokrenulo.',
            '**Debaguj** .NET test: Baku prevodi projekat, pokreće test host koji čeka debager i na njega priključuje netcoredbg, tako da se vaše [tačke prekida](#debug) zaustave u testu.',
            '**Debaguj** Vitest ili Jest test: JavaScript debager ([js-debug](#debug)) sam pokreće izvršioca, sa jednim radnim procesom i bez vremenskog ograničenja testova, tako da se tačka prekida u datoteci `.test.ts` ili `.spec.ts` zaustavlja u TypeScript izvornom kodu, a test ne pada dok čeka. Izlaz izvršioca i dalje ide u kanal projekta, a rezultati u panel; **Otkaži** ili zaustavljanje sesije debagovanja završava izvršavanje i njegove procese.',
            '**Debaguj** test Angularovog buildera za jedinične testove: `ng test` se na isti način pokreće pod js-debug, a builder dobija Baku Vitest konfiguraciju (jedan radni proces, bez vremenskih ograničenja) preko konfiguracije projekta.',
            '**Debaguj** Karma test Angularovih buildera: Karma se pokreće bez sopstvenog pregledača, a zatim JavaScript debager otvara stranicu Karme u Chromeu; specifikacije se tako izvršavaju u pregledaču koji se debaguje od početka, a tačka prekida u datoteci `.spec.ts` zaustavlja se pre nego što se specifikacija izvrši. Karma ne napušta stranicu dok je pauzirana. Kada se Karma završi, njena stranica se zatvara; zaustavljanje sesije debagovanja završava i Karmu.',
            'Karma bez Angularovih buildera (`karma.conf.js` pokrenut na drugi način) se pokreće, ali se ne debaguje: Karma otvara sopstveni pregledač i izvršava sve specifikacije čim se on poveže.',
          ],
        },
        { type: 'h', text: 'Rezultati' },
        {
          type: 'list',
          items: [
            '**Filter** zadržava testove čije ime, klasa ili datoteka sadrži tekst; **Samo neuspešni** zadržava neuspešne.',
            'Izabrani test prikazuje poruku, stek poziva i ono što je ispisao; lokacija iz steka (`OrderTests.cs:line 15`) otvara datoteku na tom redu. **Enter** ili dvostruki klik otvara sam test.',
            'U editoru se **Pokreni** i **Debaguj** pojavljuju iznad svake test metode i svakog `it` / `test`, s poslednjim rezultatom pored.',
          ],
        },
        {
          type: 'tip',
          text: 'Test koji čeka debager prikazuje **Waiting for debugger attach** u izlazu: zaustavljanje sesije debagovanja ili otkazivanje izvršavanja ga završava.',
        },
        {
          type: 'tip',
          text: 'Eksperimentalni builder za jedinične testove u Angularu 20 nema ni datoteku izveštaja ni filter: izvršava se ceo njegov projekat, a rezultati su samo u izlazu.',
        },
      ],
    },
    coverage,
    ef,
    wf3,
    boards,
    serial,
    native,
    t4,
    profiler,
    aspire,
    scratch,
    notes,
    stack,
    devtools,
    npm,
    trust,
    styles,
    legacy,
    preview,
    prerequisites,
    integrations,
    git,
    groups,
    patterns,
    whitespace,
    migrate,
    notifications,
    outline,
    decompiled,
    languages,
    logs,
    logSources,
    resources,
    plugins: {
      title: 'Dodaci',
      summary:
        'Dodaci donose Baku-u komande, panele, analize i pomoć u editoru; svaki radi zasebno i radi samo ono što ste odobrili.',
      keywords:
        'dodatak dodaci plugin plugins ekstenzija bakuplugin dozvole nalazi analiza sarif codeql sonarqube bezbednost instalacija',
      blocks: [
        {
          type: 'p',
          text: 'Dodaci se instaliraju u **Podešavanja › Dodaci**. Ugrađeni dodaci dolaze uz Baku; ostali se instaliraju iz fascikle ili `.bakuplugin` datoteke. Svaki dodatak je **isključen** dok ga ne uključite, za sebe ili samo za radni prostor aktivne kartice, i pokreće se tek kad zatreba (komanda iz palete, jezik, datoteka radnog prostora, prikazan panel).',
        },
        { type: 'h', text: 'Dozvole' },
        {
          type: 'p',
          text: 'Uključivanje dodatka prikazuje šta traži: programe koje sme da pokrene, servere s kojima sme da se poveže, čitanje ili pisanje radnog prostora, tajne u sistemskom privesku pod sopstvenim imenom, nalaze analize i ukrase editora. Baku odbija sve ostalo. Ažuriranje koje traži više ponovo se odobrava.',
        },
        {
          type: 'list',
          items: [
            'Tajno podešavanje (token) ide pravo u privezak: dodatak može da ga koristi u zahtevima, nikad da ga pročita.',
            'Server unet u podešavanju dodatka (SonarQube, Jira Data Center) može biti u lokalnoj mreži; ostali serveri samo na internetu.',
            'Dodatak koji se sruši ili prestane da odgovara zaustavlja se bez uticaja na Baku; **Pokreni ponovo** ga ponovo pokreće.',
          ],
        },
        { type: 'h', text: 'Prikazi dodataka' },
        {
          type: 'list',
          items: [
            'Prikazi dodatka (Tiketi u Jiri, Stranice u Confluenceu, GitHub, quality gate SonarQubea) pojavljuju se u panelu **Prikazi dodataka**, desno. Kada se dodatak uključi, njegov prvi prikaz se otvori jednom, uz obaveštenje za povratak na njega.',
            'Da ih ponovo otvorite: dugme **Prikazi dodataka** (deo slagalice) u naslovnoj traci, koje ih sve navodi; paleta ({key:commandPalette}, **Prikaz: Jira · Tiketi**…); ili dugmad **Otvori …** dodatka u **Podešavanja › Dodaci**.',
            'Traka deli listu i detalje stavke: prevucite je, ili joj dajte fokus i koristite strelice (Shift: brže; Enter: podrazumevana veličina). **Sakrij listu** (traka prikaza) daje ceo panel detaljima; njegova dugmad ↑ ↓ (ili **Alt+↑** / **Alt+↓**) prelaze na prethodnu ili sledeću stavku. Veličina i ovaj izbor čuvaju se za svaki prikaz.',
          ],
        },
        { type: 'h', text: 'Nalazi' },
        {
          type: 'p',
          text: 'Dodaci za analizu (CodeQL, SonarQube) objavljuju rezultate u panelu **Nalazi**: po ozbiljnosti, pravilu ili datoteci, sa filterima, pomoći za pravilo i koracima od izvora do osetljive tačke. Editor ih podvlači. **Odbacite** nalaz uz razlog: upisuje se u `.baku/analysis.json` u radnom prostoru, da biste ga delili sa timom.',
        },
        {
          type: 'tip',
          text: 'Pisanje dodatka: pogledajte `docs/plugins.md` i primer `examples/plugins/hello`.',
        },
      ],
    },
    ai,
    analysis: {
      title: 'Analiza koda: CodeQL i SonarQube',
      summary:
        'Nalazi bezbednosti i kvaliteta iz CodeQL-a i SonarQube-a u panelu Nalazi, alatima koje ste instalirali.',
      keywords:
        'codeql sonarqube sonarcloud sonar skener bezbednost analiza sarif code scanning github upozorenja quality gate kritična tačka ranjivost nalazi',
      blocks: [
        {
          type: 'p',
          text: 'Dva **ugrađena dodatka**, isključena dok ih ne uključite u **Podešavanja › Dodaci**: **CodeQL** i **SonarQube**. Baku pokreće alate instalirane i licencirane na vašem računaru (CodeQL CLI ili `gh codeql`, `dotnet-sonarscanner`, `sonar-scanner`) i vaš SonarQube server preko njegovog Web API-ja; nikada ih ne prilaže niti preuzima.',
        },
        { type: 'h', text: 'CodeQL' },
        {
          type: 'list',
          items: [
            'CLI je onaj iz podešavanja **CodeQL CLI**, inače `codeql` iz `PATH`-a, inače proširenje GitHub CLI-ja `gh codeql`. **Prikaži korišćeni CLI** daje njegovu verziju.',
            'Jezici: C# (bez kompajliranja, `build-mode none`, ili **praćeno kompajliranje** rešenja) i JavaScript / TypeScript, podrazumevano oni iz radnog prostora. Skup upita: podrazumevani, proširena bezbednost, ili bezbednost i kvalitet, plus vaši paketi ili `.ql` fajlovi.',
            'Pokrenite **CodeQL: Napravi ili osveži bazu**, zatim **CodeQL: Analiziraj radni prostor** iz palete. Baza ostaje u kešu dodatka, po radnom prostoru i jeziku; baza koja nedostaje se prvo pravi. **Analiziraj izmenjene fajlove** prikazuje samo nalaze fajlova izmenjenih od poslednjeg komita (i od grane iz njegovog podešavanja).',
            'Izvršavanje je u panelu **Izlaz** (kanal CodeQL); **Zaustavi**, stavka statusne trake ili **Otkaži analizu** ga zaustavlja sa njegovim procesima.',
            'Svaki nalaz prikazuje pomoć pravila i njegove **tokove podataka**: korake od izvora do odredišta, svaki otvara svoje mesto.',
          ],
        },
        { type: 'h', text: 'GitHub code scanning' },
        {
          type: 'p',
          text: '**CodeQL: Prikaži GitHub code scanning upozorenja** navodi otvorena upozorenja repozitorijuma (tekuća grana, inače podrazumevana) pored lokalnih nalaza, nalogom dodatka **GitHub** (**Podešavanja › Dodaci**) ili tokenom iz podešavanja dodatka. Upozorenje se može odbaciti (lažno pozitivan, neće biti ispravljeno, koristi se u testovima) ili ponovo otvoriti na GitHub-u.',
        },
        { type: 'h', text: 'SonarQube i SonarCloud' },
        {
          type: 'list',
          items: [
            'Podešavanja: server (podrazumevano SonarCloud) i njegova organizacija, korisnički token (čuva se u sistemskom privesku ključeva), ključ projekta (čita se iz `sonar-project.properties` ili `SonarQube.Analysis.xml` kada je prazan), grana ili pull request (podrazumevano tekuća grana).',
            '**SonarQube: Osveži probleme i quality gate** prikazuje otvorene probleme i kritične tačke za pregled u panelu Nalazi, quality gate u statusnoj traci i u panelu **Prikazi dodataka**.',
            'Na problemu: **Prihvati**, **Označi kao lažno pozitivan**, **Dodeli**; na kritičnoj tački: **Pregled** (bezbedno, ispravljeno, potvrđeno). Izmena se pravi na serveru, posle potvrde.',
            '**SonarQube: Pokreni analizu** izvršava `dotnet sonarscanner begin`, `dotnet build`, `dotnet sonarscanner end` za rešenje (inače `sonar-scanner`), čeka da je server obradi, zatim osvežava.',
          ],
        },
        {
          type: 'tip',
          text: 'Token nikada ne stiže do dodatka: Baku ga stavlja u zahteve i u `SONAR_TOKEN` za skenere. Za dozvole pogledajte [Dodaci](#plugins).',
        },
      ],
    },
    commands: {
      title: 'Paleta komandi',
      summary: 'Sve radnje Bakua, na dohvat tastature: {key:commandPalette}.',
      keywords: 'paleta komanda komande pretraga radnja prečica tastatura',
      blocks: [
        {
          type: 'p',
          text: '**Paleta komandi** okuplja radnje Bakua: otvaranje radnog prostora, upravljanje karticama, prikaz panela, otvaranje pomoći… Svaka komanda prikazuje svoju prečicu kada je ima.',
        },
        {
          type: 'steps',
          items: [
            'Otvorite je pomoću {key:commandPalette} (ista prečica je zatvara).',
            'Ukucajte nekoliko slova: ne moraju da idu jedno za drugim, akcenti i velika slova se zanemaruju, a počeci reči se više računaju („pp” pronalazi **Prikaži panel**).',
            'Izaberite strelicama, pa **Enter**; **Esc** zatvara paletu.',
          ],
        },
        {
          type: 'list',
          items: [
            'Bez pretrage, komande su razvrstane po grupama: Radni prostor, Prikaz, Pomoć.',
            'Paleta pronalazi i fajlove: {key:quickOpen} je otvara na fajlovima radnog prostora, a `>` otkucan na početku vraća na komande ([Idi na fajl](#editor)).',
            'Komanda koja nije dostupna (na primer **Sledeća kartica** sa samo jednom karticom) se ne nudi.',
          ],
        },
        {
          type: 'tip',
          text: 'Sve prečice su navedene u [Prečicama tastature](#shortcuts).',
        },
      ],
    },
    appearance: {
      title: 'Izgled i jezik',
      summary:
        'Svetle i tamne teme, boja naglaska, gustina, veličina teksta, animacije, godišnja doba i praznici, i jezik interfejsa.',
      keywords:
        'tema teme tamna svetla sistemski darcula one dark nord solarized github visual studio intellij visok kontrast naglasak boja gustina font veličina tekst zum fokus animacije pokret godišnja doba praznici božić nova godina uskrs zima proleće leto jesen sneg latice svici lišće vatromet logo kapa šešir pravoslavni hemisfera jezik francuski engleski srpski podešavanja',
      blocks: [
        {
          type: 'p',
          text: 'Izgled se podešava u **Podešavanjima** ({key:settings}), odeljci **Izgled** i **Pristupačnost**. Svaka promena se odmah primenjuje.',
        },
        { type: 'h', text: 'Teme' },
        {
          type: 'list',
          items: [
            '**Režim**: Sistemski (prati svetlo ili tamno podešavanje sistema), Tamni ili Svetli. Za svaki režim se bira jedna tema.',
            '**Tamne teme**: Baku tamna, Darcula, One Dark, Nord, Solarized tamna, GitHub tamna, Visual Studio tamna, Godišnja doba, tamna, Visok kontrast, tamna.',
            '**Svetle teme**: Baku svetla, IntelliJ svetla, GitHub svetla, Solarized svetla, Visual Studio svetla, Godišnja doba, svetla, Visok kontrast, svetla.',
            '**Sistemski visoki kontrast**: kada macOS ili Windows zatraži veći kontrast, tema visokog kontrasta zamenjuje izabranu.',
          ],
        },
        { type: 'h', text: 'Godišnja doba i praznici' },
        {
          type: 'p',
          text: 'Kao „dudl”, Baku prati kalendar: **Božić** (od 1. do 29. decembra), **Nova godina** (od 30. decembra do 2. januara), **Uskrs** (od Cveti do Uskrsnog ponedeljka), a između praznika godišnje doba: **zima**, **proleće**, **leto**, **jesen** (od dana ravnodnevice ili solsticija).',
        },
        {
          type: 'list',
          items: [
            '**Godišnja doba, tamna** i **Godišnja doba, svetla**: teme čije se boje menjaju s prilikom (jela i božikovina za Božić, ponoćno plava i zlatna za Novu godinu, trešnjin cvet u proleće…). Prati ih nenametljivo **animirano nebo**: sneg koji se sleže na dnu prozora, konfete i vatromet, latice, svici ili opalo lišće, koje miš razmiče; s vremena na vreme neko prođe.',
            '**Sezonski logo**: bez obzira na temu, logo na naslovnoj traci i na početnoj stranici nosi dodatak prilike (kapu Deda Mraza, šešir za proslavu, zečje uši, vunenu kapu, venac od cveća, slameni šešir, beretku).',
            '**Prilika**: prema datumu, ili ona koju izaberete, tokom cele godine. Južna **hemisfera**: obrnuta godišnja doba. Pravoslavni **kalendar praznika**: Uskrs po julijanskom kalendaru, Božić 7. januara.',
            'Na Božić, Novu godinu i Uskrs i prvog dana svakog godišnjeg doba, teme „Godišnja doba” vam jednom upute čestitku. Nebo se nikada ne pokreće bez animacija; podešavanje **Animirano nebo** ga zaustavlja i zadržava boje. Tu se krije i poneko iznenađenje: na vama je da ga pronađete.',
          ],
        },
        { type: 'h', text: 'Boje i udobnost' },
        {
          type: 'list',
          items: [
            '**Boja naglaska**: boja teme ili prilagođena boja, za dugmad, izbor i fokus. Teme visokog kontrasta zadržavaju svoju.',
            '**Gustina**: visina redova u stablima i listama (zbijeno, normalno ili prozračno).',
            '**Font i veličina koda**: za editor, terminal i razlike.',
            '**Veličina teksta**: uvećava ceo interfejs, tekst, ikone i razmake.',
          ],
        },
        { type: 'h', text: 'Pristupačnost' },
        {
          type: 'list',
          items: [
            'Sve radi tastaturom; **Pojačan fokus** iscrtava debeo okvir oko aktivnog elementa.',
            '**Animacije**: isključite ih ovde; isključene su i kada sistem traži smanjenje pokreta.',
          ],
        },
        { type: 'h', text: 'Jezik' },
        {
          type: 'p',
          text: 'Baku govori **francuski**, **engleski** i **srpski** (latinica). Pri prvom pokretanju uzima jezik sistema ako je dostupan, inače engleski; promena u Podešavanjima je trenutna, uključujući pomoć. Meniji i prozori samog editora koda (kontekstni meni, pretraga, brzi pregled, oblačići) prelaze na novi jezik pri sledećem pokretanju Bakua; na srpskom, najređi ostaju na engleskom.',
        },
      ],
    },
    shortcuts: {
      title: 'Prečice tastature',
      summary:
        'Prečice Bakua, Ridera ili Visual Studija, sa tasterima vašeg sistema, i vaše sopstvene.',
      keywords:
        'prečica prečice tastatura tasteri kombinacija akord pokret skup rider visual studio vs code intellij resharper prilagodi',
      blocks: [
        {
          type: 'p',
          text: 'Prečice se prikazuju sa tasterima vašeg sistema: Ctrl na Windowsu i Linuxu, ⌘ na macOS-u. Ova tabela prati izabrani skup prečica i vaše sopstvene tastere.',
        },
        { type: 'h', text: 'Skupovi prečica' },
        {
          type: 'list',
          items: [
            '**Baku**: tasteri VS Code-a, koje uređivač koristi.',
            '**Rider**: podrazumevani skup JetBrains Ridera (Windows i Linux, i njegova macOS varijanta): idi na deklaraciju, pronađi upotrebe, preimenuj, dupliraj liniju, izgradi rešenje…',
            '**Visual Studio**: skup Visual Studija 2022, sa akordima (dve kombinacije zaredom, za komentarisanje ili preimenovanje).',
          ],
        },
        {
          type: 'p',
          text: 'Skup se bira pri prvom pokretanju, na početnoj stranici, a zatim bilo kada u **Podešavanjima** ({key:settings}), odeljak **Prečice tastature**. Uređivač, meniji, paleta ({key:commandPalette}) i ova pomoć odmah ga prate.',
        },
        { type: 'shortcuts' },
        { type: 'h', text: 'Vaše sopstvene prečice' },
        {
          type: 'steps',
          items: [
            'U **Podešavanjima**, odeljak **Prečice tastature**, potražite komandu po imenu ili po tasterima.',
            'Kliknite na olovku, pa pritisnite novu kombinaciju; druga kombinacija odmah posle pravi akord. **Enter** potvrđuje, **Escape** otkazuje.',
            'Upozorenje označava tastere koji su već zauzeti na istom mestu (uređivač, pregledač, terminal ili svuda). Krstić uklanja prečicu; strelica vraća prečicu iz skupa.',
          ],
        },
        {
          type: 'tip',
          text: 'Vaše prečice ostaju kada promenite skup. Prethodna i sledeća pozicija rade bilo gde u prozoru, ne samo u editoru.',
        },
      ],
    },
    releases: {
      title: 'Beleške o izdanju',
      summary: 'Novine i ispravke svake verzije Bakua.',
      keywords: 'verzija verzije novine ispravke izmene ažuriranje dnevnik changelog',
      blocks: [
        {
          type: 'p',
          text: 'Posle ažuriranja, Baku jednom pri pokretanju prikazuje ove beleške; **Zatvori i ne prikazuj više** ih preskače za sledeće verzije. I dalje su dostupne ovde.',
        },
        {
          type: 'p',
          text: '**Licence i komponente** (Podešavanja › O programu): komponente koje Baku sadrži, preuzima ili koristi sa računara, i npm biblioteke i Rust krejtovi od kojih je napravljen, svaki sa svojom licencom, sa filterom po licenci.',
        },
        {
          type: 'p',
          text: '**Ažuriranja**: Baku pri pokretanju, a zatim redovno, proverava da li je nova verzija objavljena na GitHub-u (nalog nije potreban). Tada se u naslovnoj traci pojavljuje značka: klik prikazuje verziju i njene beleške i nudi preuzimanje i instalaciju. Instalacioni program se proverava (SHA-256 otisak i potpis) pre pokretanja; bez ispravnog potpisa se odbija.',
        },
        { type: 'releases' },
      ],
    },
  },
};
