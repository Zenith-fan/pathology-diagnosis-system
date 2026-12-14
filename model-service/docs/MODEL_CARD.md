# 模型卡：病理模型服务（Mock + ResNet50 Baseline）

## 1. 基本信息

| 项 | Mock | Baseline |
|---|---|---|
| 服务名称 | `pathology-model-service` | `pathology-model-service` |
| 模型标识 | `prism2-breakhis-binary` | `resnet50-breakhis-baseline` |
| 版本 | `0.1.0-mock` | `v2` |
| 后端 | `mock` | `baseline` |
| 任务 | `breast_histology_binary` | `breast_histology_binary` |
| 标签集 | `breakhis-binary-v1` | `breakhis-binary-v1` |
| 输入 | JPEG/PNG，单张静态图 | JPEG/PNG，单张静态图 |
| 输出 | 良性/恶性两项概率 | 良性/恶性两项概率 |
| 当前用途 | 业务联调和契约验收 | 临时真实模型演示和后续闭环验收 |

Baseline 是 BreakHis 微调的 ResNet50，不是 Prism2。Prism2 授权通过并完成适配、训练和独立测试后，应新增独立的 `prism2` Adapter，不能把本 Baseline 的标识或指标改成 Prism2。

## 2. Baseline 模型说明

### 2.1 架构和权重

- 主干：torchvision ResNet50，约 23.51M 参数。
- 训练方式：冻结主干，只训练二分类头。
- 分类头：`Dropout(0.4) -> Linear(2048, 2)`。
- 权重文件：`saved_models_v2/best_model.pth`，94,363,089 字节，约 90.0 MiB。
- SHA256：`feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227`。
- 权重不进入 Git；仓库只保留加载代码、校验脚本和说明。

### 2.2 预处理

- 图像转换为 RGB。
- `Resize((224, 224), antialias=True)`。
- `ToTensor()`。
- ImageNet 归一化：mean `[0.485, 0.456, 0.406]`，std `[0.229, 0.224, 0.225]`。
- 类别映射：`benign=0`、`malignant=1`。
- 推理使用 `model.eval()` 和 `torch.inference_mode()`。

### 2.3 BreakHis test 集结果

以下指标只属于当前 ResNet50 Baseline，不能标记为 Prism2 或 Mock 的成绩。

图片级，191 张测试图片：

| 指标 | 结果 |
|---|---:|
| Accuracy | 83.77% |
| Sensitivity | 84.33% |
| Specificity | 82.46% |
| TP / TN / FP / FN | 113 / 47 / 10 / 21 |

患者级，11 位患者：

| 指标 | 结果 |
|---|---:|
| Accuracy | 81.82% |
| Sensitivity | 87.50% |
| Specificity | 66.67% |

本机 CPU 验证参考值：

| 场景 | 结果 |
|---|---:|
| 模型加载 | 约 0.61 s |
| 单张推理 | 约 68 ms |
| 16 张批量推理 | 约 0.78 s |

以上延迟只是单台开发机测量，不是生产 SLA，也不代表云服务器或并发场景性能。

## 3. Mock 模型说明

Mock 是图片 SHA-256 驱动的确定性占位实现，用于：

- 让前后端业务扩展可以并行开发；
- 验证 HTTP、认证、错误处理、Swagger、Docker 和日志；
- 固化 v1 请求与响应契约。

同一图片会得到同一组概率，但概率没有医学意义。Mock 未使用 BreakHis 数据，也没有诊断准确率。

## 4. 预期用途

Baseline 可用于研发、联调、演示、容器验收和业务闭环测试。AI 输出必须由病理医师复核；对外展示必须明确标示“ResNet50 Baseline，不是 Prism2，结果不可用于诊断”。

## 5. 明确不适用场景

- 临床诊断、分诊或治疗决策。
- 对患者作出最终良性/恶性结论。
- 替代病理医师签审。
- 直接处理 WSI、SVS、TIFF、DICOM。
- 把 Baseline 指标当作 Prism2 指标。
- 把 Mock 输出用于准确率、召回率或误诊率评估。
- 在没有外部独立验证的情况下声称模型具备泛化能力。

## 6. 输入与输出契约

输入：

- `image/jpeg` 或 `image/png`
- 单张静态图片
- 默认最大 10 MB
- 默认最大 20,000,000 像素
- 默认最小边 32 像素
- 声明 MIME 必须与实际格式一致
- 不接受动画、多帧、损坏或不可解码文件

输出：

- `scores` 固定为 `benign`、`malignant`
- 概率之和为 1
- `primary_label` 为概率最高的标签
- 返回图片来源元信息，但不持久化原图
- 返回“AI结果仅供辅助，必须由病理医师复核”免责声明
- Baseline 返回固定警告：“当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断”

## 7. 已知限制

- 当前是图片级 BreakHis 二分类，不等于真实 WSI 切片级诊断。
- 冻结主干只训练分类头，容量和跨中心泛化能力有限。
- 患者级特异度仅 66.67%，不能用于筛查或排除恶性。
- 未验证染色差异、扫描仪差异、倍率、中心差异和患者分布偏移。
- 未完成校准曲线、Brier score、AUROC 置信区间和亚组分析。
- 当前没有 GPU 推理、模型热更新、A/B 测试、漂移监控或人机一致性评估。
- 单图同步推理不代表真实 WSI 推理吞吐，也没有队列和批处理能力。
- 模型服务无状态，不保存推理历史；历史追溯由业务后端负责。

## 8. Prism2 上线前必须补充的指标

- 独立 test 集准确率、敏感度、特异度、F1、AUROC。
- 混淆矩阵和 95% 置信区间。
- 患者级独立划分结果，避免同患者图片跨 train/test。
- 校准曲线、Brier score 或等价校准指标。
- 按放大倍数、染色批次、扫描仪、良恶性亚型的分组分析。
- CPU/GPU 延迟、吞吐、显存峰值和失败率。
- 与病理医师的回顾性一致性评估。
- Prism2 权重版本、数据版本、预处理版本和阈值变更记录。

## 9. 安全、隐私与合规

- 业务侧只传不透明 `request_id`，不得传姓名、身份证号、电话等身份信息。
- 原图只在请求生命周期内存中处理，不写入磁盘或日志。
- API Key 和 Hugging Face Token 不得进入 Git、镜像、Swagger 示例或日志。
- 图像与患者数据必须遵守所在机构伦理、授权、脱敏和保存期限要求。
- 当前模型仅用于科研、教学和工程验收，不构成医疗器械或临床诊断产品。
- 公网部署时必须通过反向代理、访问控制、TLS、请求限流和审计策略保护模型接口。

## 10. 版本记录

| 版本 | 日期 | 状态 | 说明 |
|---|---|---|---|
| `0.1.0-mock` | 2026-12-08 | 联调可用 | 冻结 v1 契约；确定性 Mock；无真实诊断能力 |
| `v2` | 2026-12-14 | 已接入 | BreakHis ResNet50 Baseline；图片级 Accuracy 83.77%；不是 Prism2 |
