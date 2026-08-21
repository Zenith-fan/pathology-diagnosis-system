import { z } from 'zod';
import { ACTIONS, DIAGNOSIS_CATEGORIES, SPECIMEN_TYPES, VISIT_TYPES, AGE_UNITS, GENDERS } from '../domain/enums';

// domain/enums.ts 补充：性别枚举（schema/表单共用）
export const genderEnum = z.enum(GENDERS);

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

export const reportSchema = z.object({
  grossDescription: z.string().max(4000).optional(),
  microscopicDescription: z.string().max(4000).optional(),
  diagnosis: z.string().max(2000).optional(),
  remarks: z.string().max(1000).optional(),
  diagnosisCategory: z.enum(DIAGNOSIS_CATEGORIES).nullable().optional(),
});

export const transitionSchema = z.object({
  action: z.enum(ACTIONS),
  remark: z.string().trim().max(200).optional().default(''),
  report: reportSchema.optional(),
});
