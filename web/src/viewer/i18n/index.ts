/** 画面の言語。ブラウザーの設定に合わせ、対応していなければ英語にする。選んだ言語は覚える。?lang=ja のように URL でも選べる。英語のほかは、選んだときに読み込む */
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
/** ブラウザーの言語（ja-JP, zh-TW, pt-BR など）に当たる物。中国語は、地域か文字の指定で繁体字と簡体字を分ける */
function match(tag: string): Lang | undefined {
  const [main, ...rest] = tag.toLowerCase().split('-');
  if (main === 'zh') return rest.includes('hant') || (!rest.includes('hans') && rest.some((r) => ['tw', 'hk', 'mo'].includes(r))) ? 'zh-Hant' : 'zh-Hans';
  return known(main) ? main : undefined;
}
/** 始めの言語。URL の指定、前に選んだ言語、ブラウザーの言語（好みの順）、英語の順 */
export function firstLang(query: URLSearchParams): Lang {
  let kept: string | null = null;
  try { kept = localStorage.getItem(KEY); } catch { /* 読めない */ }
  return [query.get('lang'), kept].find(known) ?? (navigator.languages ?? [navigator.language]).map(match).find((x) => x !== undefined) ?? 'en';
}
