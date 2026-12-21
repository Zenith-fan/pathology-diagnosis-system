# 训练准备与硬件说明

## 1. 当前阶段能做什么

Phase 3 的模型权重仍受 Hugging Face 门控授权限制。在权重获批前，可以完成以下工作：

- BreakHis 数据集验收与患者隔离检查；
- 训练配置加载；
- 数据集 manifest；
- DataLoader 和类别平衡策略；
- 图像级、患者级指标和患者级 bootstrap 置信区间；
- 本地/远端训练环境检查。

本阶段**没有**加入真实 `train.py`。原因是还没有获得 Prism2 官方权重、模型代码和论文要求的预处理细节。不能虚构模型结构、输入尺寸或准确率。

## 2. 当前开发机硬件结论

本机确认信息：

| 项目 | 当前值 |
|---|---|
| CPU | AMD Ryzen 7 8845H |
| 逻辑处理器 | 16 |
| 内存 | 约 27.8 GB |
| GPU | AMD Radeon 780M Graphics（集成显卡，共享系统内存） |
| PyTorch | 尚未安装 |
| CUDA | 不可用 |

结论：

- 可以作为数据验收、配置测试、评估脚本开发、CPU 小批量冒烟环境；
- **不建议在本机完成 Prism2 基础模型的完整微调**；
- AMD Radeon 780M 不是 NVIDIA CUDA GPU，Windows 下也没有可直接依赖的官方 PyTorch CUDA 路径；
- `torch-directml` 只能作为实验性选项，不应作为可复现训练基线；
- 正式训练建议使用远端 Linux + NVIDIA CUDA GPU，或经确认支持的 ROCm 环境；
- 具体需要多少显存，要等取得 Prism2 代码、输入分辨率和微调策略后才能确定，不能现在猜。

## 3. 环境检查

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service"
.\.venv\Scripts\python.exe scripts\check_training_environment.py
```

输出是 JSON，包含 CPU、内存、显卡、磁盘、PyTorch/CUDA/ROCm 状态和推荐结论。

## 4. 安装训练依赖

建议使用单独的虚拟环境，避免把 PyTorch 等重依赖装进当前轻量推理环境。

### 4.1 本机 CPU 冒烟环境

```powershell
cd "D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service"
python -m venv .venv-train
.\.venv-train\Scripts\python.exe -m pip install --upgrade pip
.\.venv-train\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.\.venv-train\Scripts\python.exe -m pip install -r requirements-train.txt
```

### 4.2 远端 NVIDIA GPU

必须在目标 GPU 机器上使用 PyTorch 官方安装选择器，安装与 CUDA 驱动匹配的 `torch` 和 `torchvision` wheel，再安装：

```powershell
python -m pip install -r requirements-train.txt
```

不要把本机的 CPU wheel 直接复制到 GPU 机器。

### 4.3 AMD GPU

- Windows + Radeon 780M：默认按 CPU 冒烟环境处理；
- Linux + 受支持的 AMD 独立 GPU：使用与 ROCm 版本匹配的官方 PyTorch wheel；
- 不要在未验证兼容性的情况下把 `torch-directml` 作为正式训练依赖提交。

## 5. 数据集路径

数据集保持在仓库外部，不复制进 `model-service/data/`：

```powershell
$env:BREAKHIS_DATA_ROOT = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2"
```

配置模板通过 `${BREAKHIS_DATA_ROOT}` 展开路径。提交到 Git 的 YAML 不包含本机绝对路径。

## 6. 运行数据清单和 DataLoader 冒烟测试

验证数据：

```powershell
.\.venv\Scripts\python.exe scripts\validate_dataset.py
```

生成训练 manifest：

```powershell
$env:BREAKHIS_DATA_ROOT = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2"
.\.venv\Scripts\python.exe -m training.manifest --config configs\training.example.yaml --json-out artifacts\dataset_manifest.json
```

安装训练依赖后，验证 DataLoader：

```powershell
.\.venv-train\Scripts\python.exe -m training.dataset --config configs\training.example.yaml --split train
```

成功时应输出一个 batch 的 `[N, 3, image_size, image_size]` 张量形状和患者 ID。

## 7. 评估预测结果

未来真实模型输出应生成如下 CSV：

```csv
path,patient_id,label,positive_probability
train/benign/example.png,10001,0,0.18
train/malignant/example.png,10002,1,0.82
```

运行评估：

```powershell
.\.venv\Scripts\python.exe -m training.evaluate `
  --predictions artifacts\predictions.csv `
  --output artifacts\evaluation.json `
  --threshold 0.5 `
  --bootstrap-samples 2000
```

报告同时包含：

- 图片级指标；
- 患者级指标（同一患者概率取平均后再判定）；
- 患者级 95% bootstrap 区间；
- 混淆矩阵计数；
- 小样本和不平衡数据警告。

test 集只有 11 位患者，任何指标都必须同时报告样本量和置信区间，不能只报单一准确率。

## 8. 当前明确未完成的事项

- 未下载 Prism2 权重；
- 未接入真实 Prism2 模型代码；
- 未实现 `train.py`；
- 未确定最终输入尺寸、归一化和微调层；
- 未产生新的准确率、敏感度、特异度或 AUROC；
- 旧基础模型的 83.3% 不能写成 Prism2 的结果。

当 Hugging Face 授权通过并取得模型代码后，下一步才是：

1. 检查模型许可和预处理要求；
2. 固定输入尺寸、归一化和微调策略；
3. 实现 Prism2 Adapter；
4. 进行小 batch 前向/反向冒烟测试；
5. 在远端 GPU 上训练；
6. 用独立 test 集生成带置信区间的最终指标。
