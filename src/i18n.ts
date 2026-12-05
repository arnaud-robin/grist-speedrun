// Language of the page: French for any fr-* browser, English otherwise.
// `?lang=fr|en` forces it, and the header link remembers the choice.
export type Lang = 'fr' | 'en';

function detect(): Lang {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'fr' || q === 'en') return q;
  try {
    const saved = localStorage.getItem('gs.lang');
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {}
  return (navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export const lang: Lang = detect();
export const t = (fr: string, en: string) => (lang === 'fr' ? fr : en);

export function switchLang() {
  const next: Lang = lang === 'fr' ? 'en' : 'fr';
  try { localStorage.setItem('gs.lang', next); } catch {}
  const u = new URL(location.href);
  u.searchParams.delete('lang');
  location.href = u.toString();
}
