// Screens, timer, penalties, random challenge and keyboard navigation.
import { lang, t, switchLang } from './i18n';
import { LEVELS, isMac, type Level, type Mission, type Step } from './levels';
import { mount, type Session } from './grist';

const CLICK_PENALTY = 5;
const SKIP_PENALTY = 30;
const HINT_DELAY = 8000;

// ---------- Tiny DOM helper ----------
type Child = Node | string | null | undefined | false;
function h(tag: string, attrs: Record<string, any> = {}, ...children: (Child | Child[])[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c as any);
  return el;
}
const app = document.getElementById('app')!;
const fmt = (s: number) => (lang === 'fr' ? s.toFixed(1).replace('.', ',') : s.toFixed(1)) + ' s';

// ---------- Storage ----------
type Best = { time: number; stars: number };
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('gs.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k: string, v: any) { try { localStorage.setItem('gs.' + k, JSON.stringify(v)); } catch {} },
};
const bests = (): Record<string, Best> => store.get('best', {});
function saveBest(id: string, b: Best) {
  const all = bests(), old = all[id];
  const better = !old || b.stars > old.stars || (b.stars === old.stars && b.time < old.time);
  if (better) { all[id] = { time: Math.min(b.time, old?.time ?? Infinity), stars: Math.max(b.stars, old?.stars ?? 0) }; store.set('best', all); }
  else if (b.time < old.time) { all[id] = { ...old, time: b.time }; store.set('best', all); }
  return !old || b.time < old.time;
}
const unlocked = (i: number) => i === 0 || !!bests()[LEVELS[i - 1].id];

// ---------- Keys ----------
const KEY_FR: Record<string, string> = { Enter: 'Entrée', Escape: 'Échap', Delete: 'Suppr', Space: 'Espace', Home: 'Début', End: 'Fin' };
const KEY_SYM: Record<string, string> = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', Backspace: '⌫' };
function keyLabel(k: string) {
  if (k === 'Mod') return isMac ? '⌘' : 'Ctrl';
  if (k === 'Alt') return isMac ? '⌥' : 'Alt';
  if (k === 'Shift') return isMac ? '⇧' : lang === 'fr' ? 'Maj' : 'Shift';
  if (k === 'Ctrl') return isMac ? '⌃ Ctrl' : 'Ctrl';
  if (KEY_SYM[k]) return KEY_SYM[k];
  if (lang === 'fr' && KEY_FR[k]) return KEY_FR[k];
  return k.length === 1 ? k.toUpperCase() : k;
}
function combo(s: string) {
  // "Alt+Shift+-" and "Mod+;" : split on "+" but keep a trailing "+"-less key.
  let parts = s.split(/\+(?=.)/);
  // MacBooks have no Home or End key: they are Fn + ← and Fn + →.
  if (isMac) parts = parts.flatMap((p) => (p === 'Home' ? ['fn', 'ArrowLeft'] : p === 'End' ? ['fn', 'ArrowRight'] : [p]));
  return h('span', { class: 'combo' }, ...parts.map((p) => h('kbd', {}, keyLabel(p))));
}
function renderSteps(steps: Step[]) {
  const out: HTMLElement[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    let n = 1;
    while (steps[i + n] === s) n++;
    if (s.startsWith('type:')) out.push(h('span', { class: 'typed' }, t('tape ', 'type '), h('code', {}, s.slice(5))));
    else if (s.startsWith('menu:')) {
      const [en, fr] = s.slice(5).split('|');
      out.push(h('span', { class: 'typed' }, t('choisis ', 'pick '), h('q', {}, t(fr, en)), t(' (flèches, Entrée)', ' (arrows, Enter)')));
    } else out.push(h('span', {}, combo(s), n > 1 ? h('span', { class: 'times' }, ` ×${n}`) : null));
    i += n - 1;
  }
  return h('span', { class: 'steps' }, ...out.flatMap((e, i) => (i ? [h('span', { class: 'then' }, '›'), e] : [e])));
}

