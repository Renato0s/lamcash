import type { Ctx } from './ctx';
import { news } from './ctx';
import { rng } from './rng';
import type { DemandSector, Phase, GameState } from './types';
import { PROFILES } from '../config/profiles';
import { CRISIS, CRISES } from '../config/crises';
import { DIFFICULTY } from '../config/profiles';
import { MEETING_WEEKS, weekOfYear, nextMeeting } from './calendar';
import { clamp, lerp } from './money';

/**
 * Макроэкономика. Фазы идут по кругу с длительностями (полумарковская модель):
 * рост → перегрев → спад → (кризис или мягкая посадка) → восстановление → рост.
 * Решение о кризисе принимается при входе в перегрев, поэтому сигналы появляются заранее.
 */

const PHASE_LEN: Record<Phase, [number, number]> = {
  growth: [110, 200],
  overheat: [26, 52],
  slowdown: [16, 30],
  crisis: [20, 40],
  recovery: [36, 70],
};
const PHASE_GAP: Record<Phase, number> = { growth: 0.5, overheat: 2.2, slowdown: -0.6, crisis: -4.5, recovery: -1.5 };
const PHASE_INFL: Record<Phase, number> = { growth: 0, overheat: 0.015, slowdown: 0.005, crisis: 0, recovery: -0.008 };

export const DEMAND_SENS: Record<DemandSector, number> = {
  essentials: 0.15, discount: -0.3, cafe: 0.9, services: 0.7, luxury: 1.8, online: 0.4, b2b: 1.1, auto: 1.0,
};

export function phaseLen(s: GameState, ph: Phase, r = rng(s.seed, s.week, 'phaseLen')): number {
  const [a, b] = PHASE_LEN[ph];
  return r.int(a, b);
}

function scheduleCrisis(c: Ctx, impactWeek: number) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'crisisPick');
  const pool = PROFILES[s.profile].crisisPool.filter((id) => !CRISIS[id].hardcoreOnly || s.difficulty === 'hardcore');
  // не повторять последний
  const fresh = pool.filter((id) => !s.crisesDone.slice(-2).includes(id));
  const id = r.pick(fresh.length ? fresh : pool);
  const def = CRISIS[id];
  const len = r.int(def.lengthWeeks[0], def.lengthWeeks[1]);
  const rec = r.int(def.recoveryWeeks[0], def.recoveryWeeks[1]);
  const lead = r.int(4, 12);
  s.crisis = { templateId: id, signalsFrom: impactWeek - lead, impact: impactWeek, bottom: impactWeek + len, recovery: impactWeek + len + rec, resolved: false };
}

