/**
 * LamCash: модель данных движка.
 * Деньги: целые минорные единицы (копейки / центы). Float только для коэффициентов.
 * Журнал операций живёт вне GameState (см. ledger.ts), tick возвращает новые операции.
 * Поля `hidden` UI не показывает (кроме dev-панели).
 */

export type Money = number;
export type Week = number;
export type Id = string;

export type ProfileId = 'RUB' | 'USD';
export type Cur = 'RUB' | 'USD' | 'EUR';
export type Difficulty = 'easy' | 'realistic' | 'hardcore';
export type CityType = 'capital' | 'million' | 'small';
export type BackgroundId = 'student' | 'office' | 'seller' | 'programmer';
export type GoalId = 'independence' | 'firstMillion' | 'tenPoints' | 'sandbox';
export type SkillId = 'finance' | 'sales' | 'management' | 'it' | 'negotiation';
export type Phase = 'growth' | 'overheat' | 'slowdown' | 'crisis' | 'recovery';
export type Sector = 'banks' | 'oilgas' | 'metals' | 'retail' | 'it' | 'telecom' | 'development' | 'consumer';
export type DemandSector = 'essentials' | 'cafe' | 'services' | 'luxury' | 'discount' | 'online' | 'b2b' | 'auto';

/** Текст для UI: ключ словаря + параметры. */
export interface T {
  key: string;
  p?: Record<string, string | number>;
}

// ───────── журнал ─────────
export type TxKind =
  | 'salary' | 'living' | 'tax' | 'interest' | 'dividend' | 'coupon' | 'trade' | 'fee'
  | 'business' | 'rent' | 'loan' | 'event' | 'transfer' | 'fx' | 'property' | 'deal';

export interface Posting {
  acc: Id; // id счёта игрока или 'ext:*' для внешнего мира
  amt: Money;
}
export interface Tx {
  id: Id;
  week: Week;
  kind: TxKind;
  reason: T;
  cp?: string; // контрагент
  refId?: Id;
  postings: Posting[];
}

// ───────── игрок ─────────
export interface Player {
  name: string;
  nameLatin: string;
  ageAtStart: number;
  background: BackgroundId;
  city: CityType;
  job: { title: string; employer: string; monthly: Money; fte: 1 | 0.5; hiredWeek: Week; lastIndexWeek: Week } | null;
  jobSearch: { untilWeek: Week; fte: 1 | 0.5 } | null;
  retired: boolean;
  livingLevel: number; // 1..5
  startLevel: number;
  baseHousing: Money; // расходы на жильё в месяц в ценах старта
  baseOther: Money; // прочие обязательные расходы в месяц в ценах старта
  housingCpi: number; // CPI на момент последней индексации аренды
  ownsHome: boolean;
  stress: number;
  weeksHighStress: number;
  vacationUntil: Week;
  skills: Record<SkillId, number>;
  credit: {
    score: number;
    firstCreditWeek: Week | null;
    onTime: number;
    late: number;
    apps: Week[];
    defaults: number;
    badUntil: Week | null;
  };
  managementBanUntil: Week | null;
  items: StatusItem[];
  /** Карьерная лестница: ступень и когда на неё поднялся */
  career: Career;
  /** Мечта: id из каталога покупок */
  dream: Id | null;
  /** Сумма, которую игрок внёс на ИИС в текущем году */
  iisYearContrib: Money;
  iisOpenedWeek: Week | null;
  deductionPending: Money;
  /** Налоговая база года */
  year: {
    salaryGross: Money;
    depositInterest: Money;
    taxesPaid: Money;
    realizedGains: Money;
    dividends: Money;
  };
}

export interface StatusItem {
  id: Id;
  kind: 'car' | 'watch' | 'art' | 'yacht';
  name: string;
  value: Money;
  boughtWeek: Week;
  /** id модели из каталога покупок (config/shop.ts) */
  model?: Id;
  /** цена покупки */
  paid?: Money;
  /** яхта сдаётся в чартер */
  charter?: boolean;
  /** автокредит под залог этой вещи */
  loanId?: Id;
}

export interface Career {
  rank: number;
  since: Week;
  /** неделя последней просьбы о повышении */
  askedWeek: Week | null;
}