// ---------- Header ----------
function header(extra?: HTMLElement) {
  return h('header', { class: 'top' },
    h('a', { class: 'brand', href: '#', onclick: (e: Event) => { e.preventDefault(); home(); } },
      h('span', { class: 'logo' }, '⚡'), 'Grist ', h('b', {}, 'Speedrun')),
    extra || h('span'),
    h('a', { class: 'lang', href: '#', onclick: (e: Event) => { e.preventDefault(); switchLang(); } }, lang === 'fr' ? 'English' : 'Français'),
  );
}

// ---------- Home ----------
let session: Session | null = null;
let ticker = 0;

// Keyboard outside Grist, as in mouse-is-lava: on the home screen, Enter
// starts the next level, 1 to 7 pick a level, A the random challenge; on the
// results screen, Enter goes on, R replays, Escape goes back to the levels.
// Enter is the focused button's own key; the others are listened to here.
let screenKeys: Record<string, () => void> = {};
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (document.activeElement as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const f = screenKeys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (f) { e.preventDefault(); f(); }
});
const kbdHint = (k: string) => h('kbd', { class: 'btn-kbd' }, k);
const ENTER = () => (lang === 'fr' ? 'Entrée' : 'Enter');
const ESC = () => (lang === 'fr' ? 'Échap' : 'Esc');
function stop() { cancelAnimationFrame(ticker); session?.destroy(); session = null; }

function stars(n: number) { return h('span', { class: 'stars', 'aria-label': `${n}/3` }, '★'.repeat(n), h('span', { class: 'off' }, '★'.repeat(3 - n))); }

function home() {
  stop();
  const b = bests();
  // Next level to play: the first one never finished, else the first one.
  const nextIdx = Math.max(0, LEVELS.findIndex((l) => !b[l.id]));
  const allDone = LEVELS.every((l) => b[l.id]);
  screenKeys = { a: () => random() };
  LEVELS.forEach((l, i) => { if (unlocked(i)) screenKeys[String(i + 1)] = () => play(l); });
  const startBtn = h('button', { class: 'btn', onclick: () => play(LEVELS[nextIdx]) },
    allDone ? t('Rejouer le niveau 1', 'Play level 1 again') : nextIdx === 0 ? t('Commencer au niveau 1', 'Start at level 1') : t(`Continuer au niveau ${nextIdx + 1}`, `Continue at level ${nextIdx + 1}`),
    ' ', kbdHint(ENTER()));
  app.replaceChildren(
    header(),
    h('main', { class: 'home' },
      h('section', { class: 'hero' },
        h('h1', {}, t('La souris, c’est de la lave.', 'The mouse is lava.')),
        h('p', { class: 'lead' }, t(
          'Le speedrun du tableur, dans le vrai Grist. Chaque clic coûte 5 secondes ; le clavier est gratuit.',
          'The spreadsheet speedrun, in the real Grist. Every click costs 5 seconds; the keyboard is free.')),
        h('p', { class: 'sub' }, t(
          'Toutes les méthodes comptent : raccourcis, formules, menus… seule la vitesse change. Les indices montrent le chemin le plus rapide.',
          'Any method counts: shortcuts, formulas, menus… only the speed changes. Hints show the fastest way.')),
        h('div', { class: 'start' }, startBtn),
      ),
      h('section', { class: 'levels' },
        ...LEVELS.map((l, i) => {
          const best = b[l.id], open = unlocked(i);
          return h('button', { class: 'level' + (open ? '' : ' locked'), disabled: !open, onclick: () => play(l) },
            h('span', { class: 'emoji' }, open ? l.emoji : '🔒'),
            h('span', { class: 'num' }, t('Niveau ', 'Level ') + (i + 1), open ? kbdHint(String(i + 1)) : null),
            h('span', { class: 'title' }, l.title),
            h('span', { class: 'skills' }, l.skills),
            h('span', { class: 'meta' },
              stars(best?.stars ?? 0),
              h('span', { class: 'best' }, best ? fmt(best.time) : t(`${l.missions.length} missions · ${l.par} s`, `${l.missions.length} missions · ${l.par} s`))),
          );
        }),
        h('button', { class: 'level random', onclick: () => random() },
          h('span', { class: 'emoji' }, '🎲'),
          h('span', { class: 'num' }, t('Chaque partie est différente', 'Different every game'), kbdHint('A')),
          h('span', { class: 'title' }, t('Défi aléatoire', 'Random challenge')),
          h('span', { class: 'skills' }, t('Une mission tirée au sort dans chaque niveau.', 'One random mission from each level.')),
          h('span', { class: 'meta' }, h('span', { class: 'best' }, b.tout ? t('Record : ', 'Best: ') + fmt(b.tout.time) : '')),
        ),
      ),
      h('section', { class: 'rules' },
        h('div', {}, h('b', {}, '★'), t(' finir le niveau', ' finish the level')),
        h('div', {}, h('b', {}, '★'), t(' sans aucun clic', ' without a single click')),
        h('div', {}, h('b', {}, '★'), t(' battre le temps objectif', ' beat the target time')),
      ),
      h('footer', {}, t(
        'Grist tourne entièrement dans ton navigateur (grist-static) : rien n’est envoyé, rien n’est enregistré.',
        'Grist runs entirely in your browser (grist-static): nothing is sent, nothing is saved.'),
        ' ', h('a', { href: 'https://www.getgrist.com', target: '_blank', rel: 'noopener' }, 'getgrist.com')),
    ),
  );
  startBtn.focus();
}

