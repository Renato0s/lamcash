import type { Sector } from '../engine/types';

export interface CompanyDef {
  ticker: string;
  name: string;
  nameEn: string;
  sector: Sector;
  revenue: number; // годовая выручка, млрд ₽
  margin: number;
  growth: number;
  beta: number;
  vol: number;
  payout: number;
  debtRatio: number; // долг / выручка
  price0: number; // стартовая цена акции, ₽
  problem?: 'fraud' | 'hiddenDebt';
  blurb: string;
}

export const SECTOR_LABEL: Record<Sector, string> = {
  banks: 'Банки', oilgas: 'Нефть и газ', metals: 'Металлургия', retail: 'Ритейл',
  it: 'IT', telecom: 'Телеком', development: 'Девелопмент', consumer: 'Потребительские товары',
};

/** Базовый P/E сектора при ключевой ставке 12% и P/S для убыточных */
export const SECTOR_PE: Record<Sector, { pe: number; ps: number; gapBeta: number; rateSens: number }> = {
  banks: { pe: 6, ps: 0.8, gapBeta: 1.3, rateSens: 1 },
  oilgas: { pe: 5.5, ps: 0.6, gapBeta: 0.6, rateSens: 0.7 },
  metals: { pe: 7, ps: 0.6, gapBeta: 1.5, rateSens: 0.8 },
  retail: { pe: 11, ps: 0.4, gapBeta: 0.5, rateSens: 1 },
  it: { pe: 22, ps: 3, gapBeta: 1.1, rateSens: 1.6 },
  telecom: { pe: 9, ps: 1.2, gapBeta: 0.3, rateSens: 1 },
  development: { pe: 7, ps: 0.7, gapBeta: 1.4, rateSens: 1.5 },
  consumer: { pe: 13, ps: 1, gapBeta: 0.4, rateSens: 0.9 },
};