// ───────── макро ─────────
export interface Macro {
  inflationYoY: number;
  cpi: number;
  keyRate: number;
  nextMeetingWeek: Week;
  rateForecast: number | null;
  gdpIndex: number;
  outputGap: number;
  unemployment: number;
  demand: Record<DemandSector, number>;
  fx: Record<Cur, number>; // единиц местной валюты за 1 единицу валюты
  oil: number;
  housingIndex: number;
  yield10: number;
  signals: { kind: 'yieldInversion' | 'peHigh' | 'delinquency' | 'commodityDrop'; since: Week }[];
  hidden: { phase: Phase; phaseStart: Week; phaseLen: number; falseSignalUntil: Week };
  importCost: number; // множитель себестоимости импортного сырья
  creditTight: number; // 0..1 насколько банки закрыли кредитование
}

export interface CrisisSchedule {
  templateId: Id;
  signalsFrom: Week;
  impact: Week;
  bottom: Week;
  recovery: Week;
  resolved: boolean;
}

// ───────── рынок ─────────
export interface Company {
  id: Id;
  ticker: string;
  name: string;
  sector: Sector;
  shares: number;
  beta: number;
  vol: number; // годовая идиосинкратическая волатильность
  revenueQ: Money; // выручка последнего квартала
  marginQ: number;
  baseMargin: number;
  growth: number; // годовой тренд
  debt: Money;
  equity: Money;
  payout: number;
  divSuspended: boolean;
  reports: { week: Week; revenue: Money; net: Money; consensus: Money }[];
  reportOffset: number;
  consensus: Money | null;
  price: Money;
  prevPrice: Money;
  bar: { o: Money; h: Money; l: Money; c: Money; path: Money[] };
  history: Money[]; // цены закрытия по неделям
  pl: { fair: number; market: number; sector: number; idio: number; news: number; style: number };
  plPrev: { fair: number; market: number; sector: number; idio: number; news: number; style: number };
  lastDiv: Money;
  status: 'listed' | 'bankrupt';
  isPlayer: boolean;
  hidden: { problem: 'none' | 'fraud' | 'hiddenDebt'; revealWeek: Week };
}

export interface Bond {
  id: Id;
  name: string;
  issuer: 'gov' | 'corp';
  rating: 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B';
  face: Money;
  coupon: number;
  maturity: Week;
  price: Money;
  status: 'active' | 'defaulted' | 'matured';
  tenor?: number; // срок перевыпуска корпоративного займа, лет
}

export interface Coin {
  id: Id;
  ticker: string;
  name: string;
  price: Money;
  hype: number;
  vol: number;
  status: 'active' | 'dead';
  history: Money[];
}

export interface Market {
  sentiment: number;
  /** Фактор «стоимость против роста»: недельная доходность дешёвых бумаг относительно дорогих, AR(1) */
  valueRet: number;
  sentimentTarget: number;
  sector: Record<Sector, number>;
  sectorTarget: Record<Sector, number>;
  index: number; // индекс, старт 1000
  indexHistory: number[];
  indexFundNav: Money;
  bondFundNav: Money;
  goldFundNav: Money;
  gold: Money; // цена грамма
  goldHistory: Money[];
  coins: Coin[];
  bonds: Bond[];
}

// ───────── банк ─────────
export type LoanKind = 'consumer' | 'card' | 'mortgage' | 'business' | 'micro';
export interface Bank {
  id: Id;
  name: string;
  status: 'active' | 'revoked';
  depSpread: number;
  loanSpread: number;
  hidden: { reliability: number };
}

export type AccountKind = 'card' | 'savings' | 'deposit' | 'broker' | 'iis' | 'crypto' | 'alt' | 'fx' | 'business';
export interface Account {
  id: Id;
  kind: AccountKind;
  cur: Cur;
  bal: Money;
  name: string;
  bankId?: Id;
  businessId?: Id;
  rate?: number;
  termEnd?: Week;
  opened: Week;
  accrued: number; // начисленные, но не проведённые проценты (в минорных единицах, дробные)
  closed?: boolean;
}

export interface Loan {
  id: Id;
  bankId: Id;
  kind: LoanKind;
  businessId?: Id;
  personal: boolean; // личное поручительство / личный долг
  principal: Money;
  balance: Money;
  rate: number;
  termMonths: number;
  payment: Money;
  limit?: Money; // для карты
  graceUntil: Week | null;
  start: Week;
  nextDue: Week;
  overdueWeeks: number;
  accrued: number;
  collateralId?: Id;
  closed?: boolean;
}