// ---------- Playing ----------
type Result = { time: number; clicks: number; skipped: boolean; par: number; mission: Mission; levelId: string };
type Run = { id: string; title: string; emoji: string; par: number; items: { level: Level; mission: Mission; par: number }[] };

function play(level: Level) {
  run({ id: level.id, title: level.title, emoji: level.emoji, par: level.par,
    items: level.missions.map((m) => ({ level, mission: m, par: level.par / level.missions.length })) });
}

function random() {
  const items = LEVELS.map((l) => {
    const pool = l.missions.filter((m) => !m.noRandom);
    return { level: l, mission: pool[Math.floor(Math.random() * pool.length)], par: l.par / l.missions.length };
  });
  run({ id: 'tout', title: t('Défi aléatoire', 'Random challenge'), emoji: '🎲', par: Math.round(items.reduce((s, x) => s + x.par, 0)), items });
}

async function run(r: Run) {
  stop();
  screenKeys = {};
  const results: Result[] = [];
  const timerEl = h('span', { class: 'timer' }, fmt(0));
  const clicksEl = h('span', { class: 'clicks' });
  const progress = h('div', { class: 'progress' }, ...r.items.map(() => h('span')));
  const missionText = h('div', { class: 'mission-text' });
  const hintBox = h('div', { class: 'hint' });
  const gristBox = h('div', { class: 'grist' });
  const overlay = h('div', { class: 'overlay' });
  const bar = h('div', { class: 'playbar' },
    h('div', { class: 'row1' },
      h('span', { class: 'lvl' }, `${r.emoji} ${r.title}`),
      progress,
      h('span', { class: 'right' }, clicksEl, timerEl,
        h('button', { class: 'btn ghost small', title: t(`Passer (+${SKIP_PENALTY} s)`, `Skip (+${SKIP_PENALTY} s)`), onclick: () => skip?.() }, t('Passer', 'Skip')),
        h('button', { class: 'btn ghost small', onclick: () => home() }, t('Quitter', 'Quit'))),
    ),
    h('div', { class: 'row2' }, missionText, hintBox),
  );
  app.replaceChildren(header(), h('main', { class: 'play' }, bar, h('div', { class: 'stage' }, gristBox, overlay)));
  let skip: (() => void) | null = null;
  const done = (): number => results.reduce((s, x) => s + x.time, 0);

  // Keys pressed outside Grist (after clicking the hint, say) go back to Grist.
  const refocus = (e: KeyboardEvent) => { if (session && !e.defaultPrevented) session.focus(); };
  window.addEventListener('keydown', refocus);
  const cleanup = () => window.removeEventListener('keydown', refocus);

  for (let i = 0; i < r.items.length; i++) {
    const { mission, par, level } = r.items[i];
    [...progress.children].forEach((c, k) => (c.className = k < i ? (results[k].skipped ? 'ko' : 'ok') : k === i ? 'cur' : ''));
    missionText.replaceChildren(h('span', { class: 'n' }, `${i + 1}/${r.items.length}`), mission.text);
    hintBox.replaceChildren();
    overlay.textContent = t('Chargement de Grist…', 'Loading Grist…');
    overlay.className = 'overlay show';
    stop();
    try {
      session = await mount(gristBox, mission.setup(), t('Grisville – inventaire', 'Grisville – inventory'));
    } catch (e) {
      overlay.textContent = t('Grist n’a pas pu se charger. Recharge la page.', 'Grist failed to load. Reload the page.');
      cleanup();
      return;
    }
    if (!app.contains(gristBox)) { cleanup(); return; } // left during loading
    overlay.className = 'overlay';

    const s = session!;
    let hintShown = false;
    const showHint = () => {
      if (hintShown) return;
      hintShown = true;
      hintBox.replaceChildren(h('span', { class: 'label' }, '💡'), renderSteps(mission.steps()), ...(mission.note ? [h('span', { class: 'note' }, mission.note)] : []));
    };
    hintBox.replaceChildren(h('button', { class: 'btn ghost small', onclick: () => { showHint(); s.focus(); } }, t('Indice', 'Hint')));
    const hintTimer = setTimeout(showHint, HINT_DELAY);
    const t0 = performance.now();
    const elapsed = () => (performance.now() - t0) / 1000 + s.clicks() * CLICK_PENALTY;

    const outcome = await new Promise<'ok' | 'skip' | 'quit'>((resolve) => {
      let finished = false;
      const finish = (o: 'ok' | 'skip' | 'quit') => { if (!finished) { finished = true; clearInterval(poll); resolve(o); } };
      const test = () => {
        if (!app.contains(gristBox)) return finish('quit');
        let ok = false;
        try { ok = mission.check(s.g); } catch {}
        if (ok) finish('ok');
      };
      const poll = setInterval(test, 150);
      s.onActivity(() => setTimeout(test, 30));
      skip = () => finish('skip');
      const tick = () => {
        timerEl.textContent = fmt(done() + elapsed());
        const c = s.clicks();
        clicksEl.textContent = c ? `🖱️ ${c} (+${c * CLICK_PENALTY} s)` : '';
        clicksEl.classList.toggle('lava', c > 0);
        if (!finished) ticker = requestAnimationFrame(tick);
      };
      tick();
    });
    clearTimeout(hintTimer);
    if (outcome === 'quit') { cleanup(); return; }
    const skipped = outcome === 'skip';
    results.push({ time: elapsed() + (skipped ? SKIP_PENALTY : 0), clicks: s.clicks(), skipped, par, mission, levelId: level.id });
    timerEl.textContent = fmt(done());
    overlay.textContent = skipped ? '⏭' : '✓';
    overlay.className = 'overlay show ' + (skipped ? 'skip' : 'win');
    await new Promise((res) => setTimeout(res, 550));
    if (!app.contains(gristBox)) { cleanup(); return; }
  }
  cleanup();
  stop();
  finish(r, results);
}

