// Texts only the editor uses (its typing aids: configuration keys, packages, connection strings,
// cron, formats, translations, values): the English reference fills `en.assist` here (now, or
// when English loads), imported by the editor facade (src/editor/index.ts, a lazy chunk), so that
// the English chunk stays small. The other languages carry their own copy.
import { extendLanguage } from './index';
import { assist } from './locales/en/assist';

extendLanguage('en', (en) => Object.assign(en.assist, assist));
