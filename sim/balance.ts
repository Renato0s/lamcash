/**
 * npm run balance — прогон ботов по seed и проверка коридоров.
 * Запускает 4 процесса параллельно; дочерний процесс считает свою часть заданий и печатает JSON.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { BOTS, runBot, type BotId, type RunResult } from './bots';
import { checkTargets, type Stats } from './targets';

const SEEDS = Number(process.env.SEEDS ?? 10);
// 20 партий на предысторию: на 6 медиана бизнеса шумит сильнее допуска в 30%
const BG_SEEDS = Number(process.env.BG_SEEDS ?? 20);
const BGS = ['student', 'seller', 'office', 'programmer'];
/** ONLY=indexer,value — быстрый прогон части ботов (коридоры по остальным не проверяются) */
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

type Job = { bot: BotId; seed: number; bg?: string; years: number };
function jobs(): Job[] {
  const j: Job[] = [];
  for (const bot of BOTS) if (!ONLY || ONLY.has(bot)) for (let i = 0; i < SEEDS; i++) j.push({ bot, seed: 1000 + i * 7919, years: 30 });
  for (const bg of BGS) for (const bot of ['indexer', 'entrepreneur'] as BotId[]) if (!ONLY || ONLY.has(bot)) for (let i = 0; i < BG_SEEDS; i++) j.push({ bot, seed: 5000 + i * 104729, bg, years: 20 });
  return j;
}

const part = process.argv.find((a) => a.startsWith('--part='));
if (part) {
  const [k, n] = part.slice(7).split('/').map(Number);
  const res = jobs().filter((_, i) => i % n === k).map((j) => ({ ...runBot(j.bot, j.seed, j.bg ? { background: j.bg as never } : {}, j.years), bgRun: !!j.bg }));
  process.stdout.write(JSON.stringify(res));
} else {
  const N = 4;
  const t0 = Date.now();
  const parts = await Promise.all(
    Array.from({ length: N }, (_, k) =>
      new Promise<(RunResult & { bgRun: boolean })[]>((ok, fail) => {
        const p = spawn(process.execPath, [...process.execArgv, process.argv[1], `--part=${k}/${N}`], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        p.stdout.on('data', (d) => (buf += d));
        p.on('close', (code) => (code === 0 ? ok(JSON.parse(buf)) : fail(new Error('part ' + k + ' code ' + code))));
      }),
    ),
  );
  const all = parts.flat();
  const q = (a: number[], p: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p + 0.5))];
  };
  const stats = {} as Stats;
  console.log('\nБот            медиана 10 л.   медиана 30 л.      p10 (30)      p90 (30)  банкротства  просадка');
  for (const bot of BOTS) {
    const rs = all.filter((r) => r.bot === bot && !r.bgRun);
    if (!rs.length) continue;
    const st = { med10: q(rs.map((r) => r.real10), 0.5), med30: q(rs.map((r) => r.real30), 0.5), p10: q(rs.map((r) => r.real30), 0.1), p90: q(rs.map((r) => r.real30), 0.9), bankrupt: rs.filter((r) => r.bankrupt || r.gameOver).length / rs.length, mdd: q(rs.map((r) => r.maxDrawdown), 0.5) };
    stats[bot] = st;
    const f = (x: number) => Math.round(x).toLocaleString('ru-RU').padStart(14);
    console.log(bot.padEnd(13), f(st.med10), f(st.med30), f(st.p10), f(st.p90), ((st.bankrupt * 100).toFixed(0) + '%').padStart(12), ((st.mdd * 100).toFixed(0) + '%').padStart(9));
  }
  const bg: Record<string, { indexer: number; entrepreneur: number }> = {};
  for (const b of BGS) {
    const rs = all.filter((r) => r.bgRun && r.bg === b);
    bg[b] = { indexer: q(rs.filter((r) => r.bot === 'indexer').map((r) => r.real30), 0.5), entrepreneur: q(rs.filter((r) => r.bot === 'entrepreneur').map((r) => r.real30), 0.5) };
  }
  console.log('\nПо предысториям (20 лет, медиана реального капитала):');
  for (const [k, v] of Object.entries(bg)) console.log('  ' + k.padEnd(11), 'индекс', Math.round(v.indexer).toLocaleString('ru-RU').padStart(14), ' бизнес', Math.round(v.entrepreneur).toLocaleString('ru-RU').padStart(14));
  // доля партий (тот же seed), где бот обогнал индексного
  const win: Record<string, number> = {};
  const idx = new Map(all.filter((r) => r.bot === 'indexer' && !r.bgRun).map((r) => [r.seed, r.real30]));
  for (const bot of BOTS.filter((b) => b !== 'indexer')) {
    const rs = all.filter((r) => r.bot === bot && !r.bgRun && idx.has(r.seed));
    win[bot] = rs.filter((r) => r.real30 > idx.get(r.seed)!).length / Math.max(1, rs.length);
  }
  console.log('\nОбгоняет индекс (доля партий):', Object.entries(win).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(' · '));
  if (ONLY) {
    console.log('\nЧастичный прогон (ONLY): коридоры не проверяются.');
    process.exit(0);
  }
  const checks = checkTargets(stats, bg, win);
  console.log('\nКоридоры:');
  for (const c of checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.name} — ${c.detail}`);
  const ms = all.map((r) => r.ms / r.weeks);
  console.log(`\nПрогонов ${all.length}, ${((Date.now() - t0) / 1000).toFixed(0)} с, средний тик с ботом ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(2)} мс`);
  writeFileSync('sim/last-balance.json', JSON.stringify({ stats, bg, win, checks }, null, 2));
  if (checks.some((c) => !c.ok)) process.exitCode = 1;
}
