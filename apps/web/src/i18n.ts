import { createI18n } from 'vue-i18n';
import en from './locales/en.json';
import sk from './locales/sk.json';

export type AppLocale = 'en' | 'sk';

/** Default UI language is always English unless the user explicitly chose one. */
const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('hs_locale') : null;
const initial: AppLocale = saved === 'sk' ? 'sk' : 'en';

export const i18n = createI18n({
  legacy: false,
  locale: initial,
  fallbackLocale: 'en',
  messages: { en, sk },
});

export function setAppLocale(locale: AppLocale) {
  i18n.global.locale.value = locale;
  localStorage.setItem('hs_locale', locale);
}
