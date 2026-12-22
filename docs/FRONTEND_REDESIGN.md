# 前端改版说明：从报告管理到病理图像智能诊断系统

状态：已完成。改版保留原有业务接口、状态机与权限模型，仅重构信息架构与视觉表达。

## 1. 设计参考与取舍

视觉参考 [PathoWish 演示站](https://www.pathowish.cn/wish-demo/#introduction) 的整体气质：

- 浅薄荷 / 米白背景，深绿正文与强调色；
- 大字号中文标题 + 英文小标签（eyebrow）；
- 16–24px 圆角卡片、细边框、克制阴影；
- 数据以“大数字 + 细条形 + 环形图”呈现；
- 沉浸式切片图像 + 浮层标签，而不是传统后台密集表单。

未复制其品牌、文案或 WSI 多模态能力。当前系统真实能力是：

- 病例全流程（登记 / 取材 / 制片 / 初诊 / 审核 / 签发）；
- 基于 `model-service` 的单张 H&E 图像良恶性二分类；
- 模型结果入库、医师复核、报告与打印。

因此首页的“同一切片，多重洞察”定位为**单图模型洞察 + 工作台入口**，不宣称分割、虚拟染色或 WSI 能力；演示样本明确标注为程序生成示意图。

## 2. 设计系统

全部 token 与组件样式集中在 `web/src/styles/global.css`：

| Token | 值 | 用途 |
|---|---|---|
| `--bg` | `#f3f8f1` | 页面底色 |
| `--ink` | `#153a2a` | 主文字 |
| `--muted` | `#6b8577` | 次要文字 |
| `--green` | `#2f7d5c` | 主色 / 按钮 / 链接 |
| `--green-deep` | `#1d5b42` | 标题强调 / 数字 |
| `--green-soft` | `#dcefe1` | 选中态 / 浅底 |
| `--lime` | `#b7d36b` | 切片扫描线 / 点缀 |
| `--line` | `#d9e8dc` | 边框 |
| `--radius` | `20px` | 大卡片圆角 |

Ant Design 通过 `main.tsx` 的 `ConfigProvider` 注入 `colorPrimary / colorText / borderRadius / fontFamily`，并用 CSS 覆写表格、卡片、输入框、分页等细节，避免逐页写死。

## 3. 页面结构

### 顶部导航（AppLayout）

- 品牌：`BrandMark`（六边形切片 + 细胞核）+ `PATHO VISION`；
- 导航：首页 / 智能诊断 / 病例档案 / 数据洞察 / 患者库 / 用户管理（管理员）；
- 右侧：模型服务状态（`/api/ai-image/status`，60s 轮询）、站内通知、用户菜单；
- ≤1000px 切换为 Drawer 导航，≤720px 隐藏用户名只保留头像。

### 首页（`/`）

1. Hero：品牌主张 + 两个 CTA + 演示切片扫描动效；
2. 统计带：年度病例 / 本月登记 / 已签发 / 在办；
3. 数据基础：标本类型卡片 + 病例状态条形 + 诊断分类环形图（ECharts）；
4. 智能诊断：三张演示切片切换 + 能力说明 + 工作台入口；
5. 最近 AI 分析：真实调用 `/api/ai-image/recent`，显示缩略图、良恶性、置信度、病例号；
6. 工作流四步；
7. 报告归档：深绿底 + 纸质报告预览，明确标注示例与医师复核；
8. 最近流转病例卡片。

### 诊断工作台（`/diagnosis`）

- 顶部 `PageHero` 说明能力边界；
- 病例选择器（最多 100 例在办病例），选中后写回 `?caseId=`；
- 复用 `AiImageDiagnosisPanel`：上传 / 压缩 / 推理 / 历史 / 复核；
- 无病例时引导登记送检。

### 其他页面

- 登录页改为左右分屏：左侧品牌与切片图，右侧登录卡片；
- 病例档案、数据洞察、患者库、用户管理、个人中心统一 `PageHero`；
- 打印页保持 A5 独立样式，不受应用主题影响；
- 保留 `/workbench` 旧工作台路由，便于按角色查看待办。

## 4. 新增 / 调整的接口

- `GET /api/ai-image/recent?limit=6`：全库最近 AI 分析，返回结果 DTO + `pathology_no` / `patient_name`，供首页使用；
- 其余接口保持不变。

## 5. 验证

- `npm --prefix web run typecheck`：通过；
- `npm run build`：通过（Vite 产物）；
- 浏览器（Chrome headless，1440×1000 与 390×844）：首页、诊断工作台（含一次真实上传推理）、病例档案、数据洞察、登录页、移动端 Drawer 均无控制台错误；
- 后端 `npm --prefix server test`：41 个测试通过（含 AI 图像契约、权限、复核、最近分析）。

截图见 `docs/screenshots/`：`home.png`、`home-report.png`、`diagnosis.png`、`login.png`、`cases.png`、`stats.png`、`mobile-home.png`、`mobile-nav.png`。
