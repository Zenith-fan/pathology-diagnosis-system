# Phase 1-2 完整验收步骤

适用范围：`model-service/` 独立模型推理服务。验收目标包括目录边界、HTTP 契约、Mock 推理、错误处理、Swagger、自动化测试、Smoke Test、Docker 配置和容器安全设置。

> Phase 3 的 BreakHis ResNet50 Baseline 验收请使用 [BASELINE_ACCEPTANCE.md](BASELINE_ACCEPTANCE.md)。本文保留 Phase 1-2 Mock 的完整验收记录。

> 本文所有操作均为 Windows PowerShell。请在仓库根目录之外不要创建或删除文件；本阶段所有新增内容必须位于 `model-service/`。

## 0. 验收前准备

需要：

- Windows 10/11
- Git
- Python 3.10 或更高版本（项目当前镜像使用 3.10）
- 浏览器
- `curl.exe`（Windows 自带）
- Docker Desktop 和 Compose v2（容器验收必需）

建议准备两个 PowerShell 窗口：

- 终端 A：运行模型服务
- 终端 B：运行验收命令

## 1. 检查仓库范围和安全边界

### 第 1 步：进入仓库根目录

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system"
```

### 第 2 步：检查受保护目录是否被改动

```powershell
git status --short -- server web shared
git diff --name-only -- server web shared
```

通过标准：两条命令都没有输出。若有任何输出，立即停止验收并检查越界改动。

### 第 3 步：确认新增内容只在模型服务目录

```powershell
git status --short --untracked-files=all -- model-service
```

通过标准：只出现 `model-service/` 下的文件；不应出现根目录其他新增或修改。

### 第 4 步：进入模型服务目录

```powershell
cd model-service
Get-ChildItem -Force | Select-Object Mode, Length, Name
```

应能看到 `app`、`docs`、`scripts`、`tests`、`Dockerfile`、`docker-compose.yml`、`requirements*.txt` 和 `.env.example` 等。

### 第 5 步：确认大文件和秘密文件被 Git 忽略

```powershell
git check-ignore -v .env models/example.safetensors data/example.bin runtime/tmp.png artifacts/run.ckpt
```

通过标准：每项都匹配到 `model-service/.gitignore` 中的规则，输出包含 `.env`、`models/*`、`data/*`、`runtime/*`、`artifacts/*`。

## 2. 建立本地 Python 环境

### 第 6 步：确认 Python 版本

```powershell
python --version
```

通过标准：Python 3.10 或更高。建议使用 3.10 以获得与 Dockerfile 一致的行为。

### 第 7 步：创建虚拟环境

```powershell
if (-not (Test-Path .\.venv\Scripts\python.exe)) {
    python -m venv .venv
}
Test-Path .\.venv\Scripts\python.exe
```

通过标准：最后输出 `True`。

### 第 8 步：安装依赖

```powershell
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

通过标准：安装成功，无 `ERROR`。开发依赖包含 `pytest` 和 `httpx`。

### 第 9 步：创建本地配置

```powershell
Copy-Item .env.example .env -Force
(Get-Content .env | Select-String 'MODEL_SERVICE_API_KEY')
```

通过标准：显示 `MODEL_SERVICE_API_KEY=dev-model-service-key-change-me`。该值只用于本地联调，生产环境必须更换；`APP_ENV=prod` 时默认密钥会导致启动失败。

## 3. 自动化测试

### 第 10 步：运行单元、集成和契约测试

```powershell
.\.venv\Scripts\python.exe -m pytest
```

通过标准：

```text
23 passed, 1 warning
```

唯一可接受警告是第三方 Starlette/AnyIO 的弃用警告；不应有 failed、error 或 collection error。

测试覆盖：

- 健康检查和就绪检查
- Swagger/OpenAPI
- Bearer 认证
- 确定性 Mock
- request_id 生成
- 415、422、413 和 400 错误
- adapter 异常映射为 `INFERENCE_FAILED`
- 概率和不合法时拒绝响应
- 生产环境默认密钥保护
- 未知后端 fail-fast

## 4. 本地启动和健康检查

### 第 11 步：在终端 A 启动服务

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

通过标准：日志出现类似：

```text
Uvicorn running on http://127.0.0.1:8000
Application startup complete.
```

不要关闭终端 A。

### 第 12 步：在终端 B 检查存活接口

```powershell
Invoke-RestMethod http://127.0.0.1:8000/healthz | ConvertTo-Json
```

通过标准：

```json
{
  "status": "ok",
  "service": "pathology-model-service",
  "version": "0.1.0"
}
```

### 第 13 步：检查就绪接口

```powershell
Invoke-RestMethod http://127.0.0.1:8000/readyz | ConvertTo-Json
```

通过标准：

```json
{
  "status": "ready",
  "backend": "mock",
  "model_loaded": true,
  "reason": null
}
```

### 第 14 步：检查 Swagger、ReDoc 和 OpenAPI

浏览器打开：

- <http://127.0.0.1:8000/docs>
- <http://127.0.0.1:8000/redoc>
- <http://127.0.0.1:8000/openapi.json>

或在终端 B 执行：

```powershell
(Invoke-RestMethod http://127.0.0.1:8000/openapi.json).paths.PSObject.Properties.Name
```

通过标准：路径列表包含：

```text
/healthz
/readyz
/api/v1/model-info
/api/v1/inference
```

Swagger 页面应能看到两个 `/api/v1` 接口，并且有 Bearer 授权按钮。

## 5. 认证和接口契约

### 第 15 步：验证未认证请求被拒绝

```powershell
curl.exe -i http://127.0.0.1:8000/api/v1/model-info
```

通过标准：HTTP 401、JSON 中 `error.code=UNAUTHORIZED`，且响应头包含：

```text
WWW-Authenticate: Bearer
```

### 第 16 步：验证带 Bearer Token 的模型信息接口

```powershell
$headers = @{ Authorization = 'Bearer dev-model-service-key-change-me' }
Invoke-RestMethod http://127.0.0.1:8000/api/v1/model-info -Headers $headers | ConvertTo-Json -Depth 8
```

通过标准：

- `success=true`
- `model.backend=mock`
- `model.version=0.1.0-mock`
- `labels` 为 `benign`、`malignant`
- `input.content_types` 为 `image/jpeg`、`image/png`

### 第 17 步：在 Swagger 中验证 Bearer 授权

1. 打开 <http://127.0.0.1:8000/docs>。
2. 点击右上角 `Authorize`。
3. 在 `ModelServiceBearer` 输入框中粘贴 `dev-model-service-key-change-me`。
4. 点击 `Authorize`，再点击 `Close`。
5. 展开 `GET /api/v1/model-info`，点击 `Try it out`，再点击 `Execute`。

通过标准：Swagger 返回 HTTP 200，并显示 `backend: mock`。

## 6. Smoke Test

### 第 18 步：运行自动 Smoke Test

保持终端 A 的服务运行，在终端 B 执行：

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service"
.\.venv\Scripts\python.exe scripts\smoke_test.py
```

通过标准：依次显示：

```text
[OK] healthz: HTTP 200
[OK] readyz: HTTP 200
[OK] model-info without auth: HTTP 401
[OK] model-info with auth: HTTP 200
[OK] inference #1: HTTP 200
[OK] inference #2: HTTP 200
[OK] deterministic prediction and unique inference_id
[OK] unsupported image type: HTTP 415
[OK] invalid image bytes: HTTP 422

All smoke checks passed.
```

## 7. 手工推理与确定性验证

### 第 19 步：生成一张验收图片

```powershell
New-Item -ItemType Directory -Path .\runtime -Force | Out-Null
.\.venv\Scripts\python.exe -c "from PIL import Image; Image.new('RGB', (96, 96), (220, 210, 230)).save(r'runtime\acceptance.png')"
Get-Item .\runtime\acceptance.png | Select-Object FullName, Length
```

通过标准：生成了 `runtime/acceptance.png`，该文件应被 Git 忽略。

### 第 20 步：执行第一次手工推理

```powershell
curl.exe -sS -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@runtime/acceptance.png;type=image/png" `
  -F "request_id=manual-acceptance-1" `
  -o .\runtime\response1.json
"HTTP exit code: $LASTEXITCODE"
```

通过标准：退出码为 `0`。

### 第 21 步：检查成功响应字段和语义

```powershell
$r1 = Get-Content .\runtime\response1.json -Raw -Encoding UTF8 | ConvertFrom-Json
$r1 | ConvertTo-Json -Depth 10
$r1.success
$r1.request_id
$r1.prediction.primary_label
$r1.prediction.confidence
($r1.prediction.scores.probability | Measure-Object -Sum).Sum
```

通过标准：

- `success=True`
- `request_id=manual-acceptance-1`
- `model.backend=mock`
- `input.content_type=image/png`
- `input.sha256` 为 64 位小写十六进制
- `prediction.scores` 恰好两项
- 概率和约为 `1`，误差不超过浮点显示误差
- `primary_label` 对应概率最高项
- `explanation.warnings` 包含 Mock 警告
- `disclaimer` 为“AI结果仅供辅助，必须由病理医师复核。”

### 第 22 步：用同一图片执行第二次推理

```powershell
curl.exe -sS -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@runtime/acceptance.png;type=image/png" `
  -F "request_id=manual-acceptance-2" `
  -o .\runtime\response2.json
"HTTP exit code: $LASTEXITCODE"
```

### 第 23 步：比较两次结果

```powershell
$r1 = Get-Content .\runtime\response1.json -Raw -Encoding UTF8 | ConvertFrom-Json
$r2 = Get-Content .\runtime\response2.json -Raw -Encoding UTF8 | ConvertFrom-Json
"same_sha256=$($r1.input.sha256 -eq $r2.input.sha256)"
"same_prediction=$((($r1.prediction | ConvertTo-Json -Compress -Depth 8)) -eq (($r2.prediction | ConvertTo-Json -Compress -Depth 8)))"
"different_inference_id=$($r1.inference_id -ne $r2.inference_id)"
```

通过标准：三个结果都为 `True`。`inference_id` 不是幂等键，业务侧不得依赖它去重。

### 第 24 步：验证响应头和 request_id 关联

```powershell
curl.exe -i -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@runtime/acceptance.png;type=image/png" `
  -F "request_id=request-id-check"
```

通过标准：响应头包含 `X-Request-ID: request-id-check`，响应体 `request_id` 也是 `request-id-check`。

## 8. 负向接口验收

### 第 25 步：验证不支持的 MIME 返回 415

```powershell
curl.exe -i -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@README.md;type=text/plain"
```

通过标准：HTTP 415，`error.code=UNSUPPORTED_IMAGE_TYPE`，错误响应包含 `success=false`、`request_id`、`error`、`timestamp`。

### 第 26 步：验证损坏图片返回 422

```powershell
Set-Content .\runtime\broken.png -Value "not-an-image"
curl.exe -i -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@runtime/broken.png;type=image/png" `
  -F "request_id=broken-image-check"
```

通过标准：HTTP 422，`error.code=INVALID_IMAGE`，`request_id=broken-image-check`。

### 第 27 步：验证不存在的接口返回 404

```powershell
curl.exe -i http://127.0.0.1:8000/api/v1/not-exist
```

通过标准：HTTP 404，`error.code=NOT_FOUND`。

### 第 28 步：验证 CORS 预检

```powershell
curl.exe -i -X OPTIONS "http://127.0.0.1:8000/api/v1/inference" `
  -H "Origin: http://localhost:5173" `
  -H "Access-Control-Request-Method: POST" `
  -H "Access-Control-Request-Headers: authorization,content-type"
```

通过标准：HTTP 200，响应头包含：

```text
access-control-allow-origin: http://localhost:5173
access-control-allow-methods: GET, POST, OPTIONS
```

### 第 29 步：检查日志安全

在终端 A 观察本次请求日志，或稍后在 Docker 验收中检查容器日志。

通过标准：

- 日志是 JSON 行格式
- 有 method、path、status_code、duration_ms、request_id
- 不包含原图 Base64、图片二进制、患者身份信息、API Key 或 Hugging Face Token

### 第 30 步：停止本地服务

在终端 A 按 `Ctrl+C`，等待回到 PowerShell 提示符。后续 Docker 验收必须释放 8000 端口。

## 9. Docker 配置和容器验收

### 第 31 步：验证 Compose 配置

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service"
docker compose config
```

通过标准：命令成功输出解析后的 Compose YAML，包含：

- 服务名 `model-service`
- 端口只绑定到 `127.0.0.1`
- 只读根文件系统
- `tmpfs`
- `no-new-privileges`
- `cap_drop: ALL`
- healthcheck
- `./models:/app/models:ro`

如果报 `Access is denied` 访问 `C:\Users\...\ .docker\config.json`，先退出 Codex 沙箱，在普通 PowerShell 中重试；或修复该 Docker 配置文件的可读权限。不要删除 Docker 配置文件。

### 第 32 步：构建并启动容器

```powershell
docker compose up --build -d
docker compose ps
```

通过标准：

- 构建成功
- `model-service` 状态为 `running` 或 `healthy`
- 端口映射为 `127.0.0.1:8000->8000/tcp`

等待健康检查完成：

```powershell
Start-Sleep -Seconds 10
docker compose ps
```

可接受状态为 `Up ... (healthy)`。

### 第 33 步：容器健康检查

```powershell
Invoke-RestMethod http://127.0.0.1:8000/healthz | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8000/readyz | ConvertTo-Json
```

通过标准与本地启动一致：`ok`、`ready`、`backend=mock`、`model_loaded=true`。

### 第 34 步：对容器运行 Smoke Test

```powershell
.\.venv\Scripts\python.exe scripts\smoke_test.py
```

通过标准：末尾显示 `All smoke checks passed.`。

### 第 35 步：验证容器使用非 root 用户

```powershell
docker compose exec model-service id
```

通过标准：输出包含 `(model)` 用户和 `(model)` 组，uid 不应为 0，例如：

```text
uid=999(model) gid=999(model) groups=999(model)
```

### 第 36 步：验证容器安全选项

```powershell
$containerId = docker compose ps -q model-service
docker inspect $containerId --format '{{json .HostConfig.ReadonlyRootfs}}'
docker inspect $containerId --format '{{json .HostConfig.SecurityOpt}}'
docker inspect $containerId --format '{{json .HostConfig.CapDrop}}'
docker inspect $containerId --format '{{json .State.Health.Status}}'
```

通过标准：

```text
true
["no-new-privileges:true"]
["ALL"]
"healthy"
```

### 第 37 步：验证容器日志和秘密泄露

```powershell
docker compose logs --tail 200 model-service
docker compose logs --tail 200 model-service | Select-String -Pattern 'dev-model-service-key-change-me','iVBOR','IMAGE_BASE64','HF_TOKEN'
```

通过标准：

- 日志为 JSON 行
- 能看到 `request_completed`、状态码和耗时
- 第二条搜索命令没有输出；如果看到密钥、Base64 图片或 Token，判定失败

### 第 38 步：停止并清理容器

```powershell
docker compose down
docker compose ps
```

通过标准：容器停止，第二次 `docker compose ps` 无该服务输出。`down` 不删除源码和本地权重。

## 10. 最终范围和交付验收

### 第 39 步：确认受保护目录仍然未改动

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system"
git status --short -- server web shared
git diff --name-only -- server web shared
```

通过标准：无输出。若出现任何内容，Phase 1-2 验收失败并必须回退越界修改。

### 第 40 步：确认大文件没有被 Git 跟踪

```powershell
git status --ignored --short model-service | Select-String -Pattern '\.env|\.venv|models|data|runtime|artifacts'
```

通过标准：可以看到被忽略的本地文件；`git status --short model-service` 不应出现 `.env`、`.venv`、权重、数据集、临时图片或训练产物。

### 第 41 步：最终交付检查表

全部打勾才算通过：

- [ ] `server/`、`web/`、`shared/` 没有任何改动
- [ ] 所有新增代码和文档只在 `model-service/`
- [ ] Python 依赖安装成功
- [ ] `23 passed, 1 warning`
- [ ] `/healthz` 和 `/readyz` 返回预期结果
- [ ] Swagger、ReDoc、OpenAPI 可访问
- [ ] Bearer 认证正确
- [ ] 同一图片预测一致、`inference_id` 每次不同
- [ ] 415、422、404、401 错误契约正确
- [ ] Smoke Test 全部通过
- [ ] Docker Compose 配置解析成功
- [ ] Docker 容器启动、健康检查、Smoke Test 均通过
- [ ] 容器非 root、只读根文件系统、`no-new-privileges`、`cap_drop: ALL`
- [ ] 日志没有图片内容、患者信息、API Key 或 Token
- [ ] `.env`、权重、数据、训练产物均被 Git 忽略

## 11. 常见问题

### Python 找不到

先安装 Python 3.10+，再重新执行第 7 步。若 PowerShell 禁止激活虚拟环境，不需要执行 `Activate.ps1`；本项目命令均直接使用 `.venv\Scripts\python.exe`。

### 8000 端口被占用

```powershell
Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue
```

根据输出确认占用进程，再由你决定停止自己的旧服务。不要随意终止不认识的系统进程。

### `/readyz` 返回 503

检查是否在服务启动完成前请求，查看终端日志；若持续 503，确认 `MODEL_BACKEND=mock`，并检查模型服务启动时是否有配置错误。未知后端会 fail-fast，不会返回 Mock。

### Docker 构建失败：拉取基础镜像网络超时

先确认 Docker Desktop 左下角显示 `Engine running`，然后在项目终端运行：

```powershell
docker compose config
```

如果错误包含 `registry-1.docker.io`、`dial tcp ... connection refused` 或 `failed to do request`，说明 Docker Hub 基础镜像拉取被本机网络阻断。Docker Desktop 登录或注册账号不是构建必需条件。

可先通过可访问的镜像加速源下载同一基础镜像，再在本地标记为 Dockerfile 使用的名称：

```powershell
docker pull docker.m.daocloud.io/library/python:3.10-slim
docker tag docker.m.daocloud.io/library/python:3.10-slim python:3.10-slim
docker images
docker compose build
```

只有 `docker images` 中同时出现下面两个标签后，`docker compose build` 才不需要再次访问 Docker Hub：

```text
python:3.10-slim
docker.m.daocloud.io/library/python:3.10-slim
```

如果已有可用代理，也可以在 Docker Desktop 的 `Settings -> Resources -> Proxies` 中配置代理后重启 Docker Desktop。镜像加速源只用于解决网络可达性；生产环境应从可信仓库使用固定镜像摘要，避免依赖临时第三方加速地址。

如果基础镜像已经拉取成功，但 `pip install` 访问 PyPI 失败，应保留构建日志并配置可信的 Python 包镜像；不要把 API Key、代理密码或其他秘密写进 Dockerfile、Compose 文件或 Git。

### 容器健康状态不是 healthy

```powershell
docker compose logs --tail 100 model-service
docker compose exec model-service python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/readyz').status)"
```

根据日志定位配置或启动错误。
