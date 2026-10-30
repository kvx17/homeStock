import { createI18n } from 'vue-i18n';
import en from './locales/en.json';

// UI is English-only. Product names and other user/catalog content may still be Slovak.
localStorage.removeItem('hs_locale');

export const i18n = createI18n({
  legacy: false,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en },
});