// ───────── инвестиции ─────────
export type HoldingKind = 'stock' | 'bond' | 'fund' | 'gold' | 'crypto' | 'p2p' | 'venture';
export interface Holding {
  id: Id;
  acc: Id;
  kind: HoldingKind;
  ref: Id;
  qty: number;
  cost: Money; // суммарная стоимость покупки
  opened: Week;
}
export interface Order {
  id: Id;
  acc: Id;
  kind: 'stock';
  ref: Id;
  side: 'buy' | 'sell';
  type: 'limit' | 'stop';
  qty: number;
  price: Money;
  created: Week;
}

// ───────── бизнес ─────────
export type Channel = 'local' | 'social' | 'search' | 'aggregator';
export interface Employee {
  id: Id;
  name: string;
  role: string;
  skill: number;
  salary: Money;
  loyalty: number;
  hired: Week;
}
export interface BizMonth {
  m: number;
  revenue: Money;
  cogs: Money;
  rent: Money;
  payroll: Money;
  marketing: Money;
  fees: Money;
  other: Money;
  tax: Money;
  interest: Money;
  net: Money;
  customers?: number;
  newCustomers?: number;
  lostCustomers?: number;
}
export interface Business {
  id: Id;
  templateId: Id;
  name: string;
  opened: Week;
  stage: 'rampup' | 'operating' | 'distress' | 'closed';
  ramp: number;
  legal: 'self' | 'ip' | 'llc';
  tax: 'npd' | 'usn6' | 'usn15';
  acc: Id;
  franchise: boolean;
  price: Money;
  quality: number; // 1..5
  reputation: number; // 0..100
  customers: number;
  marketing: Record<Channel, Money>; // в неделю
  staff: Employee[];
  manager: Employee | null;
  inventory: Money;
  receivables: { week: Week; amt: Money }[];
  equipment: Money;
  rent: Money; // в месяц
  rentIndexWeek: Week;
  leaseEnd: Week;
  propertyId?: Id;
  competitors: number;
  highMarginWeeks: number;
  mods: { field: 'traffic' | 'conversion' | 'cogs' | 'churn'; mult: number; until: Week }[];
  cur: BizMonth;
  months: BizMonth[];
  firstSale: boolean;
  weeksNegative: number;
  withdrewWhileIndebted: boolean;
  cpiAtOpen: number;
  pmf: number; // скрытое попадание в рынок (SaaS и др.), 1 = норма
  saleOffer: { price: Money; until: Week } | null;
  saleSearchUntil: Week | null;
  candidates: Employee[];
  lastNet4: Money[];
}

export interface Listing {
  id: Id;
  templateId: Id;
  name: string;
  ask: Money;
  claimedMonthly: Money;
  expires: Week;
  dd: boolean;
  revealed: string[];
  rounds: number;
  lastCounter: Money | null;
  hidden: { trueFactor: number; issues: string[]; minPrice: Money; patience: number };
}

// ───────── недвижимость ─────────
export interface Property {
  id: Id;
  kind: 'studio' | 'r1' | 'r2' | 'retail' | 'warehouse' | 'home';
  district: 'outskirts' | 'midtown' | 'center';
  /** для kind 'home': id дома из каталога покупок */
  homeId?: Id;
  name: string;
  area: number;
  bought: Money;
  value: Money;
  living: boolean;
  tenant: { rent: Money; until: Week; reliability: number } | null;
  vacantSince: Week | null;
  mortgageId: Id | null;
  businessId: Id | null;
  sale: { ask: Money; listed: Week; urgent: boolean; until: Week } | null;
}
export interface PropertyOffer {
  id: Id;
  kind: Property['kind'];
  district: Property['district'];
  area: number;
  price: Money;
  expires: Week;
}

// ───────── прочее ─────────
export interface Deal {
  id: Id;
  name: string;
  cost: Money;
  expectedReturn: number;
  weeks: number;
  expires: Week;
  bought: Week | null;
  hidden: { realReturn: number; stuck: boolean };
}
export interface AltOffer {
  id: Id;
  kind: 'venture' | 'p2p';
  name: string;
  min: Money;
  rate?: number;
  expires: Week;
  hidden: { multiple: number; exitWeeks: number; defaultRate: number };
}

export interface ActiveEvent {
  iid: Id;
  eventId: Id;
  fired: Week;
  params: Record<string, string | number>;
  deadline: Week;
  businessId?: Id;
}
export interface ScheduledEffect {
  at: Week;
  effects: Effect[];
  businessId?: Id;
  src: T;
}

