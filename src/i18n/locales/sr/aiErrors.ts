import type { aiErrors as reference } from '../fr/aiErrors';

export const aiErrors: typeof reference = {
  aiDisabled: 'AI je isključen na ovom računaru (promenljiva {subject}).',
  aiKeyMissing: 'Nema API ključa za {subject}: dodajte ga u Podešavanja › AI.',
  aiKeyRejected: '{subject} je odbio API ključ: proverite ga u Podešavanja › AI.',
  aiKeystore: 'Sistemski privezak nije dostupan: ključ nije mogao da se pročita ni sačuva.',
  aiBusy:
    '{subject} je preopterećen ili je dostignuto ograničenje zahteva: pokušajte ponovo za trenutak.',
  aiContextExceeded:
    'Zahtev premašuje kontekst modela {subject}: uklonite oznake konteksta, započnite novi razgovor ili ga povećajte u lokalnom serveru (LM Studio: Context Length; Ollama: num_ctx).',
  aiModelMissing:
    'Model „{subject}” nije pronađen: preuzmite ga ili učitajte, ili izaberite drugi u Podešavanja › AI.',
  aiServerUnreachable:
    'Server modela ne odgovara na „{subject}”: pokrenite ga (LM Studio: Developer › Start Server; Ollama: otvorite aplikaciju) ili ispravite adresu u Podešavanja › AI.',
  aiRefused: 'Model je odbio da odgovori ({subject}).',
  aiProvider: '{subject} je odgovorio greškom.',
  copilotMissing: 'GitHub Copilot CLI nije pronađen: instalirajte ga (vidi Podešavanja › AI).',
  copilotLogin:
    'GitHub Copilot CLI nije prijavljen: koristite „Prijavi se” u Podešavanja › AI ili pokrenite `copilot login` u terminalu.',
  processFailed: '{subject} nije uspeo.',
  specReviewBase:
    'Osnovna grana nije pronađena ({subject}): unesite je u pregledu (origin/main, main…).',
  specReviewNoChanges:
    'Nema izmena u odnosu na {subject}: proširite obuhvat (fascikla, celo rešenje).',
  specReviewNoRequirements: 'U specifikaciji nije pronađen nijedan zahtev.',
};