export const COMPANIES: CompanyDef[] = [
  { ticker: 'RSTR', name: 'Ростра Банк', nameEn: 'Rostra Bank', sector: 'banks', revenue: 900, margin: 0.22, growth: 0.07, beta: 1.2, vol: 0.22, payout: 0.5, debtRatio: 0, price0: 310, blurb: 'Крупнейший розничный банк, голубая фишка' },
  { ticker: 'VSKH', name: 'Восход Финанс', nameEn: 'Sunrise Finance', sector: 'banks', revenue: 180, margin: 0.18, growth: 0.1, beta: 1.4, vol: 0.32, payout: 0.25, debtRatio: 0, price0: 64, blurb: 'Агрессивный банк потребкредитов' },
  { ticker: 'ARKA', name: 'Арка Банк', nameEn: 'Arch Bank', sector: 'banks', revenue: 120, margin: 0.15, growth: 0.06, beta: 1.3, vol: 0.3, payout: 0.3, debtRatio: 0, price0: 1250, blurb: 'Корпоративный банк средних размеров' },
  { ticker: 'KPTR', name: 'Капитал Траст', nameEn: 'Capital Trust', sector: 'banks', revenue: 70, margin: 0.2, growth: 0.12, beta: 1.5, vol: 0.38, payout: 0.2, debtRatio: 0, price0: 88, problem: 'hiddenDebt', blurb: 'Быстрорастущий банк с непрозрачной отчётностью' },
  { ticker: 'VLGA', name: 'Волганефть', nameEn: 'Prairie Oil', sector: 'oilgas', revenue: 2400, margin: 0.17, growth: 0.03, beta: 0.9, vol: 0.26, payout: 0.5, debtRatio: 0.25, price0: 720, blurb: 'Вертикально интегрированная нефтяная компания' },
  { ticker: 'PLGZ', name: 'Полярный газ', nameEn: 'Polar Gas', sector: 'oilgas', revenue: 1300, margin: 0.2, growth: 0.04, beta: 0.85, vol: 0.27, payout: 0.45, debtRatio: 0.3, price0: 1480, blurb: 'Газодобыча на севере, экспортёр' },
  { ticker: 'KSPO', name: 'Каспий Ойл', nameEn: 'Gulf Coast Oil', sector: 'oilgas', revenue: 350, margin: 0.14, growth: 0.02, beta: 1.1, vol: 0.34, payout: 0.6, debtRatio: 0.5, price0: 42, blurb: 'Небольшой нефтедобытчик с высокими дивидендами' },
  { ticker: 'ENOL', name: 'Енисей-Ойл', nameEn: 'Mesa Petroleum', sector: 'oilgas', revenue: 220, margin: 0.12, growth: 0.05, beta: 1.2, vol: 0.4, payout: 0.3, debtRatio: 0.7, price0: 260, blurb: 'Закредитованная нефтесервисная компания' },
  { ticker: 'URSP', name: 'Уралсплав', nameEn: 'Ironridge Steel', sector: 'metals', revenue: 650, margin: 0.16, growth: 0.03, beta: 1.3, vol: 0.32, payout: 0.6, debtRatio: 0.2, price0: 145, blurb: 'Сталь, циклический экспортёр' },
  { ticker: 'NRDM', name: 'Норд Металл', nameEn: 'Nord Metals', sector: 'metals', revenue: 1100, margin: 0.28, growth: 0.03, beta: 1.1, vol: 0.28, payout: 0.55, debtRatio: 0.3, price0: 15800, blurb: 'Цветные металлы, голубая фишка' },
  { ticker: 'STVS', name: 'Сталь-Восток', nameEn: 'Eastern Steel', sector: 'metals', revenue: 300, margin: 0.1, growth: 0.02, beta: 1.6, vol: 0.42, payout: 0.3, debtRatio: 0.6, price0: 33, blurb: 'Слабое звено металлургии, высокая долговая нагрузка' },
  { ticker: 'ALSV', name: 'Алмаз Север', nameEn: 'Northstar Mining', sector: 'metals', revenue: 280, margin: 0.3, growth: 0.02, beta: 1.0, vol: 0.3, payout: 0.7, debtRatio: 0.1, price0: 96, blurb: 'Добыча драгоценных камней' },
  { ticker: 'LV24', name: 'Лавка 24', nameEn: 'Corner 24', sector: 'retail', revenue: 2100, margin: 0.035, growth: 0.09, beta: 0.7, vol: 0.24, payout: 0.4, debtRatio: 0.3, price0: 2400, blurb: 'Сеть магазинов у дома' },
  { ticker: 'DMPK', name: 'Дом Покупок', nameEn: 'HomeMart', sector: 'retail', revenue: 900, margin: 0.04, growth: 0.06, beta: 0.8, vol: 0.26, payout: 0.35, debtRatio: 0.4, price0: 520, blurb: 'Гипермаркеты, теряют долю рынка' },
  { ticker: 'EKNM', name: 'Экономка', nameEn: 'ThriftCo', sector: 'retail', revenue: 600, margin: 0.03, growth: 0.11, beta: 0.5, vol: 0.25, payout: 0.3, debtRatio: 0.2, price0: 180, blurb: 'Дискаунтер: в кризис продажи растут' },
  { ticker: 'GRMK', name: 'Гранд Маркет', nameEn: 'Grand Market', sector: 'retail', revenue: 400, margin: 0.05, growth: 0.15, beta: 1.1, vol: 0.33, payout: 0, debtRatio: 0.2, price0: 4100, blurb: 'Онлайн-маркетплейс, быстрый рост' },
  { ticker: 'OBLS', name: 'Облачные системы', nameEn: 'Cloudbase', sector: 'it', revenue: 90, margin: 0.18, growth: 0.2, beta: 1.3, vol: 0.38, payout: 0.1, debtRatio: 0.05, price0: 3200, blurb: 'Облачная инфраструктура, лидер сегмента' },
  { ticker: 'KDLB', name: 'Кодлаб', nameEn: 'Codelab', sector: 'it', revenue: 45, margin: 0.12, growth: 0.18, beta: 1.4, vol: 0.42, payout: 0, debtRatio: 0.1, price0: 410, blurb: 'Корпоративный софт' },
  { ticker: 'NRPL', name: 'Нейроплатформа', nameEn: 'NeuroPlatform', sector: 'it', revenue: 18, margin: -0.25, growth: 0.45, beta: 1.8, vol: 0.6, payout: 0, debtRatio: 0.2, price0: 1150, blurb: 'Растущая убыточная техкомпания: ИИ-сервисы' },
  { ticker: 'YRSF', name: 'Яркий Софт', nameEn: 'Brightsoft', sector: 'it', revenue: 30, margin: 0.22, growth: 0.12, beta: 1.2, vol: 0.36, payout: 0.3, debtRatio: 0.05, price0: 760, problem: 'fraud', blurb: 'Софт для бизнеса, подозрительно стабильная прибыль' },
  { ticker: 'SVVS', name: 'Связь-Восток', nameEn: 'Eastlink Telecom', sector: 'telecom', revenue: 550, margin: 0.12, growth: 0.03, beta: 0.6, vol: 0.2, payout: 0.8, debtRatio: 0.9, price0: 290, blurb: 'Мобильный оператор, дивидендная история' },
  { ticker: 'VLNT', name: 'Волна Телеком', nameEn: 'Wave Telecom', sector: 'telecom', revenue: 300, margin: 0.1, growth: 0.04, beta: 0.7, vol: 0.23, payout: 0.7, debtRatio: 0.8, price0: 58, blurb: 'Фиксированная связь и интернет' },
  { ticker: 'ORBT', name: 'Орбита', nameEn: 'Orbita', sector: 'telecom', revenue: 80, margin: 0.08, growth: 0.1, beta: 1.0, vol: 0.35, payout: 0.2, debtRatio: 0.5, price0: 14, blurb: 'Спутниковая связь, ставка на рост' },
  { ticker: 'KVRT', name: 'Квартал Девелопмент', nameEn: 'Block Development', sector: 'development', revenue: 400, margin: 0.14, growth: 0.06, beta: 1.3, vol: 0.34, payout: 0.4, debtRatio: 0.8, price0: 1300, blurb: 'Жилые кварталы эконом-класса' },
  { ticker: 'NVGR', name: 'Новый Город', nameEn: 'New Town', sector: 'development', revenue: 160, margin: 0.12, growth: 0.1, beta: 1.6, vol: 0.45, payout: 0.2, debtRatio: 1.2, price0: 240, blurb: 'Агрессивный девелопер, много долга' },
  { ticker: 'STGR', name: 'СтройГранит', nameEn: 'Granite Build', sector: 'development', revenue: 120, margin: 0.1, growth: 0.04, beta: 1.2, vol: 0.32, payout: 0.5, debtRatio: 0.4, price0: 77, blurb: 'Стройматериалы' },
  { ticker: 'HLBD', name: 'Хлебный Дом', nameEn: 'Bread House', sector: 'consumer', revenue: 130, margin: 0.08, growth: 0.04, beta: 0.4, vol: 0.2, payout: 0.6, debtRatio: 0.3, price0: 520, blurb: 'Хлебозаводы, защитный актив' },
  { ticker: 'MLKR', name: 'Молочный край', nameEn: 'Dairy Land', sector: 'consumer', revenue: 210, margin: 0.07, growth: 0.05, beta: 0.45, vol: 0.22, payout: 0.5, debtRatio: 0.4, price0: 135, blurb: 'Молочная продукция' },
  { ticker: 'SVPV', name: 'Северный пивовар', nameEn: 'Northern Brewery', sector: 'consumer', revenue: 170, margin: 0.11, growth: 0.02, beta: 0.6, vol: 0.24, payout: 0.7, debtRatio: 0.5, price0: 610, blurb: 'Пиво и напитки' },
  { ticker: 'CHDM', name: 'Чистый дом', nameEn: 'CleanHome', sector: 'consumer', revenue: 95, margin: 0.12, growth: 0.07, beta: 0.5, vol: 0.25, payout: 0.45, debtRatio: 0.2, price0: 2050, blurb: 'Бытовая химия' },
];

