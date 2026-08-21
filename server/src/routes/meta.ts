import { Router } from 'express';
import { db } from '../db';
import { DIAGNOSIS_CATEGORIES, ROLES, SPECIMEN_TYPES, STATUSES } from '../domain/enums';
import { listDepartments } from '../services/caseService';

const router = Router();

/** 前端常量的唯一真源：枚举 + 用户 + 历史科室（免鉴权） */
router.get('/', (_req, res) => {
  const users = db.prepare('SELECT id, username, name, role FROM users ORDER BY id').all();
  res.json({
    statuses: STATUSES,
    specimenTypes: SPECIMEN_TYPES,
    diagnosisCategories: DIAGNOSIS_CATEGORIES,
    roles: ROLES,
    users,
    departments: listDepartments(),
  });
});

export default router;
