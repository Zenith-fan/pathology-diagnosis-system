# Model Service API Contract v1

状态：Phase 2 契约冻结；Phase 3 已在同一 v1 契约下接入 BreakHis ResNet50 Baseline，Prism2 尚未接入。

## 1. 通用约定

- Base URL（本地）：`http://127.0.0.1:8000`
- Base URL（Docker 内部）：`http://model-service:8000`
- API 前缀：`/api/v1`
- Swagger：`/docs`
- ReDoc：`/redoc`
- OpenAPI：`/openapi.json`
- 推理请求编码：`multipart/form-data`
- 其他响应编码：`application/json; charset=utf-8`
- 时间：UTC ISO 8601，例如 `2026-12-08T12:00:01.000Z`
- 认证：`Authorization: Bearer <MODEL_SERVICE_API_KEY>`
- `/healthz`、`/readyz` 不要求认证
- `/api/v1/*` 要求认证
- Mock 和 Baseline 阶段同样要求认证，避免上线真实模型后修改业务调用代码
- 所有响应均包含 `X-Request-ID` 响应头；业务侧应记录该值，排障时一并提供

## 2. 接口总表

| 方法 | 路径 | 认证 | 说明 |
|---|---|---:|---|
| GET | `/healthz` | 否 | 进程存活检查 |
| GET | `/readyz` | 否 | 模型是否加载完成 |
| GET | `/api/v1/model-info` | 是 | 模型、标签和输入限制 |
| POST | `/api/v1/inference` | 是 | 单张图像同步推理 |

## 3. 健康检查

### `GET /healthz`

成功响应，HTTP 200：

```json
{
  "status": "ok",
  "service": "pathology-model-service",
  "version": "0.1.0"
}
```

### `GET /readyz`

成功响应，HTTP 200：

```json
{
  "status": "ready",
  "backend": "mock",
  "model_loaded": true,
  "reason": null
}
```

未就绪响应，HTTP 503：

```json
{
  "status": "not_ready",
  "backend": "prism2",
  "model_loaded": false,
  "reason": "MODEL_LOADING"
}
```

`reason` 取值：

- `MODEL_LOADING`
- `MODEL_LOAD_FAILED`

## 4. 模型信息

### `GET /api/v1/model-info`

请求头：

```http
Authorization: Bearer <MODEL_SERVICE_API_KEY>
```

成功响应，HTTP 200：

```json
{
  "success": true,
  "service": {
    "name": "pathology-model-service",
    "version": "0.1.0"
  },
  "model": {
    "name": "prism2-breakhis-binary",
    "version": "0.1.0-mock",
    "backend": "mock",
    "status": "ready",
    "task": "breast_histology_binary",
    "labelset_version": "breakhis-binary-v1"
  },
  "labels": [
    {
      "label": "benign",
      "display": "良性",
      "category": "良性"
    },
    {
      "label": "malignant",
      "display": "恶性",
      "category": "恶性"
    }
  ],
  "input": {
    "scope": "single_image",
    "content_types": ["image/jpeg", "image/png"],
    "max_size_bytes": 10485760,
    "max_pixels": 20000000,
    "min_dimension": 32
  },
  "disclaimer": "AI结果仅供辅助，必须由病理医师复核。"
}
```

## 5. 推理接口

### `POST /api/v1/inference`

请求头：

```http
Authorization: Bearer <MODEL_SERVICE_API_KEY>
Content-Type: multipart/form-data
```

请求字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---:|---|
| `image` | file | 是 | 单张 JPEG 或 PNG |
| `request_id` | string | 否 | 业务关联号，最长 128 个可打印字符 |
| `task` | string | 否 | 默认 `breast_histology_binary` |

隐私约束：

- 不要传患者姓名、身份证号、手机号等身份信息。
- `request_id` 应使用业务侧不透明关联号。
- 图片仅在内存中处理，不保存到本地。

成功响应，HTTP 200：

```json
{
  "success": true,
  "request_id": "case-123-request-1",
  "inference_id": "inf_01hxxxx",
  "model": {
    "name": "prism2-breakhis-binary",
    "version": "0.1.0-mock",
    "backend": "mock",
    "task": "breast_histology_binary",
    "labelset_version": "breakhis-binary-v1"
  },
  "input": {
    "filename": "patch.png",
    "content_type": "image/png",
    "size_bytes": 12345,
    "width": 700,
    "height": 460,
    "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  },
  "prediction": {
    "primary_label": "benign",
    "primary_display": "良性",
    "category": "良性",
    "confidence": 0.91,
    "scores": [
      {
        "label": "benign",
        "display": "良性",
        "category": "良性",
        "probability": 0.91
      },
      {
        "label": "malignant",
        "display": "恶性",
        "category": "恶性",
        "probability": 0.09
      }
    ]
  },
  "explanation": {
    "summary": "Mock推理结果，仅用于接口与业务联调",
    "warnings": [
      "当前为Mock模型，结果不可用于诊断"
    ]
  },
  "timing": {
    "received_at": "2026-12-08T12:00:00.000Z",
    "completed_at": "2026-12-08T12:00:01.000Z",
    "latency_ms": 1000
  },
  "disclaimer": "AI结果仅供辅助，必须由病理医师复核。"
}
```