export const COINS = [
  { ticker: 'BTK', name: 'Биткоин-К', price: 5_200_000, vol: 0.75, newToken: false },
  { ticker: 'ETX', name: 'Этерикс', price: 240_000, vol: 0.9, newToken: false },
  { ticker: 'MOON', name: 'MoonDoge', price: 12, vol: 1.6, newToken: true },
];

export const GOV_BONDS = [
  { years: 1, name: 'Госзаём-1' },
  { years: 3, name: 'Госзаём-3' },
  { years: 7, name: 'Госзаём-7' },
  { years: 15, name: 'Госзаём-15' },
];

export const CORP_BONDS: { name: string; rating: 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B'; years: number }[] = [
  { name: 'Ростра Банк-обл', rating: 'AAA', years: 3 },
  { name: 'Волганефть-обл', rating: 'AA', years: 5 },
  { name: 'Лавка 24-обл', rating: 'A', years: 3 },
  { name: 'Новый Город-обл', rating: 'BB', years: 2 },
  { name: 'Микрофинанс Плюс (ВДО)', rating: 'B', years: 2 },
];

export const RATING_SPREAD = { AAA: 0.01, AA: 0.018, A: 0.03, BBB: 0.045, BB: 0.07, B: 0.11 };
/** годовая вероятность дефолта вне кризиса */
export const RATING_PD = { AAA: 0.0005, AA: 0.002, A: 0.006, BBB: 0.015, BB: 0.04, B: 0.1 };
