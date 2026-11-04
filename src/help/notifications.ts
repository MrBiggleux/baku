// Help topic of the notification centre (issue #68), in the three languages (same blocks,
// checked by help.test.ts), used by fr.ts, en.ts and sr.ts.
import type { HelpTopicContent } from './types';

export const fr: HelpTopicContent = {
  title: 'Notifications',
  summary:
    'La cloche de la barre d’état : l’historique des builds, des tests, du débogage, de l’IA, des plugins et des mises à jour.',
  keywords:
    'notifications cloche historique non lues lu marquer filtrer niveau erreur avertissement information réussite build génération tests débogage ia plugin mise à jour toast message',
  blocks: [
    {
      type: 'p',
      text: 'La **cloche**, au bout de la [barre d’état](#start), garde l’historique des événements clés : la fin d’une génération ou d’une série de [tests](#tests), la fin d’une session de [débogage](#debug), un échec de l’[assistant IA](#ai), les messages des [plugins](#plugins), une nouvelle version. Son badge compte les notifications non lues, en rouge quand il y a une erreur.',
    },
    {
      type: 'list',
      items: [
        'Chaque notification dit son **niveau** (icône), son **message**, sa **source** (projet, espace de travail) et son **heure** ; **Afficher le détail** déplie le texte complet (sortie d’un outil, erreur du moteur).',
        'Son **bouton d’action** mène là où agir : la liste d’erreurs, les tests, la console, l’assistant, la mise à jour.',
        'Les **filtres** du haut gardent un seul niveau : erreurs, avertissements, informations ou réussites, avec leur nombre.',
      ],
    },
    { type: 'h', text: 'Lu ou non lu' },
    {
      type: 'list',
      items: [
        'À la fermeture du panneau, les informations et les réussites deviennent lues ; les **erreurs** et les **avertissements** restent non lus jusqu’à ce que vous les marquiez (coche d’une ligne), lanciez leur action ou choisissiez **Tout marquer comme lu**.',
        'La corbeille vide l’historique ; la croix d’une ligne la retire. L’historique est gardé d’une session à l’autre (300 notifications au plus).',
        'Clavier : la cloche s’ouvre avec **Entrée**, **Tab** parcourt le panneau, **Échap** le ferme et rend le focus à la cloche.',
      ],
    },
    {
      type: 'tip',
      text: 'Les confirmations passagères (« Copié ») restent de simples messages en bas à droite, sans entrer dans l’historique. Une génération ou des tests en échec ont aussi leur message, avec le même bouton.',
    },
  ],
};

export const en: HelpTopicContent = {
  title: 'Notifications',
  summary:
    'The bell of the status bar: the history of builds, tests, debugging, AI, plugins and updates.',
  keywords:
    'notifications bell history unread read mark filter level error warning information success build tests debugging ai plugin update toast message',
  blocks: [
    {
      type: 'p',
      text: 'The **bell**, at the end of the [status bar](#start), keeps the history of the key events: the end of a build or of a [test](#tests) run, the end of a [debugging](#debug) session, a failure of the [AI assistant](#ai), the messages of the [plugins](#plugins), a new version. Its badge counts the unread notifications, red when there is an error.',
    },
    {
      type: 'list',
      items: [
        'Each notification shows its **level** (icon), its **message**, its **source** (project, workspace) and its **time**; **Show details** unfolds the full text (output of a tool, engine error).',
        'Its **action button** leads where to act: the Error List, the tests, the console, the assistant, the update.',
        'The **filters** at the top keep one level: errors, warnings, information or successes, with their number.',
      ],
    },
    { type: 'h', text: 'Read or unread' },
    {
      type: 'list',
      items: [
        'When the panel closes, information and successes become read; **errors** and **warnings** stay unread until you mark them (check mark of a line), run their action or choose **Mark all as read**.',
        'The bin clears the history; the cross of a line removes it. The history is kept from one session to the next (300 notifications at most).',
        'Keyboard: the bell opens with **Enter**, **Tab** goes through the panel, **Escape** closes it and gives the focus back to the bell.',
      ],
    },
    {
      type: 'tip',
      text: 'Passing confirmations ("Copied") stay simple messages at the bottom right, out of the history. A failed build or failed tests also get their message, with the same button.',
    },
  ],
};

export const sr: HelpTopicContent = {
  title: 'Obaveštenja',
  summary:
    'Zvonce u statusnoj traci: istorija izgradnji, testova, otklanjanja grešaka, AI, dodataka i ažuriranja.',
  keywords:
    'obaveštenja zvonce istorija nepročitano pročitano označi filter nivo greška upozorenje informacija uspeh izgradnja testovi otklanjanje grešaka ai dodatak ažuriranje poruka',
  blocks: [
    {
      type: 'p',
      text: '**Zvonce**, na kraju [statusne trake](#start), čuva istoriju ključnih događaja: kraj izgradnje ili pokretanja [testova](#tests), kraj sesije [otklanjanja grešaka](#debug), neuspeh [AI asistenta](#ai), poruke [dodataka](#plugins), novu verziju. Njegova značka broji nepročitana obaveštenja, crvena kada postoji greška.',
    },
    {
      type: 'list',
      items: [
        'Svako obaveštenje pokazuje svoj **nivo** (ikona), **poruku**, **izvor** (projekat, radni prostor) i **vreme**; **Prikaži detalje** otvara ceo tekst (izlaz alata, greška mašine).',
        'Njegovo **dugme za radnju** vodi tamo gde treba delovati: lista grešaka, testovi, konzola, asistent, ažuriranje.',
        '**Filteri** na vrhu zadržavaju jedan nivo: greške, upozorenja, informacije ili uspehe, sa njihovim brojem.',
      ],
    },
    { type: 'h', text: 'Pročitano ili ne' },
    {
      type: 'list',
      items: [
        'Kada se panel zatvori, informacije i uspesi postaju pročitani; **greške** i **upozorenja** ostaju nepročitani dok ih ne označite (kvačica reda), pokrenete njihovu radnju ili izaberete **Označi sve kao pročitano**.',
        'Korpa briše istoriju; krstić reda ga uklanja. Istorija se čuva od jedne sesije do druge (najviše 300 obaveštenja).',
        'Tastatura: zvonce se otvara tasterom **Enter**, **Tab** prolazi kroz panel, **Escape** ga zatvara i vraća fokus zvoncetu.',
      ],
    },
    {
      type: 'tip',
      text: 'Prolazne potvrde („Kopirano”) ostaju obične poruke dole desno, van istorije. Neuspela izgradnja ili testovi takođe dobijaju svoju poruku, sa istim dugmetom.',
    },
  ],
};
