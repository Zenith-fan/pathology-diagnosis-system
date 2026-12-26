import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR

vi.mock('../src/services/aiService', () => ({
  loadAiConfig: vi.fn(),
  aiReportDraft: vi.fn(),
  aiDiagnosisDraft: vi.fn(),
}));

import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { createCase, saveReportDraft, transitionCase } from '../src/services/caseService';
import { aiDiagnosisDraft, aiReportDraft, loadAiConfig } from '../src/services/aiService';
import { autoReportDraft } from '../src/services/reportDraftService';
import type { ReqUser } from '../src/types';

const mockLoadAiConfig = vi.mocked(loadAiConfig);
const mockAiReportDraft = vi.mocked(aiReportDraft);
const mockAiDiagnosisDraft = vi.mocked(aiDiagnosisDraft);

const U = (username: string): ReqUser => {
  const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as ReqUser;
  expect(row, `种子用户 ${username} 应存在`).toBeDefined();
  return row;
};

let tech: ReqUser;
let firstDoc: ReqUser;
let seq = 0;

beforeAll(() => {
  initDb();
  tech = U('tech1');
  firstDoc = U('patho1');
});

beforeEach(() => {
  vi.clearAllMocks();
});

function newCaseAtFirstDiagnosis(): number {
  seq += 1;
  const id = createCase(
    {
      newPatient: { name: `草稿患者${Date.now() % 100000}${seq}`, gender: '女', age: 45, age_unit: '岁' },
      visitType: '门诊',
      visitNo: `DR${Date.now() % 100000}${seq}`,
      department: '乳腺外科',
      submittingDoctor: '测试医生',
      specimenType: '常规石蜡',
      bodySite: '乳腺',
      specimenCount: 1,
      clinicalDiagnosis: '乳腺肿块',
    },
    tech,
  ).caseRow.id;
  transitionCase(id, 'sample', '', undefined, tech);
  transitionCase(id, 'prepare', '', undefined, tech);
  return id;
}

describe('autoReportDraft 报告草稿', () => {
  it('未配置 AI 时返回模板草稿，且不自动保存或签发', async () => {
    mockLoadAiConfig.mockReturnValue(null);
    const caseId = newCaseAtFirstDiagnosis();

    const r = await autoReportDraft(caseId, firstDoc);

    expect(r.source).toBe('template');
    expect(r.grossDescription).toContain('乳腺');
    expect(r.microscopicDescription).toContain('镜下');
    expect(r.diagnosis).toContain('请结合');
    expect(r.remarks).toBe('');
    expect(r.diagnosisCategory).toBeNull();
    expect(r.notice).toContain('未配置 AI');
    expect(mockAiReportDraft).not.toHaveBeenCalled();

    const caseRow = db.prepare('SELECT status FROM cases WHERE id = ?').get(caseId) as { status: string };
    const report = db.prepare('SELECT diagnosis FROM reports WHERE case_id = ?').get(caseId) as { diagnosis: string };
    expect(caseRow.status).toBe('待初诊');
    expect(report.diagnosis).toBe('');
  });

  it('无报告编辑权限的角色被拒', async () => {
    const caseId = newCaseAtFirstDiagnosis();
    await expect(autoReportDraft(caseId, tech)).rejects.toMatchObject({ status: 403 });
  });

  it('AI 可用时返回完整 AI 草稿，并保留人工核实提示', async () => {
    mockLoadAiConfig.mockReturnValue({
      apiKey: 'test-key',
      baseUrl: 'http://example.test/v1',
      model: 'test-model',
      visionModel: 'test-vision',
    });
    mockAiReportDraft
      .mockResolvedValueOnce('肉眼见灰白组织一块，切面质中，全部取材。')
      .mockResolvedValueOnce('镜下见乳腺导管上皮增生，细胞形态温和。');
    mockAiDiagnosisDraft.mockResolvedValue({
      draft: '（乳腺）良性病变，建议结合临床。',
      remark: '请结合免疫组化结果综合判断。',
      category: '良性',
    });
    const caseId = newCaseAtFirstDiagnosis();

    const r = await autoReportDraft(caseId, firstDoc);

    expect(r).toMatchObject({
      source: 'ai',
      grossDescription: '肉眼见灰白组织一块，切面质中，全部取材。',
      microscopicDescription: '镜下见乳腺导管上皮增生，细胞形态温和。',
      diagnosis: '（乳腺）良性病变，建议结合临床。',
      remarks: '请结合免疫组化结果综合判断。',
      diagnosisCategory: '良性',
    });
    expect(r.notice).toContain('逐项核实');
    expect(mockAiReportDraft).toHaveBeenNthCalledWith(1, caseId, 'gross', expect.stringContaining('不得编造'));
    expect(mockAiReportDraft).toHaveBeenNthCalledWith(2, caseId, 'micro', expect.stringContaining('不得编造'));
    expect(mockAiDiagnosisDraft).toHaveBeenCalledTimes(1);
    const caseRow = db.prepare('SELECT status FROM cases WHERE id = ?').get(caseId) as { status: string };
    expect(caseRow.status).toBe('待初诊');
  });

  it('AI 返回非标准分类时置空，不把非法值写入报告', async () => {
    mockLoadAiConfig.mockReturnValue({
      apiKey: 'test-key',
      baseUrl: 'http://example.test/v1',
      model: 'test-model',
      visionModel: 'test-vision',
    });
    mockAiReportDraft.mockResolvedValueOnce('肉眼描述').mockResolvedValueOnce('镜下描述');
    mockAiDiagnosisDraft.mockResolvedValue({ draft: '诊断草稿', remark: '', category: '不存在的分类' });
    const caseId = newCaseAtFirstDiagnosis();

    const r = await autoReportDraft(caseId, firstDoc);

    expect(r.source).toBe('ai');
    expect(r.diagnosisCategory).toBeNull();
  });

  it('AI 调用失败时回退模板草稿，不向前端抛错', async () => {
    mockLoadAiConfig.mockReturnValue({
      apiKey: 'test-key',
      baseUrl: 'http://example.test/v1',
      model: 'test-model',
      visionModel: 'test-vision',
    });
    mockAiReportDraft.mockRejectedValueOnce(new Error('upstream unavailable'));
    const caseId = newCaseAtFirstDiagnosis();

    const r = await autoReportDraft(caseId, firstDoc);

    expect(r.source).toBe('template');
    expect(r.notice).toContain('AI 模型调用失败');
  });

  it('草稿可继续人工编辑保存并提交初诊，但不会自动签发', async () => {
    mockLoadAiConfig.mockReturnValue(null);
    const caseId = newCaseAtFirstDiagnosis();
    const draft = await autoReportDraft(caseId, firstDoc);

    saveReportDraft(
      caseId,
      {
        grossDescription: draft.grossDescription,
        microscopicDescription: draft.microscopicDescription,
        diagnosis: '（乳腺）纤维腺瘤',
        remarks: '已由医师核实',
        diagnosisCategory: '良性',
      },
      firstDoc,
    );
    transitionCase(caseId, 'submit-diagnosis', '', undefined, firstDoc);

    const caseRow = db.prepare('SELECT status FROM cases WHERE id = ?').get(caseId) as { status: string };
    const report = db.prepare('SELECT diagnosis, issued_at FROM reports WHERE case_id = ?').get(caseId) as {
      diagnosis: string;
      issued_at: string | null;
    };
    expect(caseRow.status).toBe('待审核');
    expect(report.diagnosis).toBe('（乳腺）纤维腺瘤');
    expect(report.issued_at).toBeNull();
  });
});