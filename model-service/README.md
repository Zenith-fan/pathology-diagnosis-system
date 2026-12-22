# 病理模型推理服务（Phase 1-3）

这是病理图像智能诊断系统中的独立 AI 推理服务。HTTP v1 契约已经冻结，当前支持：

- `mock`：确定性假接口，供前后端并行联调。
- `baseline`：BreakHis 微调 ResNet50 临时真实模型，不是 Prism2。
- `prism2`：等 Hugging Face 授权、训练和独立验收后新增，当前尚未实现。

## 强制边界

- 本服务所有代码均位于 `model-service/`。
- 不修改仓库根目录的 `server/`、`web/`、`shared/`。
- 不连接、不读写业务 SQLite。
- 不生成或签发最终病理报告；AI 结果必须由病理医师复核。
- 业务后端负责把响应自动入库、生成报告、通知和归档。
- 模型权重、数据集、训练产物不进入 Git。

## 当前能力

- Python 3.10 + FastAPI
- Swagger/OpenAPI、Bearer 服务认证、CORS 白名单
- `/healthz`、`/readyz`
- 单张 JPEG/PNG 推理接口
- 图片大小、MIME、实际格式、像素、解码和动画校验
- 确定性 Mock Adapter
- BreakHis ResNet50 Baseline Adapter
- 严格 checkpoint 校验、SHA256 固定和 fail-fast
- 统一错误结构、请求关联号和结构化日志
- 单元测试、集成测试、真实权重集成测试和契约测试
- Mock 与 Baseline 的独立 Docker Compose 配置

## 目录

```text
model-service/
├── app/
│   ├── adapters/        # mock.py、baseline.py、factory.py
│   ├── api/             # 健康检查和冻结的 v1 API
│   └── services/        # 图片校验、推理编排
├── configs/
├── docs/                # API、Adapter、模型卡、验收步骤
├── scripts/
│   ├── smoke_test.py
│   └── prepare_baseline_model.ps1
├── tests/
├── models/              # 本地权重，Git 忽略
├── data/                # 本地数据，Git 忽略
├── runtime/             # 临时文件，Git 忽略
├── artifacts/           # 训练产物，Git 忽略
├── Dockerfile           # Mock 镜像
├── Dockerfile.baseline  # Baseline CPU 镜像
├── docker-compose.yml
├── docker-compose.baseline.yml
├── requirements.txt
├── requirements-baseline.txt
└── requirements-dev.txt
```

## 方式一：运行 Mock

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

默认 `.env.example` 使用 `MODEL_BACKEND=mock`。Swagger：<http://127.0.0.1:8000/docs>。

## 方式二：运行 Baseline

### 1. 安装 Baseline 依赖

建议单独创建 Python 3.10 虚拟环境：

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
python -m venv .venv-baseline
.\.venv-baseline\Scripts\python.exe -m pip install -r requirements-baseline-dev.txt
```

如果已有可用 CUDA 版 PyTorch，也可以只额外安装 `requirements-dev.txt`，但本阶段默认使用 CPU，最轻量且不依赖 GPU。

### 2. 准备并校验权重

把已训练的 `best_model.pth` 复制到 Git 忽略目录：

```powershell
.\scripts\prepare_baseline_model.ps1 `
  -SourcePath "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\pathological_diagnosis_large_model\saved_models_v2\best_model.pth"
```

脚本会校验固定 SHA256：

```text
feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227
```

### 3. 配置 Baseline 环境变量

在当前 PowerShell 会话中临时设置，或写入本目录 `.env`：

```powershell
$env:MODEL_BACKEND = "baseline"
$env:BASELINE_MODEL_PATH = "models/baseline/best_model.pth"
$env:BASELINE_DEVICE = "cpu"
$env:BASELINE_NUM_THREADS = "8"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
```

### 4. 运行测试和真实图片集成测试

