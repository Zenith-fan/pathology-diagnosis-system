# 配置目录说明

当前 Phase 1-2 的运行时配置以 `model-service/.env` 为准，示例见 `../.env.example`。不要把真实密钥、患者数据或权重路径写入提交到 Git 的配置文件。

本目录预留给后续阶段：

- 真实模型预处理配置
- 推理阈值和标签映射配置
- 训练/验证配置模板
- 不含密钥的部署配置样例

后续加入 YAML/JSON 配置时，应说明“示例配置”与“生产配置”的区别；生产密钥仍通过环境变量或部署平台的 Secret 注入。
## Training example

`training.example.yaml` is a runnable pipeline configuration with deliberately
unverified placeholders for Prism2 image size and normalization. It reads the
external dataset path from `${BREAKHIS_DATA_ROOT}`. Review the authorized Prism2
model code before treating those preprocessing values as final.
