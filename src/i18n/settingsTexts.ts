// Texts only the .NET Framework diagnostic of Settings › Prerequisites uses: the English reference
// fills `en.netfx.diagnostic` here (now, or when English loads), imported by that page (a lazy
// chunk), so that the English chunk stays small (as i18n/editorTexts.ts for the editor). The other
// languages carry their own copy.
import { extendLanguage } from './index';
import { netfxDiagnostic } from './locales/en/netfxDiagnostic';

extendLanguage('en', (en) => Object.assign(en.netfx.diagnostic, netfxDiagnostic));
