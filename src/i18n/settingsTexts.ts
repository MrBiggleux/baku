// Texts only the .NET Framework diagnostic of Settings › Prerequisites uses: the French reference
// fills `fr.netfx.diagnostic` here, imported by that page (a lazy chunk), so that these texts are
// not parsed at start-up (as i18n/editorTexts.ts for the editor). The other languages are loaded
// on demand and carry their own copy.
import { fr } from './locales/fr';
import { netfxDiagnostic } from './locales/fr/netfxDiagnostic';

Object.assign(fr.netfx.diagnostic, netfxDiagnostic);
