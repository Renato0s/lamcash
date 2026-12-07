import { salaryFor } from './player';
import type { Ctx } from './ctx';
import { flow, news, t, card, newId } from './ctx';
import { rng } from './rng';
import type { ActiveEvent, Business, Effect, GameState } from './types';
import { EVENTS, EVENT, EventDef, Params } from '../config/events';
import { DIFFICULTY } from '../config/profiles';
import { payFromCard, closeLoan } from './banking';
import { bizValuation, closeBusiness } from './business';
import { clamp } from './money';
import { TEMPLATE } from '../config/businesses';

/**
 * События. Не больше одного значимого за 2–3 недели, вне кризиса не больше одного
 * крупного удара за 4 недели, у каждого события кулдаун. Мелкие решаются автоправилом.
 */

function bizCandidates(s: GameState, def: EventDef): Business[] {
  return s.businesses.filter((b) => b.stage !== 'closed' && (!def.bizFilter || def.bizFilter(b)));
}

function eligible(s: GameState, def: EventDef): boolean {
  if (s.week - (s.events.last[def.id] ?? -9999) < def.cooldown) return false;
  if ((def.scope === 'business' || def.scope === 'sector') && bizCandidates(s, def).length === 0) return false;
  if (def.cond && !def.cond(s)) return false;
  return true;
}

function hashWeek(s: GameState): number {
  return Math.floor(rng(s.seed, s.week, 'jobloss').next() * 1000);
}

const CAREER = new Set(['jobOffer', 'promotion', 'layoff']);

export function stepEvents(c: Ctx) {
  const s = c.s;
  // отложенные последствия
  const due = s.scheduled.filter((x) => x.at <= s.week);
  s.scheduled = s.scheduled.filter((x) => x.at > s.week);
  for (const d of due) {
    news(c, 'player', 'news.delayed', { what: d.src.key, ...(d.src.p ?? {}) });
    applyEffects(c, d.effects, d.businessId, 'delayed');
  }
  stepPyramid(c);
  // просроченные решения — осторожный вариант
  for (const ev of [...s.events.active]) {
    if (s.week > ev.deadline) resolve(c, ev, EVENT[ev.eventId].cautious, true);
  }
  if (s.events.active.length) return;

  const mult0 = DIFFICULTY[s.difficulty].eventMult;
  // карьера идёт своей дорожкой: повышение или сокращение не зависят от того, открыли вы вклад или купили акции
  for (const def of EVENTS) {
    if (!CAREER.has(def.id) || !eligible(s, def)) continue;
    if (rng(s.seed, s.week, 'career', def.id).chance(def.p * mult0)) {
      fire(c, def, 0.5);
      return;
    }
  }
  const r = rng(s.seed, s.week, 'events');
  const crisis = s.macro.hidden.phase === 'crisis';
  const gap = r.chance(0.5) ? 2 : 3;
  if (s.week - s.events.lastAny < gap) return;
  if (s.week < 3) return;
  const mult = DIFFICULTY[s.difficulty].eventMult;
  const fired: EventDef[] = [];
  for (const def of EVENTS) {
    if (CAREER.has(def.id) || !eligible(s, def)) continue;
    if (def.severity === 'major' && !crisis && s.week - s.events.lastMajor < 4) continue;
    const pity = def.severity === 'minor' ? 1 + s.events.pity * 0.08 : 1;
    // у каждого события свой бросок: набор доступных событий не сдвигает чужую случайность
    if (rng(s.seed, s.week, 'ev', def.id).chance(def.p * mult * pity)) fired.push(def);
  }
  if (!fired.length) {
    s.events.pity++;
    return;
  }
  const def = r.pick(fired);
  fire(c, def, r.next());
}

export function fire(c: Ctx, def: EventDef, u = 0.5): ActiveEvent | null {
  const s = c.s;
  const r = rng(s.seed, s.week, 'eventParams', def.id);
  const params: Params = {};
  let businessId: string | undefined;
  if (def.scope === 'business' || def.scope === 'sector') {
    const cands = bizCandidates(s, def);
    if (!cands.length) return null;
    const b = cands[Math.floor(u * cands.length) % cands.length];
    businessId = b.id;
    params.biz = b.id;
    params.bizName = b.name;
  }
  if (def.params) Object.assign(params, def.params(r, s, params));
  const ev: ActiveEvent = { iid: newId(s, 'ev'), eventId: def.id, fired: s.week, params, deadline: s.week, businessId };
  s.events.last[def.id] = s.week;
  s.events.lastAny = s.week;
  if (def.severity === 'major') s.events.lastMajor = s.week;
  s.events.pity = 0;
  s.stats.events = (s.stats.events ?? 0) + 1;
  if (def.severity === 'minor' && s.autoRules.minorPolicy === 'auto') {
    s.events.active.push(ev);
    resolve(c, ev, def.cautious, true);
    return ev;
  }
  s.events.active.push(ev);
  c.stops.add('majorEvent');
  return ev;
}

