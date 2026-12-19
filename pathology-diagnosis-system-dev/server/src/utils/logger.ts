import pino from 'pino';
import { config } from '../config';

/** 全局结构化日志(JSON 行,级别经 LOG_LEVEL 配置);HTTP 访问日志见 app.ts 的 pino-http */
export const logger = pino({
  level: config.logLevel,
  timestamp: pino.stdTimeFunctions.isoTime,
  base: { app: 'pathology' },
});
