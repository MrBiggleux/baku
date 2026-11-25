// Vitest: the texts of every UI language loaded before the tests (the app loads the one in use
// before its first render, i18n/languages.ts).
import { LANGUAGES, loadLanguage } from './i18n';

await Promise.all(LANGUAGES.map((language) => loadLanguage(language.code)));