export function resolve(c: Ctx, ev: ActiveEvent, choiceIdx: number, auto = false) {
  const s = c.s;
  const def = EVENT[ev.eventId];
  const ch = def.choices[clamp(choiceIdx, 0, def.choices.length - 1)];
  s.events.active = s.events.active.filter((x) => x !== ev);
  news(c, 'player', auto ? 'news.eventAuto' : 'news.eventChosen', { title: def.title, choice: ch.label.replace('{amt}', '') }, ev.businessId);
  const before = card(s).bal;
  applyEffects(c, ch.fx(s, ev.params), ev.businessId, def.id);
  if (ch.delayed) {
    const r = rng(s.seed, 0, 'delay', ev.iid);
    for (const d of ch.delayed(s, ev.params)) {
      if (d.p !== undefined && !r.chance(d.p)) continue;
      s.scheduled.push({ at: s.week + d.in, effects: d.fx, businessId: ev.businessId, src: t('ev.delayed', { title: def.title }) });
    }
  }
  if (def.scope === 'fraud') {
    const lost = before - card(s).bal;
    if (lost > 0 || ch.fx(s, ev.params).some((e) => e.k === 'pyramid')) s.stats.fraudVictim = (s.stats.fraudVictim ?? 0) + 1;
    else s.stats.fraudAvoided = (s.stats.fraudAvoided ?? 0) + 1;
    if (lost > 0 && def.signs) {
      s.reviews.unshift({ week: s.week, kind: 'loss', loss: lost, cause: t('review.fraud', { title: def.title }), warnings: [t('raw', { s: def.signs })], advice: [t('review.fraudAdvice')] });
    }
  }
}