```powershell
$env:PYTHONPATH = "" # 若使用独立 .venv-baseline 则不需要额外路径
.\.venv-baseline\Scripts\python.exe -m pytest
$env:BASELINE_MODEL_PATH = "models/baseline/best_model.pth"
$env:BASELINE_TEST_IMAGE = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2\test\benign\13200_SOB_B_TA-14-13200-40-001.png"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
.\.venv-baseline\Scripts\python.exe -m pytest -q tests\integration\test_baseline_api.py
```

### 5. 启动 Baseline 服务

```powershell
.\.venv-baseline\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`GET /readyz` 应返回：

```json
{"status":"ready","backend":"baseline","model_loaded":true,"reason":null}
```

`/api/v1/inference` 返回的 `model` 应明确为：

```json
{
  "name": "resnet50-breakhis-baseline",
  "version": "v2",
  "backend": "baseline",
  "task": "breast_histology_binary",
  "labelset_version": "breakhis-binary-v1"
}
```

`explanation.warnings` 必须包含：

```text
当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断
```

## 测试与 Smoke Test

保持服务运行，再打开第二个 PowerShell：

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
.\.venv-baseline\Scripts\python.exe scripts\smoke_test.py
```

Smoke Test 会自动读取 `/readyz` 的 `backend`，对 Mock 和 Baseline 均适用。

## Docker

### Mock

```powershell
docker compose config
docker compose up --build -d
docker compose ps
```

### Baseline

先完成权重复制，再启动独立的 Baseline Compose 服务：

```powershell
docker compose -f docker-compose.baseline.yml config
docker compose -f docker-compose.baseline.yml up --build -d
docker compose -f docker-compose.baseline.yml ps
docker compose -f docker-compose.baseline.yml logs --tail 100 model-service
```

本机映射地址默认为 `127.0.0.1:8001`，容器内业务调用仍使用：

```text
http://model-service:8000
```

Baseline Compose 把 `./models/baseline` 只读挂载到容器，不把权重 COPY 进镜像。停止服务：

```powershell
docker compose -f docker-compose.baseline.yml down
```

## Baseline 指标边界

当前 ResNet50 Baseline 在 BreakHis test 集（191 张图片、11 位患者）的图片级 Accuracy 为 83.77%，患者级 Accuracy 为 81.82%。这些数字只属于 Baseline，不是 Mock，也不是 Prism2 的成绩。完整说明见 [docs/MODEL_CARD.md](docs/MODEL_CARD.md)。

## 安全与合规

- 不要把真实患者身份信息传入模型服务，只传业务侧不透明 `request_id`。
- 原始图片只在内存中处理，不持久化。
- `.env`、图片、权重、数据和训练产物均被 Git 忽略。
- Swagger 默认开启；公网生产环境应只允许内部网络访问，或在反向代理层增加额外保护。
- PRISM2 仓库受 Hugging Face gated access 控制，必须使用有效许可和 `HF_TOKEN` 获取权重，不能绕过许可分发。
- Prism2-survival 是生存分析基础模型，不是 BreakHis 良恶性直接分类器；真实适配必须在后续阶段验证并记录到模型卡。

详细接口见 [docs/API_CONTRACT.md](docs/API_CONTRACT.md)，后端边界见 [docs/MODEL_ADAPTER.md](docs/MODEL_ADAPTER.md)，模型卡见 [docs/MODEL_CARD.md](docs/MODEL_CARD.md)，Mock 验收见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)，Baseline 逐步验收见 [docs/BASELINE_ACCEPTANCE.md](docs/BASELINE_ACCEPTANCE.md)。

## Training preparation

Training preparation lives in `training/` and is intentionally separate from the
lightweight inference image. See [docs/TRAINING.md](docs/TRAINING.md) for hardware
requirements, environment checks, DataLoader smoke tests, and evaluation usage.

The training configuration example is `configs/training.example.yaml`; heavyweight
training dependencies are listed in `requirements-train.txt`.
