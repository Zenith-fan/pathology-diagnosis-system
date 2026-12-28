import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './index';
import { hashPassword } from '../utils/password';
import { fmtDateTime } from '../utils/datetime';
import type { Role, SpecimenType, Status } from '../domain/enums';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_IMAGE_DIR = path.join(__dirname, 'demo-images');

/** 读演示图 → dataURL；文件缺失时跳过（npx tsx server/scripts/genDemoImages.ts 可再生成） */
function demoImage(name: string): string | null {
  const file = path.join(DEMO_IMAGE_DIR, name);
  if (!fs.existsSync(file)) return null;
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
}

function imagesOf(names?: string[]): string {
  if (!names) return '[]';
  return JSON.stringify(names.map(demoImage).filter((v): v is string => v != null));
}

/* ---------------------------------------------------------------- 演示数据定义 */

const USERS: Array<{ username: string; name: string; role: Role }> = [
  { username: 'tech1', name: '王技师', role: '技师' },
  { username: 'patho1', name: '陈初检', role: '初检医师' },
  { username: 'patho2', name: '林审核', role: '审核医师' },
  { username: 'admin', name: '管理员', role: '管理员' },
];

interface SeedPatient {
  name: string;
  gender: '男' | '女';
  age: number;
  age_unit?: string;
}

const PATIENTS: SeedPatient[] = [
  { name: '张伟', gender: '男', age: 58 },
  { name: '李秀兰', gender: '女', age: 46 },
  { name: '王建国', gender: '男', age: 63 },
  { name: '陈静', gender: '女', age: 39 },
  { name: '刘洋', gender: '男', age: 52 },
  { name: '杨桂芳', gender: '女', age: 71 },
  { name: '赵敏', gender: '女', age: 44 },
  { name: '孙德海', gender: '男', age: 67 },
  { name: '周丽华', gender: '女', age: 55 },
  { name: '吴强', gender: '男', age: 48 },
  { name: '郑淑珍', gender: '女', age: 62 },
  { name: '冯建军', gender: '男', age: 36 },
  { name: '蒋玉梅', gender: '女', age: 29 },
  { name: '韩立冬', gender: '男', age: 75 },
  { name: '曹慧英', gender: '女', age: 58 },
  { name: '谢志强', gender: '男', age: 41 },
  { name: '邹雪梅', gender: '女', age: 33 },
  { name: '石永刚', gender: '男', age: 60 },
  { name: '廖春燕', gender: '女', age: 50 },
  { name: '金海涛', gender: '男', age: 5 },
  { name: '唐梓萱', gender: '女', age: 8, age_unit: '月' },
  { name: '贺天佑', gender: '男', age: 69 },
  { name: '龚雪琴', gender: '女', age: 57 },
];

interface SeedReport {
  gross?: string;
  micro?: string;
  diagnosis?: string;
  remarks?: string;
  category?: string;
  /** 报告配图(文件名,对应 src/db/demo-images/) */
  images?: { gross?: string[]; micro?: string[] };
}

interface SeedCase {
  patient: number; // PATIENTS 下标（1 起）
  visit: '住院' | '门诊';
  visitNo: string;
  dept: string;
  doctor: string;
  type: SpecimenType;
  site: string;
  count: number;
  clinical: string;
  status: Status;
  received: string;
  report?: SeedReport;
  /** 审核退回重报（事件链含 submit→reject→submit），当前状态为待审核 */
  rejectRemark?: string;
  /** 待初诊且已有部分草稿（gross/micro 已填、诊断未填，含 report-save 事件） */
  draft?: boolean;
  voidRemark?: string;
}

