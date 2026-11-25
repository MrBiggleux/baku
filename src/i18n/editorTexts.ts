// Texts only the editor uses (its typing aids: configuration keys, packages, connection strings,
// cron, formats, translations, values): the French reference fills `fr.assist` here, imported
// by the editor facade (src/editor/index.ts, a lazy chunk), so that these texts are not parsed
// at start-up. The other languages are loaded on demand and carry their own copy.
import { fr } from './locales/fr';
import { assist } from './locales/fr/assist';

Object.assign(fr.assist, assist);
