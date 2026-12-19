# AI 图像辅助诊断接入说明

状态：业务侧接入已完成（Phase 3 契约 `model-service/docs/API_CONTRACT.md` / v1）。本地已用 `mock` 后端完成端到端验证；`baseline` 只需按 `model-service/README.md` 准备权重并切换 `MODEL_BACKEND`，业务代码无需修改。

本文说明业务系统（`server/` + `web/`）如何接入独立的病理模型推理服务 `model-service/`。模型服务保持无状态，业务后端负责鉴权、图片留存、结果入库、展示与医师复核留痕。

## 1. 职责边界

| 能力 | `model-service/` | 业务后端 `server/` |
|---|---:|---:|
| 接收单图并校验格式/尺寸 | 是 | 否 |
| 执行模型推理、返回结构化预测 | 是 | 否 |
| 业务登录鉴权、角色权限 | 否 | 是 |
| 调用模型服务（HTTP） | — | 是 |
| AI 结果入库、历史查询、医师复核 | 否 | 是 |
| 保存原始图片 | 否（仅内存） | 是（`server/data/uploads/`） |
| 报告生成/打印/通知 | 否 | 是 |

业务代码不导入 Python 代码、不读取模型权重，也不把 `backend` / `model.name` / `model.version` 写死；这些值从模型服务响应读取后入库与展示。

## 2. 调用链

```text
浏览器（病例详情页）
  → POST /api/ai-image/inference（登录 token + 压缩后的图像 dataURL）
  → server 校验角色/病例/图片，生成不透明 request_id
  → POST http://<model-service>/api/v1/inference（Bearer + multipart）
  → server 校验响应契约 → 图片落盘 → ai_image_results 入库
  → 返回结果 DTO → 前端展示概率、模型来源、警告、免责声明
  → 医师复核（采纳 / 不采纳 + 原因）写入同一行记录
```

模型服务地址与密钥只在服务端配置，**不会下发到浏览器**。

## 3. 业务 API

所有接口都要求登录（`Authorization: Bearer <登录 token>`），并受角色限制：仅**初检医师、审核医师、管理员**可发起推理与复核；所有登录用户可查看病例历史。

### 3.1 获取模型服务状态

`GET /api/ai-image/status`

服务不可达或未就绪时仍返回 HTTP 200，由前端决定是否禁用上传：

```json
{
  "configured": true,
  "reachable": true,
  "ready": true,
  "backend": "mock",
  "reason": null,
  "model": {
    "name": "prism2-breakhis-binary",
    "version": "0.1.0-mock",
    "backend": "mock",
    "status": "ready",
    "task": "breast_histology_binary",
    "labelset_version": "breakhis-binary-v1"
  },
  "labels": [
    { "label": "benign", "display": "良性", "category": "良性" },
    { "label": "malignant", "display": "恶性", "category": "恶性" }
  ],
  "input": {
    "scope": "single_image",
    "content_types": ["image/jpeg", "image/png"],
    "max_size_bytes": 10485760,
    "max_pixels": 20000000,
    "min_dimension": 32
  },
  "disclaimer": "AI结果仅供辅助，必须由病理医师复核。",
  "checked_at": "2026-12-14 14:00:00"
}
```

`ready` 只有在 `/readyz` 返回 `ready` 且 `model-info` 鉴权成功时为 `true`；`reason` 可能为 `MODEL_LOADING`、`MODEL_LOAD_FAILED`、`UNAUTHORIZED`、`UNREACHABLE` 等。

### 3.2 单图推理

`POST /api/ai-image/inference`

请求体（图像由前端压缩到最长边 1280px 的 JPEG dataURL，单张 base64 不超过 700,000 字符）：

```json
{
  "caseId": 12,
  "image": "data:image/jpeg;base64,/9j/4AAQSkZJRg..."
}
```

成功响应 HTTP 201：

