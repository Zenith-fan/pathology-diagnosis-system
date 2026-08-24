import app from './app';
import { scheduleBackups } from './utils/backup';

const PORT = 3001;

app.listen(PORT, () => {
  console.log(`病理报告管理系统 API 已启动: http://localhost:${PORT}`);
  console.log('前端开发模式请访问 http://localhost:5173（Vite 代理 /api 到本服务）');
  scheduleBackups(); // 每日自动备份(保留 7 份)
});
