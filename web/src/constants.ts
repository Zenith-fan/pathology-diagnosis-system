// 枚举与状态机的唯一真源在 shared/src/domain(前后端共享),此处再导出保持既有引用稳定
export {
  STATUSES,
  SPECIMEN_TYPES,
  DIAGNOSIS_CATEGORIES,
  SELF_REGISTER_ROLES,
  VISIT_TYPES,
  AGE_UNITS,
  TRANSITIONS,
  allowedActions,
  canEditReport,
  AI_IMAGE_MODEL_TASK,
  AI_IMAGE_MODEL_SCOPE,
  isBreastHistologyCase,
} from '@shared/domain';

import type { Action, DiagnosisCategory, Role, SpecimenType, Status } from '@shared/domain';

export const STATUS_COLOR: Record<Status, string> = {
  待取材: 'gold',
  待制片: 'cyan',
  待初诊: 'geekblue',
  待审核: 'orange',
  已签发: 'green',
  已作废: 'default',
};

export const CATEGORY_COLOR: Record<DiagnosisCategory, string> = {
  恶性: 'red',
  良性: 'green',
  交界性: 'orange',
  炎症: 'blue',
  其他: 'default',
};

/** 标本类型 → 图表固定分类色（不随筛选重着色） */
export const SPECIMEN_COLOR: Record<SpecimenType, string> = {
  常规石蜡: '#2f7d5c',
  冰冻切片: '#5aa88a',
  细胞学: '#c9a227',
  免疫组化: '#8fb573',
};

export const ACTION_LABEL: Record<Action, string> = {
  sample: '完成取材',
  prepare: '完成制片',
  'submit-diagnosis': '提交初诊',
  approve: '审核签发',
  reject: '退回初检',
  void: '作废',
};

export const ACTION_DANGER: Action[] = ['reject', 'void'];

/** 事件类型 → 时间线颜色（病例详情/个人中心共用） */
export const EVENT_COLOR: Record<string, string> = {
  register: 'blue',
  sample: 'cyan',
  prepare: 'geekblue',
  'submit-diagnosis': 'purple',
  'report-save': 'gray',
  approve: 'green',
  reject: 'red',
  void: 'red',
};

/** 角色 → 标签色（顶栏/个人中心共用） */
export const ROLE_COLOR: Record<string, string> = {
  技师: 'cyan',
  初检医师: 'geekblue',
  审核医师: 'orange',
  管理员: 'purple',
};

export const EVENT_LABEL: Record<string, string> = {
  register: '登记送检',
  sample: '取材',
  prepare: '制片',
  'submit-diagnosis': '提交初诊',
  approve: '审核签发',
  reject: '退回',
  void: '作废',
  'report-save': '保存报告草稿',
};

/** 角色对应的待办状态（工作台"我的待办"） */
export const ROLE_PENDING: Record<Role, Status[]> = {
  技师: ['待取材', '待制片'],
  初检医师: ['待初诊'],
  审核医师: ['待审核'],
  管理员: ['待取材', '待制片', '待初诊', '待审核'],
};

export function ageText(age: number, unit: string): string {
  return `${age}${unit}`;
}

/* ---------------- 报告模板库(按部位/标本类型分类,一键插入) ---------------- */

export interface ReportTemplate {
  key: string;
  name: string;
  category: string; // 部位/场景分类
  gross: string; // 肉眼所见模板
  micro: string; // 镜下所见模板
}

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    key: 'gi-biopsy',
    name: '胃肠镜活检',
    category: '消化系统',
    gross: '送检黏膜组织X块，小米粒大至黄豆大，灰白色，质软，全部取材。',
    micro: '黏膜组织X块，可见黏膜层结构，固有腺体数量及形态（增生/萎缩/肠化等），间质炎症细胞浸润程度，未见异型增生/可见低级别上皮内瘤变。',
  },
  {
    key: 'colon-polyp',
    name: '肠息肉(内镜切除)',
    category: '消化系统',
    gross: '送检黏膜组织1块，大小X×X×X cm，表面见息肉样隆起，蒂部切缘标记，切面灰黄质软，全取。',
    micro: '息肉呈管状腺瘤结构，腺体排列（拥挤/规则），细胞异型程度，间质情况，基底切缘（阴性/累及）。',
  },
  {
    key: 'thyroid',
    name: '甲状腺结节',
    category: '内分泌',
    gross: '结节1个，体积X×X×X cm，切面（灰白/灰褐/胶样）实性、质中，边界（清楚/不清），包膜（完整/不完整），有无出血囊性变。',
    micro: '肿瘤由（滤泡/乳头状）结构组成，细胞异型程度，核特征（毛玻璃核/核沟/核内包涵体），包膜及脉管侵犯情况，周围甲状腺组织背景病变。',
  },
  {
    key: 'breast',
    name: '乳腺肿物',
    category: '甲乳外科',
    gross: '灰黄灰红色组织1块，体积X×X×X cm，切面见一（灰白/灰黄）色结节，大小X×X×X cm，边界（清/不清），质（硬/韧），有无皮肤乳头改变。',
    micro: '肿瘤细胞排列成（腺管/巢团/小叶）状，浸润性生长，细胞异型程度，核分裂象，间质反应，脉管内癌栓，周围乳腺组织伴随病变，切缘情况。',
  },
  {
    key: 'skin',
    name: '皮肤肿物',
    category: '皮肤',
    gross: '梭形皮肤组织1块，面积X×X cm，中央见（隆起/凹陷）区X cm，表皮（完整/破溃），切面灰白质（硬/软），基底切缘标记。',
    micro: '表皮及真皮层结构，肿瘤细胞起源（表皮/附件/黑色素细胞），排列方式，细胞异型，浸润深度，切缘及基底情况。',
  },
  {
    key: 'tct',
    name: '宫颈TCT细胞学',
    category: '妇科细胞学',
    gross: '液基制片1张，细胞量满意，有颈管细胞及化生细胞。',
    micro: '细胞学形态描述：上皮细胞（正常/萎缩/反应性改变），未见上皮内病变或恶性细胞（NILM）/可见异常腺细胞/鳞状上皮内病变分级。',
  },
  {
    key: 'lymph-node',
    name: '淋巴结活检',
    category: '血液系统',
    gross: '结节状组织1枚，体积X×X×X cm，包膜（完整/不完整），切面（灰白均质/结节状），质（嫩/硬）。',
    micro: '淋巴结结构（保存/部分破坏/完全破坏），细胞形态及免疫表型描述，坏死及核分裂情况，建议结合免疫组化。',
  },
  {
    key: 'ihc-report',
    name: '免疫组化结果',
    category: '免疫组化',
    gross: '白蜡块X块（对应原病理号XXXX），行免疫组化染色。',
    micro: '免疫组化结果：抗体1（+，约X%，强度，定位）；抗体2（-）；……',
  },
]
