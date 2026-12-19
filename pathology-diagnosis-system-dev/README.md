# PATHO VISION · 病理图像智能诊断系统

科室级病理图像智能诊断与报告管理系统：标本登记 → 取材 → 制片 → AI 图像分析 → 初诊 → 审核签发双签 → A5 报告打印，附智能诊断首页、数据洞察、站内实时通知与 AI 助手。

## 功能特性

- **全流程状态机**：前后端共享同一份声明式状态机（`shared/src/domain.ts`），后端事务内强校验状态/角色/必填备注，前端同构引用控制按钮显隐
- **智能诊断首页**：PathoWish 风格的浅薄荷 / 深绿视觉体系，展示年度病例、标本类型、病例状态、诊断分类、最近 AI 分析与最近流转病例
- **AI 图像诊断工作台**：`/diagnosis` 选择在办病例 → 上传图像 → 查看双标签概率、模型来源、警告与免责声明 → 医师复核
- **报告书写**：肉眼/镜下所见、病理诊断与分类（恶性/良性/交界性/炎症/其他）、配图压缩上传；每次实质修改自动快照，历史版本可回看
- **病例域扩展**：标本取材号/蜡块号/切片号管理（技师）、免疫组化结果登记（初检医师）
- **患者库**：患者建档、检索、历史送检记录关联展示；管理员可删除无送检记录的患者（有病例的患者须先处理其病例）
- **站内通知**：病例流转到新状态时按责任角色实时推送（SSE），顶栏铃铛 + 未读数
- **AI 助手**：多会话聊天（流式输出、语音输入、查询患者直达病例）、初诊/报告草稿生成
- **AI 图像辅助诊断**：病例详情页上传 JPEG/PNG，经独立 `model-service` 返回良恶性概率、模型来源、警告与免责声明；结果自动入库，支持医师「采纳/不采纳」复核留痕
- **统计看板**：工作量与状态分布、诊断分类等多维统计（ECharts）
- **账号体系**：密码登录、验证码登录/找回密码（演示模式）、个人资料、修改密码、注销账号；管理员可在「用户管理」注销他人账号（不能注销自己与内置 admin，注销后会话立即失效、工号释放，历史病例中的操作人姓名保留显示）
- **运维内建**：结构化日志（pino）、每日自动备份、健康检查、登录限流、改密后旧会话吊销

## 技术栈

- 后端：Node.js + Express 5 + better-sqlite3 (SQLite) + TypeScript
- 前端：React 18 + Vite + Ant Design 5 + ECharts，自定义绿系主题与顶部导航
- AI 推理服务：Python 3.10+ + FastAPI（`model-service/`，Mock / BreakHis ResNet50 Baseline）

## 项目结构

```
shared/src/domain.ts   前后端共享领域包：枚举、状态机、公共 DTO（唯一真源）
server/src             后端：routes(zod 校验) → services(业务) → db(SQLite)
web/src                前端：pages / components / api / stores；styles/global.css 设计系统
model-service/          独立模型推理服务：/healthz /readyz /api/v1/model-info /api/v1/inference
```

## 快速开始

```bash
npm run setup    # 安装根目录 / server / web 三处依赖
npm run dev      # 同时启动后端(3001)与前端开发服务器(5173)
```

浏览器访问 http://localhost:5173

## 界面预览

![智能诊断首页](docs/screenshots/home.png)

![报告归档区块](docs/screenshots/home-report.png)

![AI 图像诊断工作台](docs/screenshots/diagnosis.png)

## 前端页面

| 路由 | 页面 | 说明 |
|---|---|---|
| `/` | 智能诊断首页 | 品牌 Hero、年度数据、标本与状态分布、演示切片、最近 AI 分析、工作流、最近病例 |
| `/diagnosis` | AI 图像诊断工作台 | 选择病例、上传 JPEG/PNG、实时调用模型服务、查看概率与模型信息、历史与复核 |
| `/cases`、`/cases/:id` | 病例档案 | 病例检索、流转、报告书写、AI 图像面板、历史版本与打印 |
| `/stats` | 数据洞察 | 年度工作量、状态/分类/标本类型统计与导出 |
| `/patients` | 患者库 | 患者建档、检索、历史送检记录 |
| `/users` | 团队与权限 | 管理员审核与账号维护（仅管理员） |
| `/profile` | 个人中心 | 资料、联系方式、改密、注销 |
| `/print/:id` | 报告打印 | A5 报告单独立打印页 |
| `/login` | 登录 | 分屏品牌登录、注册、验证码登录/找回密码 |

设计说明见 [docs/FRONTEND_REDESIGN.md](docs/FRONTEND_REDESIGN.md)。

如需使用 AI 图像辅助诊断，另开终端启动模型推理服务（mock 模式即可联调，详见 [docs/AI_IMAGE_INTEGRATION.md](docs/AI_IMAGE_INTEGRATION.md)）：