// ---------- Results ----------
function square(x: Result) { return x.skipped ? '🟥' : x.clicks === 0 && x.time <= x.par ? '🟩' : '🟨'; }

function finish(r: Run, results: Result[]) {
  const total = results.reduce((s, x) => s + x.time, 0);
  const clicks = results.reduce((s, x) => s + x.clicks, 0);
  const complete = results.every((x) => !x.skipped);
  const starCount = complete ? 1 + (clicks === 0 ? 1 : 0) + (total <= r.par ? 1 : 0) : 0;
  const prev = bests()[r.id];
  const record = saveBest(r.id, { time: total, stars: starCount });
  const grid = results.map(square).join('');
  const idx = LEVELS.findIndex((l) => l.id === r.id);
  const next = idx >= 0 && idx < LEVELS.length - 1 ? LEVELS[idx + 1] : null;
  const replay = () => (r.id === 'tout' ? random() : play(LEVELS[idx]));
  screenKeys = { r: replay, Escape: home };
  // Enter: the next level, else back to the levels.
  const primary = next
    ? h('button', { class: 'btn', onclick: () => play(next) }, t(`Niveau ${idx + 2} : ${next.title}`, `Level ${idx + 2}: ${next.title}`), ' ', kbdHint(ENTER()))
    : h('button', { class: 'btn', onclick: () => home() }, t('Retour aux niveaux', 'Back to the levels'), ' ', kbdHint(ENTER()));

  app.replaceChildren(header(), h('main', { class: 'result' },
    h('div', { class: 'card' },
      h('div', { class: 'big-emoji' }, r.emoji),
      h('h2', {}, r.title),
      h('div', { class: 'total' }, fmt(total)),
      h('div', { class: 'stars-big' }, stars(starCount)),
      h('div', { class: 'grid' }, grid),
      h('ul', { class: 'facts' },
        !complete ? h('li', {}, t('⏭ Mission passée : pas d’étoile cette fois.', '⏭ Skipped a mission: no stars this time.')) : null,
        h('li', {}, clicks ? t(`🖱️ ${clicks} clic${clicks > 1 ? 's' : ''} : +${clicks * CLICK_PENALTY} s`, `🖱️ ${clicks} click${clicks > 1 ? 's' : ''}: +${clicks * CLICK_PENALTY} s`) : t('🖱️ Aucun clic. La lave n’a rien touché.', '🖱️ No clicks. The lava never touched you.')),
        h('li', {}, t(`🎯 Objectif : ${r.par} s`, `🎯 Target: ${r.par} s`)),
        record && prev ? h('li', { class: 'record' }, t(`🏆 Nouveau record (avant : ${fmt(prev.time)})`, `🏆 New best (was ${fmt(prev.time)})`)) : prev ? h('li', {}, t(`Record : ${fmt(prev.time)}`, `Best: ${fmt(prev.time)}`)) : null,
      ),
      h('details', { class: 'review' }, h('summary', {}, t('Revoir les raccourcis', 'Review the shortcuts')),
        h('ol', {}, ...results.map((x) => h('li', {}, h('span', { class: 'sq' }, square(x)), h('span', { class: 'mt' }, x.mission.text), renderSteps(x.mission.steps()), h('span', { class: 'tm' }, fmt(x.time)))))),
      h('div', { class: 'actions' },
        primary,
        h('button', { class: 'btn ghost', onclick: replay }, t('Rejouer', 'Play again'), ' ', kbdHint('R')),
        next ? h('button', { class: 'btn ghost', onclick: () => home() }, t('Tous les niveaux', 'All levels'), ' ', kbdHint(ESC())) : null,
      ),
    ),
  ));
  primary.focus();
}

document.documentElement.lang = lang;
document.title = t('Grist Speedrun : la souris, c’est de la lave', 'Grist Speedrun: the mouse is lava');
home();
// For the tests.
(window as any).__gs = { LEVELS, play, random, home };
