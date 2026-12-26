import express from 'express';
import crypto from 'node:crypto';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authGuard } from './middleware/auth';
import { apiNotFound, errorHandler } from './middleware/error';
import { initDb } from './db/init';
import authRoutes from './routes/auth';
import metaRoutes from './routes/meta';
import usersRoutes from './routes/users';
import patientsRoutes from './routes/patients';
import casesRoutes from './routes/cases';
import statsRoutes from './routes/stats';
import aiRoutes from './routes/ai';
import aiImageRoutes from './routes/aiImage';
import caseExtrasRoutes from './routes/caseExtras';
import reportDeliveryRoutes from './routes/reportDelivery';
import messagesRoutes from './routes/messages';
import { uploadsDir } from './utils/imageStore';
import { config } from './config';
import { db } from './db';
import { VERSION } from './version';
import pinoHttp from 'pino-http';
import { logger } from './utils/logger';

initDb();

const app = express();
/** 访问日志用：隐藏 SSE 通过查询参数传递的登录 token */
const redactUrl = (url: string | undefined): string =>
  String(url ?? '').replace(/([?&]token=)[^&]*/i, '$1[REDACTED]');

// 结构化访问日志:每请求分配 reqId(响应头 X-Request-Id),level/耗时/状态一体输出
app.use(
  pinoHttp({
    logger,
    genReqId: () => crypto.randomUUID().slice(0, 8),
    // 访问日志脱敏：不记录登录 token(Authorization 头)与 SSE 的 ?token= 查询参数
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: redactUrl(req.url),
          remoteAddress: req.remoteAddress,
          remotePort: req.remotePort,
        };
      },
    },
    customSuccessMessage: (req, res) => `${req.method} ${redactUrl(req.url)} ${res.statusCode}`,
    customErrorMessage: (req, res, err) =>
      `${req.method} ${redactUrl(req.url)} ${res.statusCode}: ${err.message}`,
  }),
);
// 报告图片静态服务(随机文件名,置于 /api 鉴权守卫之前)——数据库仅存 /api/uploads/<名> 相对路径
app.use('/api/uploads', express.static(uploadsDir));
// CORS 白名单(config.ts 统一管理,.env 的 CORS_ORIGINS 可覆盖)
const corsOrigins = config.corsOrigins;
app.use(
  cors({
    origin(origin, callback) {
      // 非浏览器请求(无 Origin,如 curl/同端口页面)放行
      if (!origin || corsOrigins.includes(origin)) callback(null, true);
      else callback(null, false); // 不在白名单:不回 CORS 头,浏览器拦截
    },
  }),
);
app.use(express.json({ limit: '8mb' })); // 报告图片以 dataURL 提交，两栏最多 12 张压缩图

// 健康检查(免鉴权,容器探针/负载均衡用)
app.get('/api/health', (_req, res) => {
  let dbOk = false;
  try {
    db.prepare('SELECT 1').get();
    dbOk = true;
  } catch {
    dbOk = false;
  }
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    db: dbOk ? 'ok' : 'error',
    version: VERSION,
    uptimeSec: Math.round(process.uptime()),
  });
});

app.use('/api', authGuard);
app.use('/api/auth', authRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/patients', patientsRoutes);
app.use('/api/cases', casesRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/ai-image', aiImageRoutes);
app.use('/api/cases', caseExtrasRoutes);
app.use('/api/cases', reportDeliveryRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api', apiNotFound);

// 生产模式：托管前端构建产物，单端口交付（Express 5 通配符语法）
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

app.use(errorHandler);

export default app;
