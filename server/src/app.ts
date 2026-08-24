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

initDb();

const app = express();
app.use(cors());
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
