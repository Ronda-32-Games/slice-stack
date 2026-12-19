/**
 * Desafío del Daily en pantalla: tabla Group/Friends/World (Group solo si se abrió desde un grupo), botón Challenge friends (tarjeta con
 * shareMessage y link de respaldo), historia, cartel de quien te desafió e interruptor de avisos.
 * Si algo de Telegram falta o falla, se cae al link simple sin mostrar error.
 */
import { type FinishOut, prepareShare, type SessionOut, setAlerts } from './api.ts';
import { bannerText, type Boards, cardText, fallbackShareUrl, gameLink, STORY_IMAGE, storyText, withTimeout } from './challenge.ts';
import { tg } from './env.ts';

interface Store { get<T>(k: string): T | null; set(k: string, v: unknown): void }
type Where = 'm' | 'r';
type Tab = 'group' | 'friends' | 'world';
const ASKED_WRITE = 'ss.askedWrite';
/** si el servidor no arma la tarjeta en este tiempo, se usa el link simple */
const SHARE_TIMEOUT_MS = 3000;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hasOthers = (b: Boards) => b.friends.some(r => !r.me);

export function makeSocial(store: Store) {
  const me = { name: '', refCode: '', floor: 0, canWrite: false, alertsOn: true };
  const boards: Record<Where, Boards | null> = { m: null, r: null };
  let tab: Tab = 'friends';
  /** abierto desde un grupo: arranca en la pestaña Group una sola vez, después manda la elección del jugador */
  let groupFirst = true;
  function pickTab(b: Boards) {
    if (b.group && groupFirst) { tab = 'group'; groupFirst = false; }
    if (tab === 'group' && !b.group) tab = 'friends';
  }

  function render(where: Where) {
    const box = el(`${where}-board`), b = boards[where];
    if (!b) { box.hidden = true; return; }
    box.hidden = false;
    pickTab(b);
    box.querySelectorAll<HTMLButtonElement>('.tab').forEach(t => {
      t.classList.toggle('on', t.dataset.t === tab);
      if (t.dataset.t === 'group') t.hidden = !b.group;
    });
    const lines = box.querySelector('.lines')!;
    const empty = (t: string) => { lines.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: t })); };
    if (tab === 'friends' && !hasOthers(b)) empty('No friends yet. Challenge someone!');
    else if (tab === 'group' && !b.group!.some(r => !r.me)) empty('Nobody else in this group has played today. Challenge them!');
    else {
      const rows = tab === 'group' ? b.group! : tab === 'friends' ? b.friends : b.world;
      if (!rows.length) empty('No scores yet today.');
      else lines.replaceChildren(...rows.map((r, i) => {
        const row = document.createElement('div');
        row.className = r.me ? 'r me' : 'r';
        const rank = document.createElement('i'); rank.textContent = `${i + 1}`;
        const name = document.createElement('span'); name.textContent = r.me ? 'You' : r.name;
        const score = document.createElement('b'); score.textContent = `${r.floor}`;
        row.append(rank, name, score);
        return row;
      }));
    }
  }
  for (const where of ['m', 'r'] as const) {
    el(`${where}-board`).querySelectorAll<HTMLButtonElement>('.tab').forEach(t => {
      t.onclick = () => { tab = t.dataset.t as Tab; render('m'); render('r'); };
    });
  }

  /** Pide permiso para que el bot avise, una sola vez en este teléfono. Espera la respuesta. */
  function askWrite(): Promise<void> {
    const w = tg();
    if (me.canWrite || store.get(ASKED_WRITE) || !w?.requestWriteAccess || !w.isVersionAtLeast?.('6.9')) return Promise.resolve();
    store.set(ASKED_WRITE, true);
    return new Promise(done => {
      try {
        w.requestWriteAccess!(granted => {
          if (granted) { me.canWrite = true; setAlerts({ canWrite: true }).catch(() => {}); }
          done();
        });
      } catch { done(); }
    });
  }

  let sharing = false;
  async function challenge() {
    if (sharing) return; // doble toque: una sola tarjeta
    sharing = true;
    try { await shareCard(); } finally { sharing = false; }
  }

  async function shareCard() {
    await askWrite();
    const w = tg();
    if (w?.shareMessage && w.isVersionAtLeast?.('8.0')) {
      try {
        const out = await withTimeout(prepareShare(), SHARE_TIMEOUT_MS);
        if (out.ok && out.id) { w.shareMessage(out.id); return; }
      } catch { /* respaldo */ }
    }
    const url = fallbackShareUrl(gameLink(me.refCode || undefined), cardText(me.name, me.floor));
    if (w?.openTelegramLink) w.openTelegramLink(url); else open(url, '_blank');
  }

  function story() {
    try { tg()?.shareToStory?.(STORY_IMAGE, { text: storyText(me.floor) }); } catch { /* nada */ }
  }

  const alertsLink = el('l-alerts');
  const alertsLabel = () => { alertsLink.textContent = `Alerts: ${me.alertsOn ? 'on' : 'off'}`; };
  alertsLink.onclick = (e) => {
    e.preventDefault();
    me.alertsOn = !me.alertsOn; alertsLabel();
    setAlerts({ on: me.alertsOn }).then(o => { if (o.ok && typeof o.alertsOn === 'boolean') { me.alertsOn = o.alertsOn; alertsLabel(); } }).catch(() => {});
  };
  el('b-challenge').onclick = () => { void challenge(); };
  el('r-story').onclick = (e) => { e.preventDefault(); story(); };

  return {
    /** Al abrir: datos propios, tabla del menú, cartel de quien desafió y avisos. */
    onSession(s: SessionOut | null) {
      if (!s?.ok) return;
      me.name = s.user?.name ?? ''; me.refCode = s.refCode ?? '';
      me.canWrite = !!s.canWrite || tg()?.initDataUnsafe?.user?.allows_write_to_pm === true;
      me.alertsOn = s.alertsOn !== false;
      const best = s.daily?.best;
      if (best) me.floor = best.floor;
      alertsLink.hidden = false; alertsLabel();
      if (s.challenger) {
        const c = s.challenger;
        const banner = el('m-banner');
        banner.textContent = bannerText(c.name, c.floor > 0 ? c.floor : null);
        banner.hidden = false;
        el('b-daily').classList.add('hot');
      }
      if (s.boards && (best || hasOthers(s.boards) || s.boards.group)) { boards.m = s.boards; render('m'); }
    },
    /** Daily confirmado: tabla del resultado, botones y texto "#N friends". */
    onDailyResult(out: FinishOut): string {
      if (!out.boards) return '';
      const best = out.daily?.best;
      if (best) me.floor = best.floor;
      boards.r = boards.m = out.boards;
      render('r'); render('m');
      el('b-challenge').hidden = false;
      const w = tg();
      el('r-story').hidden = !(w?.shareToStory && w.isVersionAtLeast?.('7.8'));
      el('m-banner').hidden = true;
      el('b-daily').classList.remove('hot');
      if (hasOthers(out.boards)) void askWrite();
      return out.boards.friendRank && hasOthers(out.boards) ? ` · #${out.boards.friendRank} friends` : '';
    },
    /** Practice o error: sin botones ni tabla en el resultado. */
    hideResult() {
      boards.r = null; render('r');
      el('b-challenge').hidden = true; el('r-story').hidden = true;
    },
  };
}