export function stepMacro(c: Ctx) {
  const s = c.s;
  const m = s.macro;
  const P = PROFILES[s.profile];
  const r = rng(s.seed, s.week, 'macro');
  const diff = DIFFICULTY[s.difficulty];

  // ── принудительный кризис сценария
  if (s.rules.forceCrisis && !s.crisis && s.week === s.rules.forceCrisis.week - 8) {
    const def = CRISIS[s.rules.forceCrisis.id];
    s.crisis = { templateId: def.id, signalsFrom: s.week, impact: s.week + 8, bottom: s.week + 8 + def.lengthWeeks[0], recovery: s.week + 8 + def.lengthWeeks[0] + def.recoveryWeeks[0], resolved: false };
    m.hidden.phase = 'overheat';
    m.hidden.phaseStart = s.week;
    m.hidden.phaseLen = 8 + 16;
  }

  // ── смена фаз
  const h = m.hidden;
  const cr = s.crisis;
  if (cr && !cr.resolved && s.week === cr.impact) {
    h.phase = 'crisis';
    h.phaseStart = s.week;
    h.phaseLen = cr.bottom - cr.impact;
    c.stops.add('crisis');
    news(c, 'crisis', 'news.crisisStart', { name: CRISIS[cr.templateId].name });
    applyCrisisImpact(c);
  } else if (s.week - h.phaseStart >= h.phaseLen) {
    const prev = h.phase;
    let next: Phase = prev;
    if (prev === 'growth') next = 'overheat';
    else if (prev === 'overheat') next = 'slowdown';
    else if (prev === 'slowdown') next = cr && !cr.resolved ? 'slowdown' : 'recovery';
    else if (prev === 'crisis') next = 'recovery';
    else if (prev === 'recovery') next = 'growth';
    if (next !== prev || prev === 'slowdown') {
      h.phase = next;
      h.phaseStart = s.week;
      h.phaseLen = next === 'recovery' && cr && prev === 'crisis' ? Math.max(20, cr.recovery - cr.bottom) : phaseLen(s, next);
      if (prev === 'slowdown' && cr && !cr.resolved) h.phaseLen = Math.max(1, cr.impact - s.week);
      if (next === 'overheat' && !cr) {
        // решение о кризисе в этом цикле
        const forced = s.crisesDone.length === 0 && s.week < 300;
        const p = clamp(0.62 * diff.crisisMult, 0, 0.95);
        if (forced || r.chance(p)) {
          const impact = s.week + h.phaseLen + r.int(4, 14);
          scheduleCrisis(c, impact);
        }
      }
      if (prev === 'crisis' && cr) {
        cr.resolved = true;
        // дно пройдено: рынок отпускаем к нормальной оценке (crisisDrift после resolved уже не вызывается)
        s.market.sentimentTarget = 0;
        for (const k of Object.keys(s.market.sectorTarget)) (s.market.sectorTarget as Record<string, number>)[k] = 0;
        news(c, 'crisis', 'news.crisisBottom', { name: CRISIS[cr.templateId].name });
      }
      if (prev === 'recovery' && cr && cr.resolved) {
        s.crisesDone.push(cr.templateId);
        s.stats.crisesSurvived = (s.stats.crisesSurvived ?? 0) + 1;
        s.crisis = null;
      }
    }
  }
  // гарантия: хотя бы один кризис в первые 8 лет
  if (!s.crisis && s.crisesDone.length === 0 && s.week === 300) {
    h.phase = 'overheat';
    h.phaseStart = s.week;
    h.phaseLen = 20;
    scheduleCrisis(c, s.week + 26);
  }

  const phase = h.phase;
  const def = s.crisis ? CRISIS[s.crisis.templateId] : null;
  const inCrisis = phase === 'crisis' && def;
  const sinceImpact = s.crisis ? s.week - s.crisis.impact : -1;
  const crisisFade = s.crisis && sinceImpact >= 0 ? clamp(1 - (s.week - s.crisis.bottom) / Math.max(1, s.crisis.recovery - s.crisis.bottom), 0, 1) : 0;

  // ── разрыв выпуска
  const gapTarget = PHASE_GAP[phase] * (inCrisis ? Math.abs(def!.market) / 0.5 : 1);
  m.outputGap = lerp(m.outputGap, gapTarget, 0.06) + r.normal() * 0.05;
  m.gdpIndex *= Math.pow(1.02, 1 / 52) * (1 + (m.outputGap - (s.history.length ? 0 : 0)) * 0.0002);
  m.unemployment = clamp(0.045 - m.outputGap * 0.004 + r.normal() * 0.0005, 0.025, 0.14);

  // ── инфляция
  const shock = def && sinceImpact >= 0 ? def.inflation * crisisFade : 0;
  const inflTarget = P.baseInflation + PHASE_INFL[phase] + m.outputGap * 0.004 + shock + (m.importCost - 1) * 0.03;
  m.inflationYoY = clamp(lerp(m.inflationYoY, inflTarget, 0.045) + r.normal() * 0.0008, -0.01, 3);
  m.cpi *= Math.pow(1 + m.inflationYoY, 1 / 52);

  // ── ставка: упрощённое правило Тейлора, заседания 8 раз в год
  const taylor = P.neutralReal + m.inflationYoY + 0.5 * (m.inflationYoY - P.targetInflation) + 0.5 * (m.outputGap / 100) * 3;
  const target = clamp(taylor, 0.0025, 0.6);
  if (s.week === m.nextMeetingWeek - 2) {
    const step = clamp(target - m.keyRate, -0.02, 0.02);
    m.rateForecast = Math.round((m.keyRate + step) * 400) / 400;
    news(c, 'rate', 'news.rateForecast', { rate: +(m.rateForecast * 100).toFixed(2) });
  }
  if (s.week === m.nextMeetingWeek) {
    const step = clamp(target - m.keyRate, -0.02, 0.02);
    const newRate = Math.round((m.keyRate + step) * 400) / 400;
    if (newRate !== m.keyRate) news(c, 'rate', newRate > m.keyRate ? 'news.rateUp' : 'news.rateDown', { rate: +(newRate * 100).toFixed(2) });
    else news(c, 'rate', 'news.rateHold', { rate: +(newRate * 100).toFixed(2) });
    m.keyRate = newRate;
    m.nextMeetingWeek = nextMeeting(s.week);
    m.rateForecast = null;
    c.stops.add('rateMeeting');
  }
  void MEETING_WEEKS;
  void weekOfYear;

  // ── спрос по секторам
  for (const k of Object.keys(m.demand) as DemandSector[]) {
    const base = 1 + DEMAND_SENS[k] * (m.outputGap / 100) * 4;
    const crisisMult = def && sinceImpact >= 0 ? lerp(1, def.demand[k] ?? 1, crisisFade) : 1;
    m.demand[k] = clamp(lerp(m.demand[k], base * crisisMult, 0.25), 0.1, 2);
  }

  // ── нефть, курс, импорт
  const oil0 = m.oil;
  m.oil = clamp(m.oil * Math.exp(0.004 * Math.log(75 / m.oil) + r.normal() * 0.04), 15, 250);
  const dOil = Math.log(m.oil / oil0);
  const foreignCpi = Math.pow(1.025, s.week / 52);
  for (const cur of P.foreign) {
    const start = P.fxStart[cur] ?? 1;
    // паритет покупательной способности как якорь + шум + влияние нефти
    const anchor = start * (m.cpi / foreignCpi);
    const drift = 0.003 * Math.log(anchor / m.fx[cur]);
    m.fx[cur] = m.fx[cur] * Math.exp(drift + P.fxOilBeta * dOil + r.normal() * (P.fxVol / Math.sqrt(52)));
  }
  m.importCost = lerp(m.importCost, def && sinceImpact >= 0 ? lerp(1, def.importCost, crisisFade) : 1, 0.15);
  m.creditTight = lerp(m.creditTight, def && sinceImpact >= 0 ? def.creditTight * crisisFade : 0, 0.2);

  // ── недвижимость: инфляция + реальный рост + цикл
  const reCycle = phase === 'overheat' ? 0.06 : phase === 'growth' ? 0.02 : phase === 'slowdown' ? -0.01 : phase === 'crisis' ? -0.05 : 0;
  m.housingIndex *= Math.pow(1 + m.inflationYoY + 0.008 + reCycle - (m.keyRate - 0.1) * 0.15, 1 / 52) * Math.exp(r.normal() * 0.004);

  // ── доходность 10-летних облигаций и сигналы
  const preCrisis = s.crisis && !s.crisis.resolved && s.week >= s.crisis.signalsFrom && s.week < s.crisis.impact;
  const falseAlarm = s.week < h.falseSignalUntil;
  if (!preCrisis && !falseAlarm && (phase === 'growth' || phase === 'overheat') && r.chance(0.003)) h.falseSignalUntil = s.week + r.int(6, 12);
  const inverted = preCrisis || falseAlarm;
  m.yield10 = clamp(lerp(m.yield10, m.keyRate + (inverted ? -0.012 : 0.012), 0.2), 0.003, 0.6);
  const want: typeof m.signals[number]['kind'][] = [];
  if (inverted) want.push('yieldInversion');
  if (preCrisis && s.week >= s.crisis!.signalsFrom + 2) want.push('delinquency');
  if (preCrisis && def && def.oil < 0.8 && s.week >= s.crisis!.signalsFrom + 1) want.push('commodityDrop');
  if (phase === 'overheat' || (preCrisis && s.week >= s.crisis!.signalsFrom + 3)) want.push('peHigh');
  for (const k of want) if (!m.signals.some((x) => x.kind === k)) {
    m.signals.push({ kind: k, since: s.week });
    news(c, 'macro', 'news.signal.' + k);
  }
  m.signals = m.signals.filter((x) => want.includes(x.kind));
  if (preCrisis && def && def.oil < 0.8) m.oil *= 0.985;
}

