# 病理报告管理系统

科室级病理报告管理系统：标本登记 → 取材 → 制片 → 初诊 → 审核签发双签 → A5 报告打印，附统计看板、站内实时通知与 AI 助手。

## 功能特性

- **全流程状态机**：前后端共享同一份声明式状态机（`shared/src/domain.ts`），后端事务内强校验状态/角色/必填备注，前端同构引用控制按钮显隐
- **报告书写**：肉眼/镜下所见、病理诊断与分类（恶性/良性/交界性/炎症/其他）、配图压缩上传；每次实质修改自动快照，历史版本可回看
- **病例域扩展**：标本取材号/蜡块号/切片号管理（技师）、免疫组化结果登记（初检医师）
- **患者库**：患者建档、检索、历史送检记录关联展示
- **站内通知**：病例流转到新状态时按责任角色实时推送（SSE），顶栏铃铛 + 未读数
- **AI 助手**：多会话聊天（流式输出、语音输入、查询患者直达病例）、初诊/报告草稿生成
- **统计看板**：工作量与状态分布、诊断分类等多维统计（ECharts）
- **账号体系**：密码登录、验证码登录/找回密码（演示模式）、个人资料、修改密码、注销账号
- **运维内建**：结构化日志（pino）、每日自动备份、健康检查、登录限流、改密后旧会话吊销

## 技术栈

- 后端：Node.js + Express 5 + better-sqlite3 (SQLite) + TypeScript
- 前端：React 18 + Vite + Ant Design 5 + ECharts

## 项目结构

```
shared/src/domain.ts   前后端共享领域包：枚举、状态机、公共 DTO（唯一真源）
server/src             后端：routes(zod 校验) → services(业务) → db(SQLite)
web/src                前端：pages / components / api / stores
```

## 快速开始

```bash
npm run setup    # 安装根目录 / server / web 三处依赖
npm run dev      # 同时启动后端(3001)与前端开发服务器(5173)
```

浏览器访问 http://localhost:5173

## 配置与环境变量

服务端配置集中在 `server/src/config.ts`（zod 校验），可通过 `server/.env` 覆盖（模板见 `server/.env.example`）：端口 `PORT`、数据目录 `DATA_DIR`、token 有效期 `TOKEN_TTL_DAYS`、CORS 白名单 `CORS_ORIGINS`、日志级别 `LOG_LEVEL`。

## AI 助手配置

AI 功能经 OpenAI 兼容接口调用大模型，配置文件为 `server/data/ai-config.json`（该目录已被 gitignore，key 不入库，首次使用需手动创建）：

```json
{
  "apiKey": "<你的 API Key>",
  "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
  "model": "glm-4.6",
  "visionModel": "glm-4.5v"
}
```

`baseUrl`/`model`/`visionModel` 可省略（用上表默认值），仅需填 `apiKey`。未配置时 AI 相关接口返回 503，其余功能不受影响。会话与消息落库于 `ai_conversations` / `ai_messages`。

## 测试

```bash
npm --prefix server test    # vitest:状态机不变量 + 流转/权限核心逻辑(独立临时库)
```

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

登录页支持自助注册（技师/初检医师/审核医师；管理员由系统预置，不可自助注册），注册成功后自动登录。另支持验证码登录与找回密码——验证码为演示模式，明文随接口返回由前端展示；接入真实短信/邮件网关时替换 `server/src/utils/verifyCode.ts` 中的发送逻辑即可。

## 业务流程

```
登记送检(技师) → 待取材 → 取材(技师) → 待制片 → 制片(技师) → 待初诊
  → 书写报告+提交初诊(初检医师) → 待审核
      → 审核签发(审核医师) → 已签发 → 打印 A5 报告单
      → 退回(审核医师，需填原因) → 回到待初诊
任意未签发状态可作废（需填原因）；已签发仅管理员可作废
```

## 站内通知

病例每次流转后，系统向下一状态的责任角色群发站内通知（待取材/待制片→技师，待初诊→初检医师，待审核→审核医师），顶栏铃铛展示未读数，点击直达病例。推送基于 SSE（`/api/messages/stream`）实时下发，断线自动重连；同病例旧通知随状态更新自动置为已读，避免点开看到过期状态。

## 打印说明

报告单按 A5 纵向排版。打印时请在浏览器打印对话框中选择纸张 A5；"另存为 PDF"时纸张同样选 A5。建议勾选"背景图形"以保留分隔线。

## 数据

报告图片采用文件存储（`server/data/uploads/`），数据库仅存相对路径 `/api/uploads/<随机名>`；历史上内嵌 base64 的库启动时自动迁移落盘。看板统计带 60 秒内存缓存；数据库每日自动备份至 `server/data/backup/`（保留 7 份，WAL 模式）。

SQLite 数据库文件位于 `server/data/pathology.db`，首次启动自动建表并写入演示数据（约 25 例，覆盖全部状态与标本类型）。删除该文件后重启即可重置演示数据。

部分演示病例的报告带模拟病理图片（程序生成的 H&E 风格示意图，非真实病理图像，仅供演示），生成脚本：`npx tsx server/scripts/genDemoImages.ts`，对已有库回填：`npx tsx server/scripts/backfillDemoImages.ts`。
