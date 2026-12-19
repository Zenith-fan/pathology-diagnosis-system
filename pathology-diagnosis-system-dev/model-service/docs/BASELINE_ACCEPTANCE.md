# BreakHis ResNet50 Baseline 完整验收步骤

适用范围：`model-service/` 的 `baseline` 后端。目标是确认以下事项：

- 在独立分支中实现，未修改 `server/`、`web/`、`shared/`。
- ResNet50 checkpoint 能严格加载，缺失或错误时服务启动失败。
- 真实图片可以通过冻结的 `/api/v1/inference` 契约完成推理。
- 响应明确标记为 `resnet50-breakhis-baseline`，并说明“不是 Prism2”。
- Mock 和 Baseline 均保持相同 API 请求、响应和错误码。
- 权重不进入 Git；Docker 权重通过只读挂载提供。

> 以下命令均在 Windows PowerShell 中执行。不要提交 `.env`、权重、数据集或训练产物。

## 0. 准备

需要：

- Git
- Python 3.10
- Docker Desktop + Compose v2（容器验收需要）
- BreakHis `breakhis_processed_v2` 本地数据集
- 已训练权重：
  `D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\pathological_diagnosis_large_model\saved_models_v2\best_model.pth`

预期权重 SHA256：

```text
feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227
```

## 1. 确认分支

```powershell
cd "C:\Users\demo\.codex\visualizations\2026\12\08\01a25592-5974-7273-8c09-87c5a0edd423\baseline-adapter-worktree"
git branch --show-current
git log -1 --oneline
```

通过标准：

- 分支为 `feature/baseline-adapter`
- 基线提交来自 `dev`
- 本地改动只在 `model-service/`

如果代码已经被提交或合并到其他工作区，则进入实际包含代码的仓库路径，后续命令相应替换。

## 2. 检查冻结目录没有改动

```powershell
git status --short -- server web shared
git diff --name-only -- server web shared
```

通过标准：两条命令均无输出。

## 3. 检查新增文件边界

```powershell
git status --short
```

通过标准：所有改动路径都以 `model-service/` 开头。

## 4. 创建独立 Baseline 虚拟环境

```powershell
cd model-service
python -m venv .venv-baseline
.\.venv-baseline\Scripts\python.exe -m pip install --upgrade pip
.\.venv-baseline\Scripts\python.exe -m pip install -r requirements-baseline-dev.txt
```

通过标准：安装完成且无错误。当前依赖固定为 CPU 版 PyTorch，避免默认下载 CUDA wheel。

## 5. 验证 PyTorch CPU 环境

```powershell
.\.venv-baseline\Scripts\python.exe -c "import torch, torchvision; print(torch.__version__); print(torchvision.__version__); print('cuda_available=', torch.cuda.is_available())"
```

通过标准：

- 能打印 `torch` 和 `torchvision` 版本。
- 不因缺少 DLL、numpy 或 typing-extensions 报错。
- 本阶段默认 `cuda_available=False` 也可正常通过。

## 6. 复制并校验 checkpoint

```powershell
.\scripts\prepare_baseline_model.ps1 `
  -SourcePath "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\pathological_diagnosis_large_model\saved_models_v2\best_model.pth"
```

通过标准：脚本输出 `SHA256 verified`，目标文件为：

```text
model-service\models\baseline\best_model.pth
```

再次单独校验：

```powershell
(Get-FileHash `
  -LiteralPath ".\models\baseline\best_model.pth" `
  -Algorithm SHA256).Hash.ToLowerInvariant()
