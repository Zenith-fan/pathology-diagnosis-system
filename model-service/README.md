# 病理模型推理服务（Phase 1-2）

这是病理图像智能诊断系统中的独立 AI 推理服务。当前阶段只实现稳定的 HTTP 契约和确定性 Mock，真实 PRISM2 Adapter 将在后续阶段接入。

## 强制边界

- 本服务所有代码均位于 `model-service/`。
- 不修改仓库根目录的 `server/`、`web/`、`shared/`。
- 不连接、不读写业务 SQLite。
- 不生成或签发最终病理报告；AI 结果必须由病理医师复核。
- 业务后端负责把响应自动入库、生成报告、通知和归档。

## 当前能力

- Python 3.10 + FastAPI
- Swagger/OpenAPI
- Bearer 服务认证
- CORS 白名单
- `/healthz`、`/readyz`
- 单张 JPEG/PNG 推理接口
- 图片大小、MIME、实际格式、像素、解码和动画校验
- 基于图片 SHA-256 的确定性 Mock
- 统一错误结构和请求关联号
- 结构化日志，不记录图片内容
- 单元测试、集成测试和契约测试
- Dockerfile 与 docker-compose

## 目录

```text
model-service/
├── app/                 # FastAPI、配置、认证、Schema、Adapter 和服务
├── configs/             # 配置说明与后续训练配置预留
├── docs/                # API 契约、适配说明、模型卡和验收步骤
├── scripts/smoke_test.py
├── tests/
├── models/              # 本地权重，Git 忽略
├── data/                # 本地数据，Git 忽略
├── runtime/             # 临时文件，Git 忽略
├── artifacts/           # 训练产物，Git 忽略
├── Dockerfile
├── docker-compose.yml
├── requirements.txt
└── requirements-dev.txt
```

## 本地启动（Windows PowerShell）

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

浏览器打开：

- Swagger：<http://127.0.0.1:8000/docs>
- ReDoc：<http://127.0.0.1:8000/redoc>
- OpenAPI：<http://127.0.0.1:8000/openapi.json>
- 健康检查：<http://127.0.0.1:8000/healthz>

Mock 阶段默认 Bearer Token 来自 `.env`：

```text
dev-model-service-key-change-me
```

生产环境必须更换该值，并且 `APP_ENV=prod` 时服务会拒绝默认开发密钥。

## Mock 服务切换原则

Phase 2 只接受 `MODEL_BACKEND=mock`。如果配置为未知后端，服务会启动失败，不会静默返回 Mock 结果。

后续真实模型的接入必须满足：

- URL 不变；
- 请求字段不变；
- 响应字段不变；
- 错误码不变；
- 业务调用代码不变；
- 仅通过 `MODEL_BACKEND` 切换内部 Adapter。

## 测试与 Smoke Test

```powershell
.\.venv\Scripts\python.exe -m pytest
```

保持服务运行，再打开第二个 PowerShell：

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
.\.venv\Scripts\python.exe scripts\smoke_test.py
```

Smoke Test 会验证健康检查、认证、模型信息、两次推理确定性、错误结构、415 和 422 场景。

## Docker

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
docker compose config
docker compose up --build -d
docker compose ps
```

默认只映射到本机回环地址，避免模型服务直接暴露公网：

```text
127.0.0.1:8000
```

在联合部署时，业务后端应通过 Docker 内部 DNS 调用：

```text
http://model-service:8000
```

模型服务容器使用非 root 用户、只读根文件系统、`no-new-privileges` 和 `cap_drop: ALL`。停止服务：

```powershell
docker compose down
```

## 安全与合规

- 不要把真实患者身份信息传入模型服务，只传业务侧不透明 `request_id`。
- 原始图片只在内存中处理，不持久化。
- `.env`、图片、权重、数据和训练产物均被 Git 忽略。
- Swagger 默认开启；公网生产环境应只允许内部网络访问，或在反向代理层增加额外保护。
- PRISM2 仓库受 Hugging Face gated access 控制，必须使用有效许可和 `HF_TOKEN` 获取权重，不能绕过许可分发。
- Prism2-survival 是生存分析基础模型，不是 BreakHis 良恶性直接分类器；真实适配必须在后续阶段验证并记录到模型卡。

详细接口见 [docs/API_CONTRACT.md](docs/API_CONTRACT.md)，Mock/真实模型边界见 [docs/MODEL_ADAPTER.md](docs/MODEL_ADAPTER.md)，模型能力和限制见 [docs/MODEL_CARD.md](docs/MODEL_CARD.md)，逐步验收见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。
## Training preparation

Training preparation lives in `training/` and is intentionally separate from the
lightweight inference image. See [docs/TRAINING.md](docs/TRAINING.md) for hardware
requirements, environment checks, DataLoader smoke tests, and evaluation usage.

The training configuration example is `configs/training.example.yaml`; heavyweight
training dependencies are listed in `requirements-train.txt`.
