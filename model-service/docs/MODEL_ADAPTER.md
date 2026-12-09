# 模型适配与系统边界

状态：Phase 1-2（HTTP 契约冻结、Mock 可运行、真实模型尚未接入）。

## 1. 职责边界

`model-service/` 是独立、无状态的模型推理服务。本阶段的唯一实现是确定性 Mock；它不连接业务数据库，也不负责报告、通知、归档或权限管理。

| 能力 | `model-service/` | 业务后端 |
|---|---:|---:|
| 接收单张图像并校验 | 是 | 否 |
| 执行模型推理 | 是 | 否 |
| 返回结构化预测和免责声明 | 是 | 否 |
| 业务鉴权、患者权限 | 否 | 是 |
| AI 结果自动入库 | 否 | 是 |
| 报告生成、PDF、通知、归档 | 否 | 是 |
| 读写 SQLite | 否 | 是 |
| 保存原始图片 | 否，只在内存中处理 | 业务侧按制度决定 |

业务后端只通过 HTTP 调用本服务，不导入 Python 代码，不读取模型权重。

## 2. 冻结的 HTTP 契约

Phase 2 完成后，`/api/v1` 的以下内容视为冻结：

- 路径：`GET /api/v1/model-info`、`POST /api/v1/inference`
- 认证：`Authorization: Bearer <MODEL_SERVICE_API_KEY>`
- 请求编码：`multipart/form-data`
- 请求字段：`image`、`request_id`、`task`
- 成功响应字段：`success`、`request_id`、`inference_id`、`model`、`input`、`prediction`、`explanation`、`timing`、`disclaimer`
- 错误响应字段：`success`、`request_id`、`error.code`、`error.message`、`error.details`、`timestamp`
- 标签集合：`benign` / 良性、`malignant` / 恶性
- 任务：`breast_histology_binary`
- 错误码：`UNAUTHORIZED`、`INVALID_REQUEST`、`IMAGE_TOO_LARGE`、`UNSUPPORTED_IMAGE_TYPE`、`INVALID_IMAGE`、`MODEL_NOT_READY`、`INFERENCE_FAILED`、`INTERNAL_ERROR`、`NOT_FOUND`

完整字段示例见 [API_CONTRACT.md](API_CONTRACT.md)。任何不兼容修改必须新增 `/api/v2`，不能直接改 v1。

## 3. Adapter 抽象

真实模型和 Mock 都必须实现 `app/adapters/base.py` 中的 `BaseInferenceAdapter`：

```python
class BaseInferenceAdapter(ABC):
    metadata: ModelMetadata

    def load(self) -> None: ...
    def close(self) -> None: ...
    def predict(self, image: Image.Image, image_sha256: str) -> AdapterPrediction: ...
```

`AdapterPrediction` 必须返回：

- 恰好两个标签：`benign`、`malignant`
- 每个概率在 `[0, 1]`
- 两项概率之和为 `1`
- 非空 `summary`
- `warnings` 元组，元素为字符串

`InferenceService` 会在生成 HTTP 响应前再次校验标签数量、标签集合和概率和。模型输出不合法时统一返回 `INFERENCE_FAILED`，不会把原始模型异常暴露给业务侧。

## 4. 当前 Mock 行为

- `MODEL_BACKEND=mock` 是 Phase 2 唯一允许的后端。
- 预测由图片字节的 SHA-256 决定，因此同一图片重复请求的 `prediction` 相同。
- `inference_id` 每次请求不同，不能作为业务幂等键。
- 响应中的 `backend` 固定为 `mock`，并始终包含“当前为Mock模型，结果不可用于诊断”警告。
- Mock 不读取 `models/`，不需要 GPU，也不证明真实模型效果。
- 未知 `MODEL_BACKEND` 会导致启动失败，不允许静默回退到 Mock。

## 5. 真实 PRISM2 接入约束

后续真实模型必须作为一个新的 Adapter 接入，而不是修改 API 层：

1. 新增例如 `app/adapters/prism2.py`，实现 `BaseInferenceAdapter`。
2. 在 `app/adapters/factory.py` 中增加显式 `MODEL_BACKEND=prism2` 分支。
3. 保持 URL、请求字段、响应字段、标签语义和错误码不变。
4. 模型预处理、权重加载、设备选择全部封装在 Adapter 内部。
5. `/readyz` 只有在权重完整加载并完成一次自检后才返回 ready。
6. 真实模型失败时返回 `INFERENCE_FAILED`，禁止自动降级成 Mock。
7. Mock 和真实模型都必须通过同一套契约测试。

### PRISM2 的事实边界

- `paige-ai/Prism2-survival` 是受 Hugging Face gated access 控制的生存分析基础模型，不是现成的 BreakHis 良恶性二分类器。
- 直接加载权重不能自动得到一个经过验证的乳腺癌良恶性分类器；必须增加任务头、确定预处理，并完成训练和独立测试。
- 权重下载和使用必须遵守模型仓库许可与数据合规要求；`HF_TOKEN` 只用于获授权的下载流程，不应写入代码、镜像或日志。
- 当前 BreakHis 数据划分由项目负责人维护。89%/83.3% 一类历史指标只能作为旧基线记录，不能写成当前 Mock 或尚未接入模型的成绩。
- WSI、DICOM、TIFF、多倍率切片不属于 v1 范围；如需支持必须设计 `/api/v2`。

## 6. 切换到真实模型的验收门槛

- [ ] Adapter 通过单元测试和同一套 API 契约测试
- [ ] 模型权重和固定版本可追溯，但不进入 Git
- [ ] 输入预处理、颜色空间、归一化和图像尺寸有文档
- [ ] 模型输出经过标签数量、标签集合、概率范围、概率和校验
- [ ] 启动失败和推理失败都不会返回 Mock
- [ ] CPU/GPU 依赖明确，Docker 镜像可复现
- [ ] 在独立 test 集上报告患者级划分、AUC、敏感度、特异度、F1、校准和置信区间
- [ ] 由病理专业人员在独立样本上复核，并明确“AI 仅辅助”免责声明
- [ ] 业务侧只修改 `MODEL_BACKEND` 等部署配置，不修改调用代码

## 7. 明确禁止

- 在 `server/`、`web/`、`shared/` 中写模型代码
- 让模型服务直接读写业务 SQLite
- 在日志或响应中记录原图、患者身份信息、API Key 或 `HF_TOKEN`
- 把 `.env`、数据、权重、训练产物提交 Git
- 把 Mock 结果用于临床诊断或对外宣称模型准确率