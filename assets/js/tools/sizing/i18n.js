import { t as translate, getLang, LOCALES } from '../../i18n.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

export { getLang };
export const getLocale = () => LOCALES[getLang()];
export const t = (key, params) => translate(`sz.${key}`, params);
