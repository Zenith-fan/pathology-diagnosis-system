import { z } from 'zod';
import { ACTIONS, DIAGNOSIS_CATEGORIES, ROLES, SPECIMEN_TYPES, VISIT_TYPES, AGE_UNITS, GENDERS } from '../domain/enums';

// domain/enums.ts 补充：性别枚举（schema/表单共用）
export const genderEnum = z.enum(GENDERS);

// 密码策略:至少 8 位且同时包含字母与数字
export const passwordPolicy = z
  .string()
  .min(8, '密码至少 8 位')
  .max(64)
  .regex(/[A-Za-z]/, '密码需包含字母')
  .regex(/\d/, '密码需包含数字');

// 手机号/邮箱（登录与联系方式共用）
export const PHONE_REGEX = /^1[3-9]\d{9}$/;
export const EMAIL_REGEX = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;
const phoneOrEmail = z
  .string()
  .trim()
  .refine((v) => PHONE_REGEX.test(v) || EMAIL_REGEX.test(v), '请输入正确的手机号或邮箱');

export const patientInputSchema = z.object({
  name: z.string().trim().min(1, '请填写患者姓名').max(30),
  gender: genderEnum,
  age: z.coerce.number().int('年龄须为整数').min(0, '年龄不能为负').max(150, '年龄超出范围'),
  age_unit: z.enum(AGE_UNITS).optional(),
});

const createCaseBase = z.object({
  patientId: z.coerce.number().int().positive().optional(),
  newPatient: patientInputSchema.optional(),
  visitType: z.enum(VISIT_TYPES),
  visitNo: z.string().trim().min(1, '请填写住院号/门诊号').max(30),
  department: z.string().trim().min(1, '请填写送检科室').max(30),
  submittingDoctor: z.string().trim().min(1, '请填写送检医生').max(30),
  specimenType: z.enum(SPECIMEN_TYPES),
  bodySite: z.string().trim().min(1, '请填写取材部位').max(60),
  specimenCount: z.coerce.number().int().min(1, '标本数量至少为 1').max(200),
  clinicalDiagnosis: z.string().trim().max(200).optional(),
});

export const createCaseSchema = createCaseBase.refine((v) => v.patientId != null || v.newPatient != null, {
  message: '请选择既有患者或填写新患者信息',
});

export const updateCaseSchema = createCaseBase.omit({ patientId: true, newPatient: true });

// 报告图片:新上传的 dataURL,或已落盘的 /api/uploads/<随机名> 路径(文件存储方案)
const imageRef = z
  .string()
  .max(700_000)
  .refine(
    (v) =>
      /^data:image\/(png|jpe?g|gif|webp);base64,/.test(v) ||
      /^\/api\/uploads\/[A-Za-z0-9_-]{8,40}\.(png|jpe?g|gif|webp)$/.test(v),
    '图片格式不正确',
  );

export const reportSchema = z.object({
  grossDescription: z.string().max(4000).optional(),
  microscopicDescription: z.string().max(4000).optional(),
  diagnosis: z.string().max(2000).optional(),
  remarks: z.string().max(1000).optional(),
  diagnosisCategory: z.enum(DIAGNOSIS_CATEGORIES).nullable().optional(),
  grossImages: z.array(imageRef).max(6, '肉眼所见最多 6 张图片').optional(),
  microImages: z.array(imageRef).max(6, '镜下所见最多 6 张图片').optional(),
});

export const transitionSchema = z.object({
  action: z.enum(ACTIONS),
  remark: z.string().trim().max(200).optional().default(''),
  report: reportSchema.optional(),
});

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '工号至少 3 个字符')
    .max(30)
    .regex(/^[A-Za-z0-9_]+$/, '工号仅限字母、数字、下划线'),
  password: passwordPolicy,
  name: z.string().trim().min(1, '请填写姓名').max(30),
  role: z.enum(ROLES, { errorMap: () => ({ message: '角色不合法' }) }),
  phone: z.string().trim().regex(PHONE_REGEX, '手机号格式不正确'),
  email: z.string().trim().regex(EMAIL_REGEX, '邮箱格式不正确').optional(),
});

/** 账密登录：账号 = 工号 / 手机号 / 邮箱 */
export const loginSchema = z.object({
  account: z.string().trim().min(1, '请填写账号'),
  password: z.string().min(1, '请填写密码'),
});

export const sendCodeSchema = z.object({
  account: phoneOrEmail,
  scene: z.enum(['login', 'reset']),
});

export const loginByCodeSchema = z.object({
  account: phoneOrEmail,
  code: z.string().regex(/^\d{6}$/, '验证码为 6 位数字'),
});

export const forgotResetSchema = z.object({
  account: phoneOrEmail,
  code: z.string().regex(/^\d{6}$/, '验证码为 6 位数字'),
  newPassword: passwordPolicy,
});

export const updateMeSchema = z.object({
  name: z.string().trim().min(1, '请填写姓名').max(30),
  gender: genderEnum.nullable().optional(),
  bio: z.string().trim().max(500).optional(),
  avatar: z
    .string()
    .regex(/^data:image\/(png|jpe?g|gif|webp);base64,/, '头像格式不正确')
    .max(700_000, '头像图片过大')
    .nullable()
    .optional(),
  phone: z.string().trim().regex(PHONE_REGEX, '手机号格式不正确').nullable().optional(),
  email: z.string().trim().regex(EMAIL_REGEX, '邮箱格式不正确').nullable().optional(),
});

export const changePasswordSchema = z.object({
  oldPassword: z.string().min(1, '请填写原密码'),
  newPassword: passwordPolicy,
});

/** AI 小助手 */
export const aiChatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1)
    .max(40),
  /** 会话 ID:传入则续写该会话,不传则新建 */
  conversationId: z.coerce.number().int().positive().optional(),
});

export const aiReportDraftSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  section: z.enum(['gross', 'micro']),
  keywords: z.string().trim().min(1, '请填写关键信息').max(200),
  /** 可选：随报告图片一起生成描述（视觉模型），最多 3 张 */
  images: z.array(imageRef).max(3).optional(),
});

/** AI 辅助诊断：根据肉眼/镜下所见生成诊断草稿 */
export const aiDiagnosisDraftSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  grossDescription: z.string().max(4000).optional().default(''),
  microscopicDescription: z.string().max(4000).optional().default(''),
  /** 可选：镜下图片（视觉模型参考） */
  images: z.array(imageRef).max(3).optional(),
});

/** AI 图像辅助诊断：单张 JPEG/PNG dataURL（前端压缩后上传） */
const aiImageRef = z
  .string()
  .min(1, '请选择图片')
  .max(700_000, '图片过大，请压缩后重试')
  .regex(/^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/, '仅支持 JPEG / PNG 图像');

export const aiImageInferenceSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  image: aiImageRef,
});

export const aiImageReviewSchema = z.object({
  status: z.enum(['accepted', 'rejected']),
  remark: z.string().trim().max(200).optional().default(''),
});

export const deleteMeSchema = z.object({
  password: z.string().min(1, '请填写当前密码'),
});
