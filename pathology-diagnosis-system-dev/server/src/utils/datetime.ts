const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 本地时间 YYYY-MM-DD HH:mm:ss。
 * SQLite 全程存此格式（勿用 CURRENT_TIMESTAMP——那是 UTC，会差 8 小时），
 * 该格式字符串的直接比较即日期时间比较，范围过滤可用。
 */
export function fmtDateTime(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 本地日期 YYYY-MM-DD */
export function fmtDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
