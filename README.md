# 病理报告管理系统

科室级病理报告管理系统：标本登记 → 取材 → 制片 → 初诊 → 审核签发双签 → A5 报告打印，附统计看板。

## 技术栈

- 后端：Node.js + Express 5 + better-sqlite3 (SQLite) + TypeScript
- 前端：React 18 + Vite + Ant Design 5 + ECharts

## 快速开始

```bash
npm run setup    # 安装根目录 / server / web 三处依赖
npm run dev      # 同时启动后端(3001)与前端开发服务器(5173)
```

浏览器访问 http://localhost:5173

## 配置与环境变量

服务端配置集中在 `server/src/config.ts`（zod 校验），可通过 `server/.env` 覆盖（模板见 `server/.env.example`）：端口 `PORT`、数据目录 `DATA_DIR`、token 有效期 `TOKEN_TTL_DAYS`、CORS 白名单 `CORS_ORIGINS`、日志级别 `LOG_LEVEL`。

## 测试

```bash
npm --prefix server test    # vitest:状态机不变量 + 流转/权限核心逻辑(独立临时库)
```

## Docker 部署（推荐）

```bash
docker compose up -d --build   # 一键构建并启动
```

访问 http://localhost:3001。数据持久化在宿主机 `server/data/`（数据库/上传图片/备份），升级重建容器不丢数据。健康检查 `GET /api/health`（db 状态/版本/运行时长）；容器自带 HEALTHCHECK 探针，SIGTERM 优雅退出（停收新请求→等在途完成→关库）。

## 生产模式（单端口 3001）

```bash
npm run build    # 构建前端到 web/dist
npm start        # Express 同时提供 API 与静态页面
```

浏览器访问 http://localhost:3001

## 预置账号（密码均为 123456）

| 工号 | 姓名 | 角色 | 可执行操作 |
|---|---|---|---|
| tech1 | 王技师 | 技师 | 登记送检、取材、制片、作废 |
| patho1 | 陈初检 | 初检医师 | 书写报告、提交初诊 |
| patho2 | 林审核 | 审核医师 | 审核签发、退回 |
| admin | 管理员 | 管理员 | 全部操作 |

登录页支持自助注册（技师/初检医师/审核医师；管理员由系统预置，不可自助注册），注册成功后自动登录。

## 业务流程

```
登记送检(技师) → 待取材 → 取材(技师) → 待制片 → 制片(技师) → 待初诊
  → 书写报告+提交初诊(初检医师) → 待审核
      → 审核签发(审核医师) → 已签发 → 打印 A5 报告单
      → 退回(审核医师，需填原因) → 回到待初诊
任意未签发状态可作废（需填原因）；已签发仅管理员可作废
```

## 打印说明

报告单按 A5 纵向排版。打印时请在浏览器打印对话框中选择纸张 A5；"另存为 PDF"时纸张同样选 A5。建议勾选"背景图形"以保留分隔线。

## 数据

报告图片采用文件存储（`server/data/uploads/`），数据库仅存相对路径 `/api/uploads/<随机名>`；历史上内嵌 base64 的库启动时自动迁移落盘。看板统计带 60 秒内存缓存；数据库每日自动备份至 `server/data/backup/`（保留 7 份，WAL 模式）。

SQLite 数据库文件位于 `server/data/pathology.db`，首次启动自动建表并写入演示数据（约 25 例，覆盖全部状态与标本类型）。删除该文件后重启即可重置演示数据。

部分演示病例的报告带模拟病理图片（程序生成的 H&E 风格示意图，非真实病理图像，仅供演示），生成脚本：`npx tsx server/scripts/genDemoImages.ts`，对已有库回填：`npx tsx server/scripts/backfillDemoImages.ts`。
