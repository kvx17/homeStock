import { createI18n } from 'vue-i18n';
import en from './locales/en.json';
import sk from './locales/sk.json';

const browser = navigator.language.toLowerCase().startsWith('sk') ? 'sk' : 'en';

export const i18n = createI18n({
  legacy: false,
  locale: localStorage.getItem('hs_locale') || browser,
  fallbackLocale: 'en',
  messages: { en, sk },
});