```json
{
  "id": 1,
  "case_id": 12,
  "image_path": "/api/uploads/3f2a9c1b7d4e5f60.jpg",
  "image_content_type": "image/jpeg",
  "image_size_bytes": 123456,
  "image_width": 700,
  "image_height": 460,
  "image_sha256": "9f86d081884c7d65...",
  "request_id": "case-12-2f1c9e3a-...",
  "inference_id": "inf_01hxxxx",
  "model": {
    "name": "prism2-breakhis-binary",
    "version": "0.1.0-mock",
    "backend": "mock",
    "task": "breast_histology_binary",
    "labelset_version": "breakhis-binary-v1"
  },
  "primary_label": "malignant",
  "primary_display": "恶性",
  "category": "恶性",
  "confidence": 0.91,
  "scores": [
    { "label": "benign", "display": "良性", "category": "良性", "probability": 0.09 },
    { "label": "malignant", "display": "恶性", "category": "恶性", "probability": 0.91 }
  ],
  "summary": "Mock推理结果，仅用于接口与业务联调",
  "warnings": ["当前为Mock模型，结果不可用于诊断"],
  "disclaimer": "AI结果仅供辅助，必须由病理医师复核。",
  "latency_ms": 12,
  "operator_id": 2,
  "operator_name": "陈初检",
  "review_status": "pending",
  "reviewed_by_id": null,
  "reviewed_by_name": "",
  "reviewed_at": null,
  "review_remark": "",
  "created_at": "2026-12-14 14:00:00"
}
```

服务端会再次校验模型响应：`scores` 恰好两项且为 `benign`/`malignant`、概率和在 `1 ± 0.001` 内、`primary_label` 为最高概率项、`confidence` 与最高概率一致、`warnings` 为数组、`disclaimer` 非空。任一不满足都返回 502，不写入数据库。

### 3.3 病例历史

`GET /api/ai-image/cases/:caseId/results`

```json
{ "list": [ { "id": 1, "primary_display": "恶性", "confidence": 0.91, "...": "..." } ] }
```

按 `created_at`、`id` 倒序，最多返回 100 条；病例不存在返回 404。

### 3.4 医师复核

`POST /api/ai-image/results/:id/review`

```json
{ "status": "accepted", "remark": "与镜下形态一致" }
```

- `status`：`accepted`（采纳为参考）或 `rejected`（不采纳）。
- `rejected` 时 `remark` 必填（至少 2 个字符）；可以重复复核，覆盖为最新意见。
- 响应为更新后的完整结果 DTO，包含 `reviewed_by_name`、`reviewed_at`、`review_remark`。

## 4. 错误码映射

业务侧只依据模型服务的 `error.code` 处理，不解析 `message` 文本。

| 模型服务 code | 上游 HTTP | 业务 HTTP | 前端提示 |
|---|---:|---:|---|
| `INVALID_REQUEST` | 400 | 400 | 上游具体原因 |
| `UNSUPPORTED_IMAGE_TYPE` | 415 | 415 | 上游具体原因 |
| `IMAGE_TOO_LARGE` | 413 | 413 | 上游具体原因 |
| `INVALID_IMAGE` | 422 | 422 | 上游具体原因（无法解码/尺寸过小等） |
| `MODEL_NOT_READY` | 503 | 503 | AI 模型尚未就绪 |
| `INFERENCE_FAILED` | 500 | 502 | AI 模型推理失败 |
| `INTERNAL_ERROR` | 500 | 502 | AI 图像服务内部错误 |
| `UNAUTHORIZED` | 401 | **502** | 服务端密钥配置错误（不直传 401，避免前端误判登录过期） |
| `NOT_FOUND` | 404 | 502 | 服务版本与接口契约不匹配 |
| `CONTRACT_VIOLATION` | — | 502 | 模型返回结果不符合接口契约 |
| `UNREACHABLE` | — | 503 | 模型服务不可达 |
| `TIMEOUT` | — | 504 | 模型服务响应超时 |

业务侧本地校验失败：非 JPEG/PNG → 415，`dataURL` 超长 → 413，格式与内容不一致 → 422，已作废病例 → 409，角色不足 → 403。

## 5. 数据表

`ai_image_results`（schema 见 `server/src/db/schema.sql`，迁移 v9）：