export type Effect =
  | { k: 'money'; amt: Money; target?: 'card' | 'business'; reason?: string }
  | { k: 'moneyPctRevenue'; pct: number }
  | { k: 'stress'; d: number }
  | { k: 'reputation'; d: number }
  | { k: 'skill'; skill: SkillId; d: number }
  | { k: 'mod'; field: 'traffic' | 'conversion' | 'cogs' | 'churn'; mult: number; weeks: number }
  | { k: 'loseEmployee'; best?: boolean }
  | { k: 'competitor'; d: number }
  | { k: 'rentMult'; mult: number }
  | { k: 'credit'; d: number }
  | { k: 'salaryMult'; mult: number }
  | { k: 'loseJob' }
  | { k: 'fraudLoss'; pctCash: number }
  | { k: 'pyramid'; amt: Money }
  | { k: 'news'; key: string }
  | { k: 'sellBiz'; mult: number }
  | { k: 'evict' }
  | { k: 'quality'; d: number }
  | { k: 'propDamage'; amt: Money }
  | { k: 'sellModel'; model: Id; amt: Money };

export interface EventsState {
  active: ActiveEvent[];
  last: Record<Id, Week>;
  lastAny: Week;
  lastMajor: Week;
  pity: number;
  pyramid: { amt: Money; start: Week; collapse: Week } | null;
}

export interface Rival {
  name: string;
  strategy: 'cautious' | 'aggressive';
  netWorth: Money;
  businesses: number;
  history: Money[];
}

export interface AutoRules {
  reinvestDividends: boolean;
  salaryToSavingsPct: number;
  minCushionMonths: number;
  minorPolicy: 'auto' | 'ask';
  /** Автозамена ушедших сотрудников через агентство (по умолчанию включено) */
  autoHire?: boolean;
  /** Индексация цен бизнеса на инфляцию раз в год (по умолчанию включено) */
  autoPrice?: boolean;
}

export interface NewsItem {
  id: Id;
  week: Week;
  kind: 'macro' | 'company' | 'sector' | 'player' | 'rival' | 'rate' | 'crisis' | 'bank';
  text: T;
  refId?: Id;
}

export type AssetClass = 'cash' | 'deposits' | 'stocks' | 'bonds' | 'funds' | 'fx' | 'gold' | 'crypto' | 'realEstate' | 'business' | 'alt' | 'items';

export interface Snapshot {
  w: Week;
  nw: Money;
  real: Money;
  debt: Money;
  cls: Record<AssetClass, Money>;
  rival: Money;
  cpi: number;
  idx: number;
  rate: number;
  infl: number;
  fx: number;
}

export interface YearReport {
  year: number;
  nwStart: Money;
  nwEnd: Money;
  realReturn: number;
  inflation: number;
  indexReturn: number;
  taxes: Money;
  best: T | null;
  worst: T | null;
}

export interface Review {
  week: Week;
  kind: 'loss' | 'bankruptcy';
  loss: Money;
  cause: T;
  warnings: T[];
  advice: T[];
}

export interface GameState {
  version: number;
  seed: number;
  scenarioId: string | null;
  startDate: string;
  week: Week;
  difficulty: Difficulty;
  profile: ProfileId;
  goal: GoalId;
  rules: { noBusiness?: boolean; noLoans?: boolean; noMarket?: boolean; forceCrisis?: { id: string; week: Week } };
  player: Player;
  macro: Macro;
  crisis: CrisisSchedule | null;
  crisesDone: string[];
  companies: Company[];
  market: Market;
  banks: Bank[];
  accounts: Account[];
  loans: Loan[];
  holdings: Holding[];
  orders: Order[];
  properties: Property[];
  propertyOffers: PropertyOffer[];
  businesses: Business[];
  listings: Listing[];
  deals: Deal[];
  altOffers: AltOffer[];
  events: EventsState;
  scheduled: ScheduledEffect[];
  rival: Rival;
  autoRules: AutoRules;
  news: NewsItem[];
  history: Snapshot[];
  achievements: Id[];
  stats: Record<string, number>;
  yearReports: YearReport[];
  reviews: Review[];
  mentor: { done: Id[]; skipped: boolean };
  bankruptcy: { kind: 'restructuring'; until: Week; monthly: Money } | null;
  gameOver: { reason: T; week: Week } | null;
  franchisees: number;
  mgmtCompany: boolean;
  ipoDone: boolean;
  nextId: number;
}

