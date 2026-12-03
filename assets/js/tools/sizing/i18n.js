/**
 * PV Sizing Calculator — adapter to the shared YMP Electric i18n core.
 * Keeps the Sizing modules' original API (t, getLang, getLocale) while every
 * key resolves to the "sz." namespace registered in ./strings.js.
 */
import { t as translate, getLang, LOCALES } from '../../i18n.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

export { getLang };
export const getLocale = () => LOCALES[getLang()];
export const t = (key, params) => translate(`sz.${key}`, params);
