// Texts only the editor uses (its typing aids: configuration keys, packages, connection strings,
// cron, formats, translations, values): the French reference fills `fr.assist` here (now, or
// when French loads), imported by the editor facade (src/editor/index.ts, a lazy chunk), so that
// the French chunk stays small. The other languages carry their own copy.
import { extendLanguage } from './index';
import { assist } from './locales/fr/assist';

extendLanguage('fr', (fr) => Object.assign(fr.assist, assist));
