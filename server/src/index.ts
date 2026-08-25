import app from './app';
import { config } from './config';
import { scheduleBackups } from './utils/backup';
import { logger } from './utils/logger';

app.listen(config.port, () => {
  logger.info({ port: config.port }, '病理报告管理系统 API 已启动(开发模式前端 http://localhost:5173)');
  scheduleBackups(); // 每日自动备份(保留 7 份)
});