// ───────── команды и отчёты ─────────
export type Action =
  | { t: 'transfer'; from: Id; to: Id; amt: Money }
  | { t: 'openSavings'; bankId: Id; amt: Money }
  | { t: 'openDeposit'; bankId: Id; amt: Money; months: 3 | 6 | 12 | 36 }
  | { t: 'closeAccount'; acc: Id }
  | { t: 'openBroker'; iis?: boolean }
  | { t: 'loanApply'; bankId: Id; kind: LoanKind; amt: Money; months: number; businessId?: Id }
  | { t: 'loanPrepay'; loanId: Id; amt: Money; mode: 'term' | 'payment' }
  | { t: 'cardRepay'; loanId: Id; amt: Money }
  | { t: 'buy'; acc: Id; kind: HoldingKind; ref: Id; qty: number }
  | { t: 'sell'; holdingId: Id; qty: number }
  | { t: 'short'; acc: Id; ref: Id; qty: number }
  | { t: 'order'; acc: Id; ref: Id; side: 'buy' | 'sell'; type: 'limit' | 'stop'; qty: number; price: Money }
  | { t: 'cancelOrder'; id: Id }
  | { t: 'fxBuy'; cur: Cur; amt: Money }
  | { t: 'fxSell'; cur: Cur; amt: Money }
  | { t: 'dealBuy'; id: Id }
  | { t: 'altInvest'; id: Id; amt: Money }
  | { t: 'bizOpen'; templateId: Id; legal: Business['legal']; tax: Business['tax']; franchise: boolean; name?: string }
  | { t: 'bizSet'; id: Id; price?: Money; quality?: number; marketing?: Partial<Record<Channel, Money>> }
  | { t: 'bizHire'; id: Id; candidateId: Id }
  | { t: 'bizHireManager'; id: Id }
  | { t: 'bizFire'; id: Id; employeeId: Id }
  | { t: 'bizRaise'; id: Id; employeeId: Id; pct: number }
  | { t: 'bizTransfer'; id: Id; amt: Money; dir: 'in' | 'out' }
  | { t: 'bizSell'; id: Id }
  | { t: 'bizAcceptSale'; id: Id }
  | { t: 'bizClose'; id: Id }
  | { t: 'listingDD'; id: Id }
  | { t: 'listingOffer'; id: Id; price: Money }
  | { t: 'listingAccept'; id: Id }
  | { t: 'propBuy'; offerId: Id; mortgage: boolean; bankId?: Id; down?: Money; years?: number; living?: boolean }
  | { t: 'propSell'; id: Id; urgent: boolean }
  | { t: 'propToBusiness'; id: Id; businessId: Id | null }
  | { t: 'jobQuit' }
  | { t: 'jobSearch'; fte: 1 | 0.5 }
  | { t: 'lifestyle'; level: number }
  | { t: 'vacation' }
  | { t: 'course'; skill: SkillId }
  | { t: 'buyItem'; kind: 'car' | 'watch' | 'art' }
  | { t: 'shopBuy'; id: Id; loan?: boolean; down?: Money; months?: number; living?: boolean; bankId?: Id }
  | { t: 'charter'; id: Id; on: boolean }
  | { t: 'moveIn'; id: Id }
  | { t: 'dream'; id: Id | null }
  | { t: 'askPromotion' }
  | { t: 'sellItem'; id: Id }
  | { t: 'eventChoose'; iid: Id; choice: number }
  | { t: 'autoRules'; rules: AutoRules }
  | { t: 'bankruptcyFile'; mode: 'restructuring' | 'liquidation' }
  | { t: 'franchiseSell' }
  | { t: 'ipo' }
  | { t: 'mgmtCo'; on: boolean }
  | { t: 'advisor' }
  | { t: 'viewReport' }
  | { t: 'mentorSkip' }
  | { t: 'dev'; cmd: 'money'; amt: Money }
  | { t: 'dev'; cmd: 'event'; id: Id }
  | { t: 'dev'; cmd: 'crisis'; id: Id };

export type StopReason =
  | 'majorEvent' | 'marginCall' | 'overdue' | 'cashShortfall' | 'cashGapForecast'
  | 'rateMeeting' | 'milestone' | 'yearEnd' | 'bankruptcy' | 'gameOver' | 'crisis';

export interface Cause {
  label: T;
  amt: Money;
  src: 'cash' | 'reval';
}

export interface WeekReport {
  week: Week;
  nwStart: Money;
  nwEnd: Money;
  causes: Cause[];
  stops: StopReason[];
  milestones: T[];
  newAchievements: Id[];
  txCount: number;
}

export interface TickResult {
  state: GameState;
  txs: Tx[];
  report: WeekReport;
}

export interface Preview {
  cashDelta: Money;
  paymentDelta: Money;
  dti: number;
  cushion: number;
  warnings: T[];
}
