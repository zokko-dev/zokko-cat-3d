/** 画面の言語。始めは英語で、選んだ言語を覚える。?lang=ja のように URL でも選べる。英語のほかは、選んだときに読み込む */
import { en, type Words } from './en';

export const LANGS = { en: 'English', ja: '日本語', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', ko: '한국어', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português' } as const;
export type Lang = keyof typeof LANGS;
const FILES: Record<Exclude<Lang, 'en'>, () => Promise<{ words: Words }>> = {
  ja: () => import('./ja'), 'zh-Hans': () => import('./zh-Hans'), 'zh-Hant': () => import('./zh-Hant'), ko: () => import('./ko'), es: () => import('./es'), fr: () => import('./fr'), de: () => import('./de'), pt: () => import('./pt'),
};
const KEY = 'kiji.lang', known = (x: string | null): x is Lang => x !== null && Object.hasOwn(LANGS, x);

/** いまの言語と、その文言 */
export let lang: Lang = 'en';
export let t: Words = en;

/** 言語を替える。読めなければ、今の言語のまま失敗を投げる */
export async function setLang(to: Lang, keep = false): Promise<void> {
  t = to === 'en' ? en : (await FILES[to]()).words;
  lang = document.documentElement.lang = to;
  if (keep) try { localStorage.setItem(KEY, to); } catch { /* 保存を断るブラウザーでは、覚えないだけ */ }
}
/** 始めの言語。URL の指定、前に選んだ言語、英語の順 */
export function firstLang(query: URLSearchParams): Lang {
  let kept: string | null = null;
  try { kept = localStorage.getItem(KEY); } catch { /* 読めない */ }
  return [query.get('lang'), kept].find(known) ?? 'en';
}