字段稳定性：

- `scores` 固定返回 `benign`、`malignant` 两项。
- 概率之和必须为 1。
- `primary_label` 必须是概率最高项。
- `confidence` 等于最高概率。
- `warnings` 始终为数组。
- `request_id` 未提供时由服务生成 `req_...` 并返回。
- `inference_id` 每次请求唯一，不作为业务幂等键。

## 6. 统一错误响应

```json
{
  "success": false,
  "request_id": "case-123-request-1",
  "error": {
    "code": "INVALID_IMAGE",
    "message": "图片无法解码或文件已损坏",
    "details": {}
  },
  "timestamp": "2026-12-08T12:00:00.000Z"
}
```

业务侧必须依据 `error.code` 处理，不应依赖 `message` 文本。

| 错误码 | HTTP | 场景 |
|---|---:|---|
| `UNAUTHORIZED` | 401 | 密钥缺失或错误 |
| `INVALID_REQUEST` | 400 | 请求校验失败、task 不支持、request_id 非法 |
| `UNSUPPORTED_IMAGE_TYPE` | 415 | MIME 不是 JPEG/PNG |
| `IMAGE_TOO_LARGE` | 413 | 文件大小或像素数超限 |
| `INVALID_IMAGE` | 422 | 损坏、无法解码、MIME 与实际格式不一致、尺寸过小 |
| `UNSUITABLE_IMAGE` | 422 | 图像内容校验未通过：图片中几乎不含 H&E 染色区域（文字截图、照片、图表等），`details.stain_ratio` 为检测到的染色像素占比；`details.reason` 为 `no_he_stain`（无 H&E 染色）或 `text_like`（`details.ink_ratio` 灰黑文字像素过多）。v1.1 新增，业务侧按 422 + 上游 message 提示即可 |
| `MODEL_NOT_READY` | 503 | 模型未加载完成 |
| `INFERENCE_FAILED` | 500 | 模型执行失败或输出不符合契约 |
| `INTERNAL_ERROR` | 500 | 未捕获服务错误 |
| `NOT_FOUND` | 404 | 接口不存在 |

认证失败额外返回响应头：

```http
WWW-Authenticate: Bearer
```

## 7. 输入约束

- 仅接受 `image/jpeg`、`image/png`。
- 默认最大文件：10 MB。
- 默认最大像素：20,000,000。
- 默认最小边：32 px。
- 拒绝动画和多帧图片。
- 声明的 MIME 必须与实际文件格式一致。
- 不处理 WSI、SVS、TIFF、DICOM；这些能力需要后续 `/api/v2`。
- 默认同步单图推理，不提供后台任务队列。

## 8. 后端可切换值

`MODEL_BACKEND` 只切换服务内部 Adapter，不改变 URL、请求或响应字段：

| 后端 | `model.name` | `model.version` | `model.backend` | 说明 |
|---|---|---|---|---|
| `mock` | `prism2-breakhis-binary` | `0.1.0-mock` | `mock` | 确定性联调结果，无医学意义 |
| `baseline` | `resnet50-breakhis-baseline` | `v2` | `baseline` | BreakHis ResNet50 临时真实模型，不是 Prism2 |

### Mock

- 使用图片 SHA-256 生成确定性预测。
- 同一图片重复请求得到相同 `prediction`。
- 不同 `request_id` 不改变预测。
- `inference_id` 每次不同。
- `backend` 固定为 `mock`。
- 明确返回 Mock 警告，禁止用于诊断。

### Baseline

- `backend` 固定为 `baseline`，模型名固定为 `resnet50-breakhis-baseline`。
- 输入按 `224 x 224` 和 ImageNet mean/std 预处理。
- `benign` 为类别 0，`malignant` 为类别 1。
- 输出统一执行 softmax；`benign=1-malignant`，保证两项概率之和为 1。
- `warnings` 必须包含：`当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断`。
- checkpoint 缺失、哈希不匹配或结构不匹配时服务启动失败，不返回 Mock。

## 9. 兼容规则

- `/api/v1` 确认后冻结字段名、类型、语义和错误码。
- Mock、Baseline 与未来 Prism2 必须通过同一套契约测试。
- `backend`、`model.version` 的字段值可以随后端切换变化，结构不变。
- 业务代码不得把 `backend`、`model.name`、`model.version` 硬编码为 `mock` 或 `baseline`；应从响应读取并仅用于展示、审计或兼容判断。
- 不兼容变更必须新增 `/api/v2`。
- 生产环境不允许真实模型失败后静默返回 Mock。

## 10. 调用示例

Windows PowerShell：

```powershell
curl.exe -X POST "http://127.0.0.1:8000/api/v1/inference" `
  -H "Authorization: Bearer dev-model-service-key-change-me" `
  -F "image=@C:\path\to\patch.png;type=image/png" `
  -F "request_id=case-123-request-1"
```

Git Bash/macOS/Linux：

```bash
curl -X POST "http://127.0.0.1:8000/api/v1/inference" \
  -H "Authorization: Bearer dev-model-service-key-change-me" \
  -F "image=@/path/to/patch.png;type=image/png" \
  -F "request_id=case-123-request-1"
```