export function applyEffects(c: Ctx, effects: Effect[], businessId: string | undefined, src: string) {
  const s = c.s;
  const biz = businessId ? s.businesses.find((b) => b.id === businessId && b.stage !== 'closed') : undefined;
  for (const e of effects) {
    switch (e.k) {
      case 'money': {
        if (e.target === 'business' && biz) {
          flow(c, biz.acc, e.amt, 'event', t('tx.event', { src: EVENT[src]?.title ?? src }), undefined, biz.id);
        } else if (e.amt >= 0) {
          flow(c, card(s).id, e.amt, 'event', t(e.reason === 'bankRecovery' ? 'tx.bankRecoveryPaid' : 'tx.event', { src: EVENT[src]?.title ?? src }));
        } else {
          const short = payFromCard(c, -e.amt, 'event', t('tx.event', { src: EVENT[src]?.title ?? src }));
          if (short > 0) s.stats.livingArrears = (s.stats.livingArrears ?? 0) + short;
          if (e.reason === 'fraud') s.stats.fraudLoss = (s.stats.fraudLoss ?? 0) - e.amt;
        }
        break;
      }
      case 'moneyPctRevenue':
        break;
      case 'stress':
        s.player.stress = clamp(s.player.stress + e.d, 0, 100);
        break;
      case 'reputation':
        if (biz) biz.reputation = clamp(biz.reputation + e.d, 0, 100);
        break;
      case 'quality':
        if (biz) biz.quality = clamp(biz.quality + e.d, 1, 5);
        break;
      case 'skill':
        s.player.skills[e.skill] = clamp(s.player.skills[e.skill] + e.d, 0, 10);
        break;
      case 'mod':
        if (biz) biz.mods.push({ field: e.field, mult: e.mult, until: s.week + e.weeks });
        break;
      case 'loseEmployee':
        if (biz && biz.staff.length) {
          const e2 = e.best ? [...biz.staff].sort((a, b) => b.skill - a.skill)[0] : biz.staff[0];
          biz.staff = biz.staff.filter((x) => x !== e2);
          news(c, 'player', 'news.employeeQuit', { name: e2.name, biz: biz.name }, biz.id);
        }
        break;
      case 'competitor':
        if (biz) biz.competitors = Math.max(0, Math.min(4, biz.competitors + e.d));
        break;
      case 'rentMult':
        if (biz) biz.rent = Math.round(biz.rent * e.mult);
        break;
      case 'credit':
        s.player.credit.late += e.d < 0 ? 1 : 0;
        break;
      case 'salaryMult':
        // карьерный потолок: не больше 2,2 рыночной зарплаты своей профессии
        // прибавка не больше доли средней офисной зарплаты: карьера важна всем одинаково, а не только высокооплачиваемым
        if (s.player.job) {
          const add = Math.min(s.player.job.monthly * (e.mult - 1), salaryFor(s, 'office') * (e.mult - 1));
          s.player.job.monthly = Math.round(Math.min(s.player.job.monthly + add, Math.max(s.player.job.monthly, salaryFor(s) * 2.2)));
        }
        break;
      case 'loseJob': {
        const fte = s.player.job?.fte ?? 1;
        s.player.job = null;
        s.stats.laidOff = (s.stats.laidOff ?? 0) + 1;
        // поиск новой работы начинается сам: 6–16 недель без зарплаты
        if (!s.player.retired) s.player.jobSearch = { untilWeek: s.week + 6 + (hashWeek(s) % 11), fte };
        break;
      }
      case 'fraudLoss': {
        const cd = card(s);
        const loss = Math.max(0, Math.round(cd.bal * e.pctCash));
        if (loss > 0) flow(c, cd.id, -loss, 'event', t('tx.fraud'), 'Неизвестный получатель');
        s.stats.fraudLoss = (s.stats.fraudLoss ?? 0) + loss;
        break;
      }
      case 'pyramid': {
        const cd = card(s);
        const amt = Math.min(e.amt, Math.max(0, cd.bal));
        if (amt <= 0) break;
        flow(c, cd.id, -amt, 'event', t('tx.pyramidIn'), 'Фонд «Золотой рассвет»');
        const r = rng(s.seed, s.week, 'pyramid');
        s.events.pyramid = { amt, start: s.week, collapse: s.week + r.int(9, 18) };
        break;
      }
      case 'news':
        news(c, 'player', e.key);
        break;
      case 'sellBiz':
        if (biz) {
          const price = Math.round(bizValuation(s, biz) * e.mult);
          closeBusiness(c, biz, price, 'tx.bizSold');
          s.stats.bizSold = (s.stats.bizSold ?? 0) + 1;
        }
        break;
      case 'evict': {
        const p = s.properties.find((x) => x.tenant);
        if (p) {
          p.tenant = null;
          p.vacantSince = s.week;
        }
        break;
      }
      case 'propDamage': {
        const short = payFromCard(c, e.amt, 'property', t('tx.propRepair'));
        if (short > 0) s.stats.livingArrears = (s.stats.livingArrears ?? 0) + short;
        break;
      }
      case 'sellModel': {
        const it = s.player.items.find((x) => x.model === e.model);
        if (!it) break;
        flow(c, card(s).id, e.amt, 'trade', t('tx.itemSold', { name: it.name }), 'Коллекционер', it.id);
        const l = it.loanId ? s.loans.find((x) => x.id === it.loanId && !x.closed) : undefined;
        if (l) {
          flow(c, card(s).id, -(l.balance + Math.round(l.accrued)), 'loan', t('tx.carLoanPayoff', { name: it.name }), '', l.id);
          closeLoan(c, l);
        }
        s.player.items = s.player.items.filter((x) => x !== it);
        break;
      }
    }
  }
  void TEMPLATE;
}

function stepPyramid(c: Ctx) {
  const s = c.s;
  const py = s.events.pyramid;
  if (!py) return;
  if (s.week >= py.collapse) {
    news(c, 'player', 'news.pyramidCollapse');
    s.stats.fraudLoss = (s.stats.fraudLoss ?? 0) + py.amt;
    s.stats.fraudVictim = (s.stats.fraudVictim ?? 0) + 1;
    s.reviews.unshift({ week: s.week, kind: 'loss', loss: py.amt, cause: t('review.pyramid'), warnings: [t('raw', { s: EVENT.pyramid.signs! })], advice: [t('review.fraudAdvice')] });
    s.events.pyramid = null;
    c.stops.add('majorEvent');
    return;
  }
  if ((s.week - py.start) % 4 === 0 && s.week > py.start) {
    flow(c, card(s).id, Math.round(py.amt * 0.3), 'event', t('tx.pyramidPayout'), 'Фонд «Золотой рассвет»');
  }
}

export { EVENTS };
