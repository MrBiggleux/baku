import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  unknown: 'Neočekivana greška ({subject}).',
  withDetail: '{message} ({detail})',
  'not-found': 'Nije pronađeno: {subject}.',
  'permission-denied': 'Pristup odbijen: {subject}.',
  'invalid-data': 'Nečitljiv sadržaj: {subject}.',
  cancelled: 'Operacija otkazana ({subject}).',
  'invalid-pattern': 'Neispravan obrazac pretrage: {subject}.',
  io: 'Čitanje ili pisanje nije moguće: {subject}.',
  internal: 'Interna greška ({subject}).',
  bare: {
    'not-found': 'Fajl ili fascikla nisu pronađeni.',
    'permission-denied': 'Sistem je odbio pristup.',
    'invalid-data': 'Nečitljiv sadržaj (kodiranje ili format).',
    cancelled: 'Operacija otkazana.',
    'invalid-pattern': 'Neispravan obrazac pretrage.',
    io: 'Greška pri čitanju ili pisanju.',
    internal: 'Interna greška.',
  },
};