```bash
cd model-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

## 配置与环境变量

服务端配置集中在 `server/src/config.ts`（zod 校验），可通过 `server/.env` 覆盖（模板见 `server/.env.example`）：端口 `PORT`、数据目录 `DATA_DIR`、token 有效期 `TOKEN_TTL_DAYS`、CORS 白名单 `CORS_ORIGINS`、日志级别 `LOG_LEVEL`，以及模型服务地址 `MODEL_SERVICE_BASE_URL`、密钥 `MODEL_SERVICE_API_KEY`、超时 `MODEL_SERVICE_TIMEOUT_MS`。

## AI 图像辅助诊断

病例详情页与独立的「智能诊断」工作台都通过业务后端代理调用 `model-service` 冻结的 `/api/v1` 契约（`Authorization: Bearer` + multipart），不会把密钥暴露给浏览器。模型返回的良恶性概率、模型名称/版本/后端、警告与免责声明会与图片一并入库（`ai_image_results`），并由初检医师/审核医师/管理员复核留痕；AI 结果不会自动写入报告诊断字段。

接口、错误码映射、数据表与本地联调步骤见 [docs/AI_IMAGE_INTEGRATION.md](docs/AI_IMAGE_INTEGRATION.md)。模型服务不可用时仅该功能降级，其余业务不受影响。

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
npm --prefix web run typecheck

# 模型服务(可选)
cd model-service && .\.venv\Scripts\python.exe -m pytest -q
```

## 生产模式（单端口 3001）

```bash
npm run build    # 构建前端到 web/dist
npm start        # Express 同时提供 API 与静态页面
```

浏览器访问 http://localhost:3001

## 预置账号（初始密码均为 123456）

| 工号 | 姓名 | 角色 | 可执行操作 |
|---|---|---|---|
| tech1 | 王技师 | 技师 | 登记送检、取材、制片、作废 |
| patho1 | 陈初检 | 初检医师 | 书写报告、提交初诊 |
| patho2 | 林审核 | 审核医师 | 审核签发、退回 |
| admin | 管理员 | 管理员 | 全部操作 |

登录页支持自助注册（技师/初检医师/审核医师，注册成功后自动登录）；也可注册管理员，但需经现有管理员在「用户管理」页审核——通过后方可登录（注册时经站内通知实时提醒现有管理员），拒绝则删除待审账号。另支持验证码登录与找回密码——验证码为演示模式，明文随接口返回由前端展示；接入真实短信/邮件网关时替换 `server/src/utils/verifyCode.ts` 中的发送逻辑即可。

## 业务流程

```
登记送检(技师) → 待取材 → 取材(技师) → 待制片 → 制片(技师) → 待初诊
  → 书写报告+提交初诊(初检医师) → 待审核
      → 审核签发(审核医师) → 已签发 → 打印 A5 报告单
      → 退回(审核医师，需填原因) → 回到待初诊
任意未签发状态可作废（需填原因）；已签发仅管理员可作废
管理员可物理删除病例（任意状态，需输入病理号确认；级联清理报告/流转记录/标本/免疫组化/历史版本/站内信与报告图片，患者档案保留，操作记入服务端日志）
```

## 站内通知

病例每次流转后，系统向下一状态的责任角色群发站内通知（待取材/待制片→技师，待初诊→初检医师，待审核→审核医师），顶栏铃铛展示未读数，点击直达病例。推送基于 SSE（`/api/messages/stream`）实时下发，断线自动重连；同病例旧通知随状态更新自动置为已读，避免点开看到过期状态。

## 打印说明

报告单按 A5 纵向排版。打印时请在浏览器打印对话框中选择纸张 A5；"另存为 PDF"时纸张同样选 A5。建议勾选"背景图形"以保留分隔线。

## 数据

报告图片与 AI 分析图片均采用文件存储（`server/data/uploads/`），数据库仅存相对路径 `/api/uploads/<随机名>`；历史上内嵌 base64 的库启动时自动迁移落盘。AI 图像结果与医师复核记录存于 `ai_image_results` 表，随病例删除级联清理。看板统计带 60 秒内存缓存；数据库每日自动备份至 `server/data/backup/`（保留 7 份，WAL 模式）。

SQLite 数据库文件位于 `server/data/pathology.db`，首次启动自动建表并写入演示数据（约 25 例，覆盖全部状态与标本类型）。删除该文件后重启即可重置演示数据。

部分演示病例的报告带模拟病理图片（程序生成的 H&E 风格示意图，非真实病理图像，仅供演示），生成脚本：`npx tsx server/scripts/genDemoImages.ts`，对已有库回填：`npx tsx server/scripts/backfillDemoImages.ts`。
