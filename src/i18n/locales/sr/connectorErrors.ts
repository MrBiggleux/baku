import type { connectorErrors as reference } from '../fr/connectorErrors';

export const connectorErrors: typeof reference = {
  unknownConnector: 'Nepoznata integracija: {subject}.',
  disabled: 'Integracija je isključena: {subject}.',
  unknownAction: 'Ovu operaciju ({subject}) Bestiaire kit još ne podržava.',
  notConfigurable: 'Ova integracija nema podešavanja ({subject}).',
  invalidInput: 'Vrednost nedostaje ili nije ispravna: {subject}.',
  noSite:
    'Nijedan sajt ni nalog nije podešen za {subject}: dodajte ga u Podešavanja › Integracije.',
  unknownSite: 'Nepoznat sajt ili nalog: {subject}.',
  siteNotConfigured: 'Ovaj sajt nije podešen: {subject}.',
  duplicateSite: 'Dva sajta imaju isti identifikator: {subject}.',
  invalidReference: 'Neprepoznata referenca: {subject}.',
  unrecognizedUrl: 'Ova adresa nije ni tiket ni stranica: {subject}.',
  shortLink: 'Kratka Confluence veza, nečitljiva bez pregledača: {subject}.',
  issueNotFound: 'Tiket nije pronađen ili nije vidljiv ovom nalogu: {subject}.',
  pageNotFound: 'Stranica nije pronađena ili nije vidljiva ovom nalogu: {subject}.',
  accountRequired: 'Ova operacija zahteva nalog ({subject}).',
  unexpectedResponse: 'Neočekivan odgovor servera {subject}.',
  keyringUnavailable:
    'Sistemski privezak ključeva nije dostupan: token nije mogao da se pročita ni sačuva.',
  pullRequestNotFound: 'Pull request nije pronađen: {subject}.',
  missingScope: 'Tokenu nedostaje potreban opseg: {subject}.',
  ssoRequired: 'Organizacija traži da se token odobri za njen SSO ({subject}).',
  ownPullRequest: 'Ne možete odobriti sopstveni pull request.',
  deviceCodeExpired: 'Kod za prijavu je istekao: počnite ponovo.',
  authorizationDenied: 'Prijava je odbijena na GitHub stranici.',
  deviceFlowDisabled: 'Prijava kodom nije uključena za ovu aplikaciju.',
  invalidUrl: 'Neispravna adresa: {subject}.',
  blocked:
    'Lokalna ili privatna adresa je odbijena ({subject}): za server lokalne mreže uključite „Lokalna mreža” u njegovim podešavanjima.',
  tokenRejected: '{subject} je odbio akreditive.',
  forbidden: '{subject} je odbio pristup.',
  notFound: 'Adresa ili resurs nisu pronađeni na {subject}.',
  rateLimited: 'Dostignuto ograničenje zahteva na {subject}: pokušajte ponovo za trenutak.',
  api: '{subject} je vratio grešku.',
  failed: 'Integracija nije uspela.',
};
