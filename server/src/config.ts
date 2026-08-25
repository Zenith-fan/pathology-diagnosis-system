import 'dotenv/config';
import { z } from 'zod';

/**
 * 集中配置:server/.env 可覆盖,启动时 zod 校验(类型安全,非法值直接报错)。
 * 参考 .env.example。
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATA_DIR: z.string().trim().min(1).default('server/data'), // 数据目录(库/上传/备份)
  TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  CORS_ORIGINS: z.string().trim().default('http://localhost:5173,http://127.0.0.1:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`环境变量配置不合法: ${detail}`);
}

export const config = {
  port: parsed.data.PORT,
  dataDir: parsed.data.DATA_DIR,
  tokenTtlDays: parsed.data.TOKEN_TTL_DAYS,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  logLevel: parsed.data.LOG_LEVEL,
} as const;
