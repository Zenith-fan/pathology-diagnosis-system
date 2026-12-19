import { db } from '../db';
import { SPECIMEN_TYPES } from '../domain/enums';
import { fmtDateTime } from '../utils/datetime';

interface NameValue {
  name: string;
  value: number;
}

export interface DashboardData {
  overview: {
    totalCases: number;
    thisMonth: number;
    signed: number;
    malignantRatio: number;
    pending: Record<string, number>;
  };
  monthly: Array<Record<string, string | number>>;
  bySpecimenType: NameValue[];
  byStatus: NameValue[];
  byCategory: NameValue[];
}

const PENDING_STATUSES = ['待取材', '待制片', '待初诊', '待审核'];

/** 看板内存缓存:TTL 60s,避免每次全表扫描(数据变更最多延迟 60 秒可见) */
const CACHE_TTL_MS = 60_000;
const cache = new Map<number, { data: DashboardData; at: number }>();

export function dashboard(year: number): DashboardData {
  const hit = cache.get(year);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  const data = computeDashboard(year);
  cache.set(year, { data, at: Date.now() });
  return data;
}

function computeDashboard(year: number): DashboardData {
  const from = `${year}-01-01 00:00:00`;
  const to = `${year}-12-31 23:59:59`;

  const count = (sql: string, ...args: unknown[]): number =>
    (db.prepare(sql).get(...args) as { n: number }).n;

  const totalCases = count(
    'SELECT COUNT(*) AS n FROM cases WHERE received_at >= ? AND received_at <= ?',
    from,
    to,
  );
  const thisMonthPrefix = fmtDateTime().slice(0, 7);
  const thisMonth = count('SELECT COUNT(*) AS n FROM cases WHERE received_at LIKE ?', `${thisMonthPrefix}%`);
  const signed = count(
    "SELECT COUNT(*) AS n FROM cases WHERE status = '已签发' AND received_at >= ? AND received_at <= ?",
    from,
    to,
  );

  const byCategory = db
    .prepare(
      `SELECT r.diagnosis_category AS name, COUNT(*) AS value
       FROM reports r JOIN cases c ON c.id = r.case_id
       WHERE c.status = '已签发' AND c.received_at >= ? AND c.received_at <= ? AND r.diagnosis_category IS NOT NULL
       GROUP BY r.diagnosis_category`,
    )
    .all(from, to) as NameValue[];
  const malignant = byCategory.find((r) => r.name === '恶性')?.value ?? 0;
  const malignantRatio = signed > 0 ? malignant / signed : 0;

  const pending: Record<string, number> = { 待取材: 0, 待制片: 0, 待初诊: 0, 待审核: 0 };
  (
    db
      .prepare(`SELECT status AS name, COUNT(*) AS value FROM cases WHERE status IN ('待取材','待制片','待初诊','待审核') GROUP BY status`)
      .all() as NameValue[]
  ).forEach((r) => {
    pending[r.name] = r.value;
  });

  // 月度 × 标本类型透视（12 个月，缺月补零）
  const monthly: Array<Record<string, string | number>> = [];
  for (let m = 1; m <= 12; m++) {
    const entry: Record<string, string | number> = { month: `${year}-${String(m).padStart(2, '0')}` };
    for (const t of SPECIMEN_TYPES) entry[t] = 0;
    monthly.push(entry);
  }
  (
    db
      .prepare(
        `SELECT SUBSTR(received_at, 1, 7) AS month, specimen_type AS type, COUNT(*) AS n
         FROM cases WHERE received_at >= ? AND received_at <= ? GROUP BY month, type`,
      )
      .all(from, to) as Array<{ month: string; type: string; n: number }>
  ).forEach((r) => {
    const idx = Number(r.month.slice(5, 7)) - 1;
    if (monthly[idx] && r.type in monthly[idx]) monthly[idx][r.type] = r.n;
  });

  const bySpecimenType = db
    .prepare('SELECT specimen_type AS name, COUNT(*) AS value FROM cases WHERE received_at >= ? AND received_at <= ? GROUP BY specimen_type')
    .all(from, to) as NameValue[];
  const byStatus = db
    .prepare('SELECT status AS name, COUNT(*) AS value FROM cases WHERE received_at >= ? AND received_at <= ? GROUP BY status')
    .all(from, to) as NameValue[];

  return { overview: { totalCases, thisMonth, signed, malignantRatio, pending }, monthly, bySpecimenType, byStatus, byCategory };
}