/** 25 例：已签发6 / 已作废2 / 待审核4 / 待初诊5 / 待制片4 / 待取材4，四种标本类型全覆盖，登记时间铺满 2026 年 1–8 月 */
const CASES: SeedCase[] = [
  // ---- 已签发 6 例（1–5 月，诊断分类覆盖全部五类）----
  {
    patient: 1, visit: '住院', visitNo: 'Z20260001', dept: '胃肠外科', doctor: '刘志远',
    type: '常规石蜡', site: '胃窦小弯侧', count: 3, clinical: '胃占位病变',
    status: '已签发', received: '2026-01-06 09:15',
    report: {
      gross: '灰红色组织3块，体积0.8cm×0.6cm×0.3cm至1.2cm×1.0cm×0.4cm，质软，全部取材。',
      micro: '胃黏膜慢性炎症，固有腺体减少伴肠上皮化生，局部腺体轻度异型增生，未见恶性肿瘤证据。',
      diagnosis: '(胃窦)慢性萎缩性胃炎伴肠上皮化生，局部腺体轻度异型增生，建议治疗后随访复查。',
      category: '良性',
      images: { micro: ['hist-gastritis.png'] },
    },
  },
  {
    patient: 2, visit: '住院', visitNo: 'Z20260002', dept: '甲乳外科', doctor: '周建华',
    type: '常规石蜡', site: '左乳肿物', count: 1, clinical: '左乳占位',
    status: '已签发', received: '2026-01-13 10:40',
    report: {
      gross: '灰黄灰红色组织1块，体积3.0cm×2.5cm×2.0cm，切面见一灰白色结节，大小2.5cm×2.0cm×1.8cm，边界不清，质硬。',
      micro: '癌细胞排列成不规则腺管及巢团状，浸润性生长，细胞异型明显，核分裂象易见，间质纤维组织增生；未见明确脉管内癌栓，周边乳腺组织见导管内癌成分。',
      diagnosis: '(左乳)浸润性导管癌Ⅱ级，肿物大小2.5cm×2.0cm×1.8cm，未见明确脉管内癌栓。建议行免疫组化ER、PR、HER2检测（见病理号2026-00010）。',
      category: '恶性',
      images: { gross: ['gross-breast.png'], micro: ['hist-breast-idc.png'] },
    },
  },
  {
    patient: 3, visit: '门诊', visitNo: 'M20260001', dept: '泌尿外科', doctor: '高铁军',
    type: '常规石蜡', site: '前列腺穿刺组织', count: 12, clinical: 'PSA升高',
    status: '已签发', received: '2026-02-09 14:20',
    report: {
      gross: '灰白色条索状穿刺组织12条，长0.8～1.5cm，直径约0.1cm，全部取材。',
      micro: '4条穿刺组织中见肿瘤性腺体，排列拥挤、结构紊乱，细胞核增大、核仁明显，可见筛状结构，符合前列腺腺癌。',
      diagnosis: '(前列腺)穿刺组织12条，其中4条见前列腺腺癌，Gleason评分3+4=7分（ISUP分级分组2）。',
      category: '恶性',
      images: { micro: ['hist-prostate-adeno.png'] },
    },
  },
  {
    patient: 6, visit: '住院', visitNo: 'Z20260003', dept: '妇科', doctor: '林晓芳',
    type: '常规石蜡', site: '右卵巢肿物', count: 1, clinical: '右附件占位',
    status: '已签发', received: '2026-02-25 11:05',
    report: {
      gross: '囊实性肿物1个，体积9cm×7cm×5cm，切面多房囊性，囊内壁见乳头状突起，囊内容物为淡黄色清亮液体，实性区质脆。',
      micro: '肿瘤呈乳头状生长，上皮细胞层次增多，核轻-中度异型，可见核分裂象；局灶间质微浸润（直径<3mm），未累及卵巢表面及输卵管伞端。',
      diagnosis: '(右卵巢)浆液性交界性肿瘤，局灶伴微浸润，未累及卵巢表面。',
      category: '交界性',
      images: { gross: ['gross-ovary.png'], micro: ['hist-ovary-borderline.png'] },
    },
  },
  {
    patient: 8, visit: '门诊', visitNo: 'M20260002', dept: '呼吸内科', doctor: '马国栋',
    type: '细胞学', site: '痰液', count: 1, clinical: '咳嗽查因',
    status: '已签发', received: '2026-03-10 09:50',
    report: {
      gross: '痰液标本1份，灰白色黏稠，量约3ml。',
      micro: '涂片见较多中性粒细胞、巨噬细胞及纤毛柱状上皮细胞，细胞未见异型，未见恶性肿瘤细胞。',
      diagnosis: '痰液细胞学检查：见炎症细胞及良性上皮细胞，未见恶性肿瘤细胞。',
      category: '炎症',
    },
  },
  {
    patient: 17, visit: '住院', visitNo: 'Z20260004', dept: '妇科', doctor: '林晓芳',
    type: '常规石蜡', site: '宫腔内膜组织', count: 1, clinical: '子宫异常出血',
    status: '已签发', received: '2026-04-02 10:10',
    report: {
      gross: '灰红色碎组织1堆，总体积2.5cm×2.0cm×1.0cm，质软。',
      micro: '子宫内膜腺体呈分泌期改变，间质致密，未见胎盘绒毛、滋养叶细胞及恶性肿瘤证据。',
      diagnosis: '(宫腔)子宫内膜呈分泌期改变，未见绒毛及恶性肿瘤。',
      remarks: '请结合临床月经史及血HCG结果综合判断。',
      category: '其他',
    },
  },
  // ---- 已作废 2 例 ----
  {
    patient: 12, visit: '门诊', visitNo: 'M20260003', dept: '皮肤科', doctor: '钱伟东',
    type: '常规石蜡', site: '左背部皮肤肿物', count: 1, clinical: '皮肤肿物',
    status: '已作废', received: '2026-03-24 15:30',
    voidRemark: '标本与申请单信息不符，临床撤回后重新送检。',
  },
  {
    patient: 18, visit: '门诊', visitNo: 'M20260004', dept: '骨科', doctor: '田丰',
    type: '常规石蜡', site: '右膝滑膜组织', count: 1, clinical: '右膝关节肿物',
    status: '已作废', received: '2026-04-20 16:45',
    voidRemark: '临床诊断信息有误，撤回重新申请。',
  },
  // ---- 待审核 4 例 ----
  {
    patient: 4, visit: '住院', visitNo: 'Z20260005', dept: '甲乳外科', doctor: '周建华',
    type: '常规石蜡', site: '左甲状腺结节', count: 1, clinical: '左甲状腺结节',
    status: '待审核', received: '2026-05-18 09:30',
    report: {
      gross: '结节1个，体积1.5cm×1.2cm×1.0cm，切面灰红实性、质中，边界清楚，包膜完整。',
      micro: '肿瘤由大小较一致的滤泡构成，细胞轻度异型，未见包膜及脉管侵犯。',
      diagnosis: '(左甲状腺)滤泡性腺瘤，包膜完整。',
      category: '良性',
    },
  },
  {
    patient: 2, visit: '住院', visitNo: 'Z20260006', dept: '甲乳外科', doctor: '周建华',
    type: '免疫组化', site: '左乳癌组织（原病理号2026-00002）', count: 1, clinical: '浸润性导管癌术后',
    status: '待审核', received: '2026-06-03 14:00',
    report: {
      gross: '白蜡块1块（对应原病理号2026-00002），行免疫组化染色。',
      micro: 'ER（+，约80%强阳性），PR（+，约60%中等阳性），HER2（1+），Ki-67（约20%阳性）。',
      diagnosis: '（对应原病理号2026-00002）浸润性导管癌免疫组化结果：ER阳性、PR阳性、HER2阴性（1+），Ki-67增殖指数约20%。',
      remarks: '内分泌治疗评估请结合临床。',
      category: '恶性',
    },
  },
  {
    patient: 10, visit: '门诊', visitNo: 'M20260006', dept: '消化内科', doctor: '杜文斌',
    type: '常规石蜡', site: '乙状结肠息肉', count: 1, clinical: '肠息肉',
    status: '待审核', received: '2026-06-28 15:10',
    report: {
      gross: '灰红色组织1块，体积1.0cm×0.8cm×0.5cm，表面光滑，切面灰白质软。',
      micro: '息肉呈管状腺瘤结构，腺体排列拥挤，伴低级别上皮内瘤变，间质水肿，基底切缘未见病变累及。',
      diagnosis: '(乙状结肠)管状腺瘤伴低级别上皮内瘤变，基底切缘阴性。',
      category: '良性',
      images: { micro: ['hist-colon-adenoma.png'] },
    },
  },
  {
    patient: 7, visit: '住院', visitNo: 'Z20260007', dept: '甲乳外科', doctor: '周建华',
    type: '冰冻切片', site: '右甲状腺结节', count: 1, clinical: '右甲状腺结节',
    status: '待审核', received: '2026-07-06 11:20',
    rejectRemark: '诊断表述请补充冰冻切片局限性说明及后续石蜡对照安排。',
    report: {
      gross: '结节1个，体积2.0cm×1.5cm×1.5cm，切面灰褐实性、质中，边界清楚，包膜完整。',
      micro: '肿瘤由滤泡状结构组成，细胞轻度异型，冰冻切片未见肯定包膜及脉管侵犯。',
      diagnosis: '(右甲状腺)滤泡性肿瘤，冰冻切片倾向滤泡性腺瘤；冰冻切片取材有限，最终诊断待石蜡切片广泛取材评估包膜及脉管情况后确定。',
      remarks: '本报告为冰冻切片初步诊断，以石蜡切片最终报告为准。',
      category: '其他',
      images: { micro: ['hist-thyroid-follicular.png'] },
    },
  },
  // ---- 待初诊 5 例 ----
  {
    patient: 9, visit: '门诊', visitNo: 'M20260005', dept: '妇科', doctor: '沈丽',
    type: '细胞学', site: '宫颈TCT', count: 1, clinical: '宫颈炎复查',
    status: '待初诊', received: '2026-06-15 10:20',
  },
  {
    patient: 11, visit: '住院', visitNo: 'Z20260008', dept: '肝胆外科', doctor: '罗向明',
    type: '常规石蜡', site: '胆囊', count: 1, clinical: '胆囊结石',
    status: '待初诊', received: '2026-07-14 09:40',
  },
  {
    patient: 14, visit: '住院', visitNo: 'Z20260009', dept: '胸外科', doctor: '秦洪',
    type: '常规石蜡', site: '右肺上叶', count: 1, clinical: '肺占位',
    status: '待初诊', received: '2026-07-22 16:05',
  },
  {
    patient: 16, visit: '门诊', visitNo: 'M20260008', dept: '血液科', doctor: '方媛',
    type: '常规石蜡', site: '左颈淋巴结', count: 1, clinical: '淋巴结肿大',
    status: '待初诊', received: '2026-08-03 09:25',
    draft: true,
    report: {
      gross: '灰白色结节状组织1个，体积2.2cm×1.5cm×1.0cm，切面灰白均质、质嫩，似有包膜。',
      micro: '淋巴结结构部分破坏，见弥漫浸润的中等大小异型淋巴细胞样细胞，核分裂象易见。',
      images: { micro: ['hist-lymphoma.png'] },
    },
  },
  {
    patient: 21, visit: '住院', visitNo: 'Z20260010', dept: '儿科', doctor: '许静怡',
    type: '常规石蜡', site: '右颈部肿物', count: 1, clinical: '婴儿颈部肿物',
    status: '待初诊', received: '2026-08-06 14:35',
    draft: true,
    report: { gross: '灰黄色结节1个，直径0.8cm，切面灰黄、质中，边界清楚。' },
  },
  // ---- 待制片 4 例 ----
  {
    patient: 15, visit: '门诊', visitNo: 'M20260007', dept: '血液科', doctor: '方媛',
    type: '细胞学', site: '左颈淋巴结细针', count: 1, clinical: '淋巴结肿大',
    status: '待制片', received: '2026-07-29 10:55',
  },
  {
    patient: 20, visit: '住院', visitNo: 'Z20260011', dept: '儿科', doctor: '许静怡',
    type: '常规石蜡', site: '阑尾', count: 1, clinical: '急性阑尾炎',
    status: '待制片', received: '2026-08-10 10:30',
  },
  {
    patient: 5, visit: '门诊', visitNo: 'M20260009', dept: '泌尿外科', doctor: '高铁军',
    type: '常规石蜡', site: '左肾囊肿壁', count: 1, clinical: '肾囊肿',
    status: '待制片', received: '2026-08-12 11:45',
  },
  {
    patient: 13, visit: '住院', visitNo: 'Z20260012', dept: '甲乳外科', doctor: '周建华',
    type: '免疫组化', site: '右腋窝淋巴结（外院病理号2025-08871）', count: 1, clinical: '乳腺癌术后复查',
    status: '待制片', received: '2026-08-14 15:20',
  },
  // ---- 待取材 4 例 ----
  {
    patient: 19, visit: '门诊', visitNo: 'M20260010', dept: '呼吸内科', doctor: '马国栋',
    type: '细胞学', site: '胸水', count: 1, clinical: '胸腔积液',
    status: '待取材', received: '2026-08-16 09:50',
  },
  {
    patient: 1, visit: '门诊', visitNo: 'M20260011', dept: '消化内科', doctor: '杜文斌',
    type: '常规石蜡', site: '胃窦息肉', count: 2, clinical: '胃息肉复查',
    status: '待取材', received: '2026-08-17 10:15',
  },
  {
    patient: 22, visit: '住院', visitNo: 'Z20260013', dept: '甲乳外科', doctor: '周建华',
    type: '冰冻切片', site: '左甲状腺肿物', count: 1, clinical: '左甲状腺占位',
    status: '待取材', received: '2026-08-19 11:30',
  },
  {
    patient: 23, visit: '门诊', visitNo: 'M20260012', dept: '妇科', doctor: '沈丽',
    type: '细胞学', site: '宫颈TCT', count: 1, clinical: '宫颈病变筛查',
    status: '待取材', received: '2026-08-20 08:40',
  },
];

