import app from './app';
import { config } from './config';
import { db } from './db';
import { logger } from './utils/logger';
import { scheduleBackups } from './utils/backup';

const server = app.listen(config.port, () => {
  logger.info({ port: config.port }, '病理报告管理系统 API 已启动(开发模式前端 http://localhost:5173)');
  scheduleBackups(); // 每日自动备份(保留 7 份)
});

/** 优雅退出:停收新请求 → 等在途请求完成(上限 10s)→ 关库退出 */
function gracefulShutdown(signal: string): void {
  logger.info({ signal }, '收到退出信号,开始优雅关闭');
  server.close(() => {
    try {
      db.close();
      logger.info('数据库已关闭,进程退出');
    } catch (e) {
      logger.error({ err: e instanceof Error ? e.message : String(e) }, '关闭数据库异常');
    }
    process.exit(0);
  });
  // 兜底:超时强制退出(连接未释放等场景)
  setTimeout(() => {
    logger.warn('优雅关闭超时,强制退出');
    try {
      db.close();
    } catch {
      // 已关闭则忽略
    }
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