| 分组 | 字段 |
|---|---|
| 关联 | `case_id`、`operator_id`、`operator_name` |
| 图片 | `image_path`（`/api/uploads/<随机名>`）、`image_content_type`、`image_size_bytes`、`image_width`、`image_height`、`image_sha256` |
| 契约 | `request_id`、`inference_id`（唯一）、`model_name`、`model_version`、`model_backend`、`task`、`labelset_version` |
| 预测 | `primary_label`、`primary_display`、`category`、`confidence`、`scores_json`、`summary`、`warnings_json`、`disclaimer`、`latency_ms` |
| 复核 | `review_status`（`pending`/`accepted`/`rejected`）、`reviewed_by_id`、`reviewed_by_name`、`reviewed_at`、`review_remark` |
| 审计 | `created_at` |

病例被管理员物理删除时，`ai_image_results` 行与对应图片文件一并清理（见 `deleteCase`）。

## 6. 前端交互

病例详情页新增「AI 图像辅助诊断」卡片（`web/src/components/AiImageDiagnosisPanel.tsx`）：

1. 打开页面调用 `/status`，显示服务就绪状态；不可达时提示启动 model-service。
2. 拖拽/选择 JPEG/PNG，浏览器压缩到最长边 1280px 后预览；非医师角色、已作废病例禁用。
3. 点击「开始 AI 分析」，展示本次结果：良恶性标签、置信度、两项概率条、模型名/版本/后端、耗时、`request_id`/`inference_id`、模型警告与免责声明。
4. 历史记录列表显示缩略图、结论、置信度、复核状态；可查看详情。
5. 医师可选择「采纳为参考」或「不采纳」并填写意见，复核状态实时更新。

AI 结果**不会**自动写入报告诊断字段，必须由医师在报告中人工确认。

![AI 图像诊断工作台](screenshots/diagnosis.png)

## 7. 配置与本地联调

### 7.1 启动模型服务（Mock）

```powershell
cd model-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Swagger：<http://127.0.0.1:8000/docs>；就绪探针：<http://127.0.0.1:8000/readyz>。

### 7.2 配置业务服务端

在 `server/.env` 中配置（默认值已可直接联调 mock）：

```ini
MODEL_SERVICE_BASE_URL=http://127.0.0.1:8000
MODEL_SERVICE_API_KEY=dev-model-service-key-change-me
MODEL_SERVICE_TIMEOUT_MS=30000
```

`MODEL_SERVICE_API_KEY` 必须与 model-service 的 `.env` 一致；生产环境禁止使用默认值。

### 7.3 启动业务系统

```powershell
npm run dev
```

浏览器打开 <http://localhost:5173>，用 `patho1 / 123456`（初检医师）登录，进入任一未作废病例详情页。

### 7.4 命令行验证

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://localhost:3001/api/auth/login `
  -ContentType application/json -Body '{"account":"patho1","password":"123456"}'
$headers = @{ Authorization = "Bearer $($login.token)" }

$img = [Convert]::ToBase64String([IO.File]::ReadAllBytes('server/src/db/demo-images/hist-breast-idc.png'))
$body = @{ caseId = 1; image = "data:image/png;base64,$img" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3001/api/ai-image/inference `
  -Headers $headers -ContentType application/json -Body $body
```

## 8. 隐私与安全

- 只向模型服务发送图片与不透明 `request_id`（`case-<病例ID>-<随机 UUID>`），不发送姓名、年龄、住院号等身份信息。
- 原始图片只保存在业务侧 `server/data/uploads/`（随机文件名），模型服务不落盘。
- 模型服务密钥只存于服务端环境变量，日志不打印密钥、原图或患者信息。
- 前端始终展示免责声明与模型警告；Mock/Baseline 结果不得用于临床诊断。
- AI 结果与复核记录全部留痕，病例删除时一并清理。

## 9. 测试

```powershell
# 业务后端（含 AI 图像契约/权限/复核/级联删除，mock fetch 不依赖模型服务）
npm --prefix server test

# 模型服务自身契约与集成测试
cd model-service
.\.venv\Scripts\python.exe -m pytest -q
```

业务后端测试覆盖：成功入库与落盘、Bearer/multipart/request_id、角色越权、上游错误码映射、401 不直传、概率和不合法拒绝入库、复核规则、历史隔离、服务不可达状态、病例删除级联清理。
