import express from 'express';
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
import { uploadsDir } from './utils/imageStore';

initDb();

const app = express();
// 报告图片静态服务(随机文件名,置于 /api 鉴权守卫之前)——数据库仅存 /api/uploads/<名> 相对路径
app.use('/api/uploads', express.static(uploadsDir));
// CORS 白名单:默认仅允许本机开发来源;生产环境通过 CORS_ORIGINS 环境变量配置域名白名单(逗号分隔)
const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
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

app.use('/api', authGuard);
app.use('/api/auth', authRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/patients', patientsRoutes);
app.use('/api/cases', casesRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/ai', aiRoutes);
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