/**
 * 乳腺 AI 演示病例：取材部位为乳腺且为常规石蜡/冰冻切片，均处于未签发状态，
 * 可直接在「智能诊断」中上传 H&E 图像做 AI 分析；以 visit_no 作为幂等键，
 * 由 ensureAiDemoCases() 在老库上补充写入。
 */
const AI_DEMO_CASES: SeedCase[] = [
  {
    patient: 7, visit: '住院', visitNo: 'Z2026AI01', dept: '甲乳外科', doctor: '周建华',
    type: '常规石蜡', site: '右乳外上象限肿块', count: 2, clinical: '右乳占位（BI-RADS 4B）',
    status: '待初诊', received: '2026-08-21 09:40',
  },
  {
    patient: 13, visit: '门诊', visitNo: 'M2026AI01', dept: '甲乳外科', doctor: '周建华',
    type: '常规石蜡', site: '左乳穿刺组织', count: 4, clinical: '左乳结节（BI-RADS 4A）',
    status: '待初诊', received: '2026-08-21 10:25',
  },
  {
    patient: 15, visit: '住院', visitNo: 'Z2026AI02', dept: '甲乳外科', doctor: '周建华',
    type: '冰冻切片', site: '右乳肿物（术中冰冻）', count: 1, clinical: '右乳占位',
    status: '待初诊', received: '2026-08-22 11:10',
  },
  {
    patient: 23, visit: '门诊', visitNo: 'M2026AI02', dept: '甲乳外科', doctor: '周建华',
    type: '常规石蜡', site: '左乳晕后方结节', count: 1, clinical: '左乳结节（BI-RADS 3）',
    status: '待审核', received: '2026-08-22 15:30',
    report: {
      gross: '灰白色结节1个，体积1.8cm×1.5cm×1.2cm，切面灰白、实性、质韧，边界清楚，有包膜。',
      micro: '肿瘤由增生的腺体和间质组成，腺体受挤压呈裂隙状，间质纤维组织增生，细胞无异型，核分裂象少见，边缘有完整纤维性包膜。',
      diagnosis: '(左乳)纤维腺瘤，肿物大小1.8cm×1.5cm×1.2cm，建议随访复查。',
      category: '良性',
    },
  },
];