function applyCrisisImpact(c: Ctx) {
  const s = c.s;
  const m = s.macro;
  const def = CRISIS[s.crisis!.templateId];
  const P = PROFILES[s.profile];
  // девальвация, экстренная ставка, нефть
  for (const cur of P.foreign) m.fx[cur] *= Math.pow(def.fx, 0.6);
  m.oil *= def.oil;
  if (def.rateHike > 0.03) {
    m.keyRate = Math.min(0.6, m.keyRate + def.rateHike);
    news(c, 'rate', 'news.rateEmergency', { rate: +(m.keyRate * 100).toFixed(2) });
  }
  m.housingIndex *= Math.pow(def.housing, 0.4);
  // целевые сентименты рынка
  s.market.sentimentTarget = def.market;
  for (const [k, v] of Object.entries(def.sectors)) s.market.sectorTarget[k as keyof typeof s.market.sectorTarget] = v!;
}

/** Плавный довесок девальвации и падения недвижимости в течение фазы удара */
export function crisisDrift(c: Ctx) {
  const s = c.s;
  if (!s.crisis || s.crisis.resolved) return;
  const def = CRISIS[s.crisis.templateId];
  const P = PROFILES[s.profile];
  const w = s.week - s.crisis.impact;
  const len = s.crisis.bottom - s.crisis.impact;
  if (w > 0 && w <= len) {
    for (const cur of P.foreign) s.macro.fx[cur] *= Math.pow(def.fx, 0.4 / len);
    s.macro.housingIndex *= Math.pow(def.housing, 0.6 / len);
  }
  if (w === len) {
    // отпускаем рынок к восстановлению
    s.market.sentimentTarget = 0;
    for (const k of Object.keys(s.market.sectorTarget)) (s.market.sectorTarget as Record<string, number>)[k] = 0;
  }
}

/** Пузырь в секторе перед кризисом типа «доткомы» */
export function bubbleTarget(s: GameState): number {
  const cr = s.crisis;
  if (!cr || cr.resolved) return 0;
  const def = CRISIS[cr.templateId];
  if (!def.bubbleSector) return 0;
  const toImpact = cr.impact - s.week;
  if (toImpact > 0 && toImpact < 110) return 0.9 * (1 - toImpact / 110) + 0.3;
  return 0;
}

export { CRISES };
