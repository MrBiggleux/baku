import type { Messages } from '../../index';

export const trust: Messages['trust'] = {
  title: 'Da li verujete kodu iz ovog foldera?',
  attached: 'Priključeni folderi',
  intro:
    'Izgradnja, testovi, otklanjanje grešaka i pomoć pri kodiranju pokreću ono što folder sadrži: ciljeve izgradnje, skripte, dodatke. Verujte mu samo ako znate odakle potiče.',
  restrictedMeans:
    'U ograničenom režimu možete sve da čitate, pretražujete i menjate; ništa iz foldera se ne pokreće.',
  parent: 'Veruj i ostalim projektima iz {path}',
  trust: 'Veruj ovom folderu',
  restrict: 'Ograničeni režim',
  current: {
    trusted: 'Ovom folderu se veruje: njegov kod sme da se pokrene.',
    restricted: 'Ovaj folder je u ograničenom režimu.',
  },
  failed: 'Odluka nije sačuvana',
  status: 'Ograničeni režim',
  statusTip:
    'Kod iz ovog foldera se ne pokreće: ni izgradnja, ni testovi, ni zadaci, ni terminal, ni puna pomoć pri kodiranju.\nKliknite da biste mu verovali.',
  command: 'Poverenje u ovaj folder…',
  review: 'Poverenje…',
  settings: {
    title: 'Folderi od poverenja',
    desc: 'Baku pokreće kod iz ovih foldera i svega što sadrže. Za folder uklonjen sa liste pitanje se ponovo postavlja.',
    none: 'Još nema foldera: Baku pita kada otvorite neki.',
    trusted: 'Od poverenja',
    restricted: 'Ograničen',
    forget: 'Zaboravi {path}',
  },
};
