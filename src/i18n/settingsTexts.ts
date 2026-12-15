// Texts only the .NET Framework diagnostic of Settings › Prerequisites uses: the French reference
// fills `fr.netfx.diagnostic` here (now, or when French loads), imported by that page (a lazy
// chunk), so that the French chunk stays small (as i18n/editorTexts.ts for the editor). The other
// languages carry their own copy.
import { extendLanguage } from './index';
import { netfxDiagnostic } from './locales/fr/netfxDiagnostic';

extendLanguage('fr', (fr) => Object.assign(fr.netfx.diagnostic, netfxDiagnostic));