/** 为已有数据库补充乳腺 AI 演示病例（幂等：按 visit_no 判断是否已存在），返回新增例数。 */
export function ensureAiDemoCases(): number {
  const findOperator = db.prepare(
    'SELECT id, name, role FROM users WHERE name = ? OR role = ? ORDER BY (name = ?) DESC, id LIMIT 1',
  );
  const operator = (name: string, role: string): Operator => {
    const row = findOperator.get(name, role, name) as { id: number; name: string; role: string } | undefined;
    if (!row) throw new Error(`缺少${role}账号，无法补充乳腺 AI 演示病例`);
    return { id: row.id, name: row.name, role: row.role };
  };
  const ops: SeedOperators = {
    tech: operator('王技师', '技师'),
    firstDoc: operator('陈初检', '初检医师'),
    reviewer: operator('林审核', '审核医师'),
  };
  const exists = db.prepare('SELECT COUNT(*) AS n FROM cases WHERE visit_no = ?');
  const findPatient = db.prepare('SELECT id FROM patients WHERE name = ? AND gender = ? ORDER BY id LIMIT 1');
  const insertPatient = db.prepare(
    'INSERT INTO patients (name, gender, age, age_unit, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const maxNo = db.prepare(
    'SELECT MAX(CAST(SUBSTR(pathology_no, 6) AS INTEGER)) AS n FROM cases WHERE pathology_no LIKE ?',
  );
  let added = 0;
  db.transaction((): void => {
    for (const spec of AI_DEMO_CASES) {
      if ((exists.get(spec.visitNo) as { n: number }).n > 0) continue;
      const year = spec.received.slice(0, 4);
      const max = (maxNo.get(`${year}-%`) as { n: number | null }).n ?? 0;
      const p = PATIENTS[spec.patient - 1];
      const found = findPatient.get(p.name, p.gender) as { id: number } | undefined;
      const patientId =
        found?.id ?? Number(insertPatient.run(p.name, p.gender, p.age, p.age_unit ?? '岁', fmtDateTime()).lastInsertRowid);
      insertSeedCase(spec, `${year}-${String(max + 1).padStart(5, '0')}`, patientId, ops);
      added += 1;
    }
  })();
  return added;
}

