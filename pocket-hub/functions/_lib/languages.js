/* Languages offered by Aiva in-app translation. Must match LANG in public/app.js (checked by test/hub-test.mjs). */
export const SOURCES = new Set(['auto', 'en', 'ckb', 'ku', 'ar', 'tr', 'fa', 'de', 'fr', 'es', 'it', 'zh-CN', 'ru', 'pt',
  'ja', 'hi', 'ko', 'nl', 'pl', 'uk', 'ur', 'bn', 'id', 'sv', 'el', 'vi']);
export const TARGETS = new Set([...SOURCES].filter((c) => c !== 'auto'));

/* Speech recognition (Aiva voice, Workers AI Whisper) language codes. Kurdish has no Whisper model, so it is absent:
   the app tells the user to type instead of sending audio that cannot be recognised. */
export const SPEECH = {
  en: 'en', ar: 'ar', tr: 'tr', fa: 'fa', de: 'de', fr: 'fr', es: 'es', it: 'it', 'zh-CN': 'zh', ru: 'ru', pt: 'pt',
  ja: 'ja', hi: 'hi', ko: 'ko', nl: 'nl', pl: 'pl', uk: 'uk', ur: 'ur', bn: 'bn', id: 'id', sv: 'sv', el: 'el', vi: 'vi'
};