```

必须等于：

```text
feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227
```

## 7. 确认权重确实被 Git 忽略

```powershell
git check-ignore -v models\baseline\best_model.pth
git status --short model-service
```

通过标准：

- `git check-ignore` 命中 `model-service/.gitignore` 的 `models/*` 规则。
- `git status --short model-service` 不显示 `best_model.pth`。

## 8. 设置 Baseline 环境变量

在当前 PowerShell 会话执行：

```powershell
$env:MODEL_BACKEND = "baseline"
$env:BASELINE_MODEL_PATH = ".\models\baseline\best_model.pth"
$env:BASELINE_DEVICE = "cpu"
$env:BASELINE_NUM_THREADS = "8"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
```

通过标准：命令无报错。不要把真实生产 API Key 写入 Git。

## 9. 运行全部自动化测试

```powershell
.\.venv-baseline\Scripts\python.exe -m pytest -q
```

通过标准：

- 测试全部通过。
- 真实权重集成测试在未设置图片路径时允许 skip；第 10 步会强制运行它。
- 不应出现 `torch`、`torchvision` 缺失跳过 Baseline Adapter 单元测试。

## 10. 用真实 BreakHis 图片运行集成测试

```powershell
$env:BASELINE_MODEL_PATH = ".\models\baseline\best_model.pth"
$env:BASELINE_TEST_IMAGE = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2\test\benign\13200_SOB_B_TA-14-13200-40-001.png"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
.\.venv-baseline\Scripts\python.exe -m pytest -q tests\integration\test_baseline_api.py
```

通过标准：输出 `1 passed`。该测试覆盖：

- `/readyz` 返回 `backend=baseline`
- `/api/v1/model-info` 返回 `resnet50-breakhis-baseline` 和 `v2`
- 真实图片推理 HTTP 200
- 两项概率和等于 1
- 警告明确包含“不是Prism2”

## 11. 验证错误 checkpoint 会启动失败

```powershell
Copy-Item `
  -LiteralPath ".\models\baseline\best_model.pth" `
  -Destination ".\artifacts\broken-checkpoint.pth" `
  -Force

$env:BASELINE_MODEL_PATH = ".\artifacts\broken-checkpoint.pth"
$env:BASELINE_CHECKPOINT_SHA256 = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
.\.venv-baseline\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8011
```

预期结果：服务启动失败，错误包含 `SHA256 mismatch`，不会启动成功并返回 Mock。

然后恢复正确变量：

```powershell
$env:BASELINE_MODEL_PATH = ".\models\baseline\best_model.pth"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
```

## 12. 启动本地 Baseline 服务

打开终端 A：

```powershell
cd model-service
$env:MODEL_BACKEND = "baseline"
$env:BASELINE_MODEL_PATH = ".\models\baseline\best_model.pth"
$env:BASELINE_DEVICE = "cpu"
$env:BASELINE_NUM_THREADS = "8"
$env:BASELINE_CHECKPOINT_SHA256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
.\.venv-baseline\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

通过标准：日志出现 `baseline_adapter_loaded` 和 `Application startup complete`。

## 13. 检查存活和就绪状态

打开终端 B：

```powershell
Invoke-RestMethod http://127.0.0.1:8000/healthz | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8000/readyz | ConvertTo-Json
```

通过标准：

- `/healthz` 返回 `status=ok`
- `/readyz` HTTP 200，`backend=baseline`、`model_loaded=true`、`reason=null`

## 14. 检查模型元信息

```powershell
$headers = @{ Authorization = "Bearer dev-model-service-key-change-me" }
Invoke-RestMethod `
  -Uri http://127.0.0.1:8000/api/v1/model-info `
  -Headers $headers | ConvertTo-Json -Depth 8
```

通过标准：

- `model.name = resnet50-breakhis-baseline`
- `model.version = v2`
- `model.backend = baseline`
- `model.task = breast_histology_binary`
- 名称中不出现 Prism2

## 15. 打开 Swagger 并检查接口

浏览器打开：

- <http://127.0.0.1:8000/docs>
- <http://127.0.0.1:8000/openapi.json>

通过标准：能看到 `/healthz`、`/readyz`、`/api/v1/model-info`、`/api/v1/inference`，请求与响应字段与 Phase 2 一致。

## 16. 用真实良性测试图片调用接口

```powershell
$benign = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2\test\benign\13200_SOB_B_TA-14-13200-40-001.png"
curl.exe -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@$benign;type=image/png" `
  -F "request_id=baseline-benign-manual-check"
```

检查：

- HTTP 200。
- `success=true`。
- `model.backend=baseline`。
- `model.name=resnet50-breakhis-baseline`。
- `prediction.scores` 恰好包含 `benign`、`malignant`。
- 两项概率和为 1。
- `primary_label` 是概率更高的一项。
- `explanation.warnings[0]` 包含：`当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断`。

注意：本步骤验收接口与业务闭环，不把单张图片的预测结果当作模型准确率。

## 17. 用真实恶性测试图片再次调用

```powershell
$malignant = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2\test\malignant\10147_SOB_M_MC-14-10147-40-001.png"
curl.exe -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@$malignant;type=image/png" `
  -F "request_id=baseline-malignant-manual-check"
```

通过标准：结构同上，仍然是两项概率、概率和为 1、明确 Baseline 警告。

## 18. 运行 Smoke Test

保持服务运行，在终端 B：

```powershell
cd model-service
.\.venv-baseline\Scripts\python.exe scripts\smoke_test.py
```

通过标准：输出 `All smoke checks passed.`。Smoke Test 会从 `/readyz` 自动识别 Baseline，不再写死 Mock。

## 19. 验证同图预测稳定、每次 `inference_id` 不同

把第 16 步的 curl 连续执行两次，只改变 `request_id`：

- 两次 `prediction` 应完全一致。
- 两次 `inference_id` 应不同。
- 每次 `X-Request-ID` 响应头都应存在。

## 20. 验证错误契约没有变化

```powershell
Set-Content -LiteralPath "$env:TEMP\dummy.gif" -Value "GIF89a" -NoNewline -Encoding ascii

curl.exe -i -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -F "image=@$benign;type=image/png"

curl.exe -i -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@$env:TEMP\dummy.gif;type=image/gif"
```

通过标准：

- 缺少认证返回 401，`error.code=UNAUTHORIZED`。
- GIF 返回 415，`error.code=UNSUPPORTED_IMAGE_TYPE`。
- 错误响应结构仍为 `success/request_id/error/timestamp`。

## 21. 检查 Docker Compose 配置

保持本地服务可以先不停止，Docker 默认映射到 8001，不会冲突。

```powershell
docker compose -f docker-compose.baseline.yml config
```

通过标准：

- 配置解析成功。
- `MODEL_BACKEND=baseline`
- `BASELINE_MODEL_PATH=/app/models/baseline/best_model.pth`
- 挂载为 `./models/baseline:/app/models/baseline:ro`
- 端口默认为 `127.0.0.1:8001:8000`

## 22. 构建 Baseline 镜像

```powershell
docker compose -f docker-compose.baseline.yml build
```

通过标准：构建完成，镜像标签为 `pathology-model-service:baseline-v2`。

如果拉取 `python:3.10-slim`、CPU PyTorch wheel 或 PyPI 超时，按 `docs/ACCEPTANCE.md` 的网络排障章节处理；不要通过修改代码绕过依赖安装。

## 23. 启动 Baseline 容器

```powershell
docker compose -f docker-compose.baseline.yml up -d
docker compose -f docker-compose.baseline.yml ps
```

通过标准：容器状态为 `Up`，健康检查最终变为 `healthy`。首次启动等待时间可能比 Mock 长。

查看启动日志：

```powershell
docker compose -f docker-compose.baseline.yml logs --tail 100 model-service
```

通过标准：能看到 `baseline_adapter_loaded`，没有 checkpoint 缺失、哈希错误或 OOM。

## 24. 验证容器健康、模型信息和真实推理

```powershell
Invoke-RestMethod http://127.0.0.1:8001/readyz | ConvertTo-Json

$headers = @{ Authorization = "Bearer dev-model-service-key-change-me" }
Invoke-RestMethod `
  -Uri http://127.0.0.1:8001/api/v1/model-info `
  -Headers $headers | ConvertTo-Json -Depth 8

curl.exe -X POST "http://127.0.0.1:8001/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@$benign;type=image/png" `
  -F "request_id=baseline-docker-check"
```

通过标准：

- `/readyz` 返回 `backend=baseline`、`model_loaded=true`
- 模型信息为 `resnet50-breakhis-baseline/v2`
- 推理 HTTP 200，结构不变，警告明确说明不是 Prism2

## 25. 对容器运行 Smoke Test

```powershell
$env:MODEL_SERVICE_BASE_URL = "http://127.0.0.1:8001"
.\.venv-baseline\Scripts\python.exe scripts\smoke_test.py
```

通过标准：输出 `All smoke checks passed.`，并识别后端为 `baseline`。

## 26. 检查容器安全配置

```powershell
$containerId = docker compose -f docker-compose.baseline.yml ps -q model-service
docker inspect $containerId --format "ReadonlyRootfs={{.HostConfig.ReadonlyRootfs}}"
docker inspect $containerId --format "User={{.Config.User}}"
docker inspect $containerId --format "SecurityOpt={{json .HostConfig.SecurityOpt}}"
```

通过标准：

- `ReadonlyRootfs=true`
- `User=model`
- `SecurityOpt` 包含 `no-new-privileges:true`
- Compose 中还配置了 `cap_drop: ALL`

## 27. 确认权重不在镜像和 Git 中

```powershell
docker image inspect pathology-model-service:baseline-v2 --format "{{.Size}}"
git check-ignore -v models\baseline\best_model.pth
git status --short model-service
```

通过标准：

- 权重通过只读卷挂载使用。
- `.gitignore` 能忽略权重。
- Git 状态不显示权重、`.env`、`.venv-baseline`、数据集和临时产物。

## 28. 停止容器

```powershell
docker compose -f docker-compose.baseline.yml down
```

本命令停止并删除本次 Compose 创建的容器和网络，不删除本地权重文件。

## 29. 最终验收清单

全部满足才算 Baseline 阶段通过：

- [ ] 当前分支是从 `dev` 新建的独立分支，不是直接改 `dev`
- [ ] `server/`、`web/`、`shared/` 无任何改动
- [ ] 所有代码和文档都位于 `model-service/`
- [ ] Mock 测试仍然通过
- [ ] Baseline 单元测试通过
- [ ] 真实 checkpoint 通过 `strict=True` 加载
- [ ] checkpoint SHA256 校验通过
- [ ] 缺失或错误 checkpoint 会导致启动失败，不回退 Mock
- [ ] `/readyz` 仅在模型加载后 ready，并返回 `backend=baseline`
- [ ] `/api/v1/model-info` 明确返回 `resnet50-breakhis-baseline`
- [ ] 真实 BreakHis 图片推理 HTTP 200，响应结构不变
- [ ] 两项概率之和为 1，标签仍为 `benign/malignant`
- [ ] 警告明确写出“不是Prism2”
- [ ] Smoke Test 在本地 Baseline 服务上通过
- [ ] Docker Compose 配置解析成功
- [ ] Baseline 容器构建、启动和健康检查通过
- [ ] 容器 Smoke Test 通过
- [ ] 权重不进入镜像和 Git
- [ ] 日志不含患者信息、图片内容、API Key 或 Hugging Face Token
- [ ] 验收文档明确标记 83.77% 是 Baseline 成绩，不是 Prism2 成绩

## 30. 常见失败

### `Baseline checkpoint not found`

检查：

```powershell
Test-Path .\models\baseline\best_model.pth
```

并确认 `BASELINE_MODEL_PATH` 与服务启动时的工作目录一致。

### `Baseline checkpoint SHA256 mismatch`

重新运行：

```powershell
.\scripts\prepare_baseline_model.ps1 -SourcePath "<正确权重路径>"
```

不要通过删除哈希校验来绕过错误。

### `ModuleNotFoundError: torch` 或 `torchvision`

确认使用 `.venv-baseline`，并重新安装：

```powershell
.\.venv-baseline\Scripts\python.exe -m pip install -r requirements-baseline-dev.txt
```

### Docker 构建网络超时

先确认 Docker Engine 正常：

```powershell
docker version
docker info
```

再按 `docs/ACCEPTANCE.md` 的第 11 节网络排障处理。登录 Docker Hub 不是必要条件；若使用代理或镜像加速器，不要将代理密码写入仓库。

### 容器不是 healthy

```powershell
docker compose -f docker-compose.baseline.yml logs --tail 200 model-service
docker compose -f docker-compose.baseline.yml ps
```

重点检查 checkpoint 挂载路径、SHA256、CPU 内存和启动日志。


### Windows 长路径导致 PyTorch 安装报 `Errno 2`

如果安装时出现类似下面的错误：

```text
OSError: [Errno 2] No such file or directory:
...\.venv-baseline\Lib\site-packages\torch\include\ATen\native\transformers\cuda\mem_eff_attention\...
```

这是 Windows 长路径限制，不是 Baseline 代码错误。优先把项目放到较短的普通仓库路径后重新创建 `.venv-baseline`；如果仍受限制，可把虚拟环境放到短路径，例如：

```powershell
$BaselineVenv = Join-Path $env:TEMP "pathology-baseline-venv"
python -m venv $BaselineVenv
& (Join-Path $BaselineVenv "Scripts\python.exe") -m pip install --upgrade pip
& (Join-Path $BaselineVenv "Scripts\python.exe") -m pip install -r requirements-baseline-dev.txt
```

后续验收命令中的：

```powershell
.\.venv-baseline\Scripts\python.exe
```

替换为：

```powershell
& (Join-Path $BaselineVenv "Scripts\python.exe")
```