/* ---------------------------------------------------------------- 写入逻辑 */

interface Operator {
  id: number;
  name: string;
  role: string;
}

function shift(base: string, days: number, hours: number, minutes = 0): string {
  const d = new Date(base.replace(' ', 'T'));
  d.setDate(d.getDate() + days);
  d.setHours(d.getHours() + hours, d.getMinutes() + minutes);
  return fmtDateTime(d);
}

interface SeedOperators {
  tech: Operator;
  firstDoc: Operator;
  reviewer: Operator;
}

/** 按种子规格写入一例送检（含报告与事件链）；首次建库与补充演示病例共用。 */
function insertSeedCase(spec: SeedCase, pathologyNo: string, patientId: number, ops: SeedOperators): void {
  const insertCase = db.prepare(
    `INSERT INTO cases (pathology_no, patient_id, visit_type, visit_no, department, submitting_doctor,
       specimen_type, body_site, specimen_count, clinical_diagnosis, status, received_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertReport = db.prepare(
    `INSERT INTO reports (case_id, gross_description, microscopic_description, diagnosis, remarks, diagnosis_category,
       gross_images, micro_images,
       preliminary_by_id, preliminary_by_name, preliminary_at, reviewed_by_id, reviewed_by_name, reviewed_at, issued_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertEvent = db.prepare(
    `INSERT INTO case_events (case_id, action, from_status, to_status, operator_id, operator_name, operator_role, remark, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const { tech, firstDoc, reviewer } = ops;
  const info = insertCase.run(
      pathologyNo,
      patientId,
      spec.visit,
      spec.visitNo,
      spec.dept,
      spec.doctor,
      spec.type,
      spec.site,
      spec.count,
      spec.clinical,
      spec.status,
      spec.received,
      spec.received,
      spec.received,
    );
    const caseId = Number(info.lastInsertRowid);

    // 事件链按最终状态推导；各节点时间用相对偏移模拟真实节奏
    const frozen = spec.type === '冰冻切片';
    const paraffin = spec.type === '常规石蜡';
    const events: Array<[string, string | null, string, Operator, string, string]> = [];
    const ev = (action: string, from: string | null, to: string, op: Operator, remark: string, at: string) =>
      events.push([action, from, to, op, remark, at]);

    ev('register', null, '待取材', tech, '', spec.received);

    const sampleAt = shift(spec.received, 0, 0, frozen ? 15 : 60);
    if (spec.status === '待取材') {
      insertReport.run(caseId, '', '', '', '', null, '[]', '[]', null, '', null, null, '', null, null);
      events.forEach(([a, f, t, op, r, at]) => insertEvent.run(caseId, a, f, t, op.id, op.name, op.role, r, at));
      return;
    }
    ev('sample', '待取材', '待制片', tech, '', sampleAt);

    if (spec.status === '已作废') {
      const voidAt = shift(sampleAt, 2, 0);
      ev('void', '待制片', '已作废', tech, spec.voidRemark ?? '', voidAt);
      insertReport.run(caseId, '', '', '', '', null, '[]', '[]', null, '', null, null, '', null, null);
      events.forEach(([a, f, t, op, r, at]) => insertEvent.run(caseId, a, f, t, op.id, op.name, op.role, r, at));
      db.prepare('UPDATE cases SET updated_at = ? WHERE id = ?').run(voidAt, caseId);
      return;
    }

    const prepAt = shift(sampleAt, paraffin ? 1 : 0, paraffin ? 0 : 2);
    ev('prepare', '待制片', '待初诊', tech, '', prepAt);

    if (spec.status === '待初诊') {
      if (spec.draft) {
        ev('report-save', '待初诊', '待初诊', firstDoc, '', shift(prepAt, 0, 5));
      }
      const r = spec.report;
      insertReport.run(
        caseId,
        r?.gross ?? '',
        r?.micro ?? '',
        '',
        '',
        null,
        imagesOf(r?.images?.gross),
        imagesOf(r?.images?.micro),
        null,
        '',
        null,
        null,
        '',
        null,
        null,
      );
      events.forEach(([a, f, t, op, rm, at]) => insertEvent.run(caseId, a, f, t, op.id, op.name, op.role, rm, at));
      db.prepare('UPDATE cases SET updated_at = ? WHERE id = ?').run(shift(prepAt, 0, 5), caseId);
      return;
    }

    // 待审核 / 已签发：初检已提交（可能含退回重报）
    const submit1At = shift(prepAt, paraffin ? 1 : 0, paraffin ? 0 : 2);
    ev('submit-diagnosis', '待初诊', '待审核', firstDoc, '', submit1At);
    let lastAt = submit1At;
    if (spec.rejectRemark) {
      const rejectAt = shift(submit1At, 0, 2);
      ev('reject', '待审核', '待初诊', reviewer, spec.rejectRemark, rejectAt);
      const submit2At = shift(rejectAt, 1, 0);
      ev('submit-diagnosis', '待初诊', '待审核', firstDoc, '按审核意见修改后重新提交。', submit2At);
      lastAt = submit2At;
    }

    let reviewedAt: string | null = null;
    if (spec.status === '已签发') {
      reviewedAt = shift(lastAt, 0, 4);
      ev('approve', '待审核', '已签发', reviewer, '', reviewedAt);
    }

    const r = spec.report;
    insertReport.run(
      caseId,
      r?.gross ?? '',
      r?.micro ?? '',
      r?.diagnosis ?? '',
      r?.remarks ?? '',
      r?.category ?? null,
      imagesOf(r?.images?.gross),
      imagesOf(r?.images?.micro),
      firstDoc.id,
      firstDoc.name,
      lastAt,
      reviewedAt ? reviewer.id : null,
      reviewedAt ? reviewer.name : '',
      reviewedAt,
      reviewedAt,
    );
    events.forEach(([a, f, t, op, rm, at]) => insertEvent.run(caseId, a, f, t, op.id, op.name, op.role, rm, at));
    db.prepare('UPDATE cases SET updated_at = ? WHERE id = ?').run(reviewedAt ?? lastAt, caseId);
}

export function seed(): void {
  const userCreatedAt = '2026-01-01 08:00:00';
  const insertUser = db.prepare(
    'INSERT INTO users (username, password, name, role, must_change_pw, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  );
  const ids = new Map<string, number>();
  USERS.forEach((u) => {
    // 演示弱口令 123456:标记首登强制改密(must_change_pw=1,登录后弹改密框)
    const info = insertUser.run(u.username, hashPassword('123456'), u.name, u.role, userCreatedAt);
    ids.set(u.name, Number(info.lastInsertRowid));
  });
  const tech: Operator = { id: ids.get('王技师')!, name: '王技师', role: '技师' };
  const firstDoc: Operator = { id: ids.get('陈初检')!, name: '陈初检', role: '初检医师' };
  const reviewer: Operator = { id: ids.get('林审核')!, name: '林审核', role: '审核医师' };

  const insertPatient = db.prepare(
    'INSERT INTO patients (name, gender, age, age_unit, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const patientIds = PATIENTS.map((p) =>
    Number(insertPatient.run(p.name, p.gender, p.age, p.age_unit ?? '岁', userCreatedAt).lastInsertRowid),
  );

  CASES.forEach((spec, i) => {
    insertSeedCase(spec, `2026-${String(i + 1).padStart(5, '0')}`, patientIds[spec.patient - 1], {
      tech,
      firstDoc,
      reviewer,
    });
  });


  console.log(`演示数据已写入：${USERS.length} 个账号、${PATIENTS.length} 名患者、${CASES.length} 例送检。`);
}
