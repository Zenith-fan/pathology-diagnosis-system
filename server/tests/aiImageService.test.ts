import fs from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR
import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { AppError } from '../src/middleware/error';
import { createCase, deleteCase, transitionCase } from '../src/services/caseService';
import {
  getAiImageStatus,
  listAiImageResults,
  listRecentAiImageResults,
  reviewAiImageResult,
  runAiImageInference,
} from '../src/services/aiImageService';
import { isValidStoredPath, uploadsDir } from '../src/utils/imageStore';
import type { ReqUser } from '../src/types';

/**
 * AI 图像辅助诊断：模型服务调用、契约校验、入库、角色权限与复核。
 * 用 mock fetch 固定 model-service 的响应，不依赖真实模型服务。
 */

/** 1x1 PNG（magic bytes 合法），仅用于打通落盘与请求构造 */
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const U = (username: string): ReqUser => {
  const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as ReqUser;
  expect(row, `种子用户 ${username} 应存在`).toBeDefined();
  return row;
};

let tech: ReqUser;
let firstDoc: ReqUser;
let reviewer: ReqUser;
let admin: ReqUser;
let fetchMock: ReturnType<typeof vi.fn>;
let seq = 0;

beforeAll(() => {
  initDb();
  tech = U('tech1');
  firstDoc = U('patho1');
  reviewer = U('patho2');
  admin = U('admin');
});

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function newCase(overrides: { bodySite?: string; specimenType?: string } = {}): number {
  const t = Date.now() % 100000;
  return createCase(
    {
      newPatient: { name: `AI患者${t}`, gender: '女', age: 46, age_unit: '岁' },
      visitType: '门诊',
      visitNo: `AI${t}`,
      department: '乳腺外科',
      submittingDoctor: '测试医生',
      specimenType: overrides.specimenType ?? '常规石蜡',
      bodySite: overrides.bodySite ?? '乳腺',
      specimenCount: 1,
      clinicalDiagnosis: '乳腺肿块',
    },
    tech,
  ).caseRow.id;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-test-1' },
  });
}

function inferenceBody(
  overrides: { scores?: Array<Record<string, unknown>>; confidence?: number; task?: string; warnings?: string[] } = {},
) {
  seq += 1;
  const scores = overrides.scores ?? [
    { label: 'benign', display: '良性', category: '良性', probability: 0.09 },
    { label: 'malignant', display: '恶性', category: '恶性', probability: 0.91 },
  ];
  return {
    success: true,
    request_id: 'case-request',
    inference_id: `inf_test_${seq}`,
    model: {
      name: 'prism2-breakhis-binary',
      version: '0.1.0-mock',
      backend: 'mock',
      task: overrides.task ?? 'breast_histology_binary',
      labelset_version: 'breakhis-binary-v1',
    },
    input: {
      filename: 'patch.png',
      content_type: 'image/png',
      size_bytes: 68,
      width: 700,
      height: 460,
      sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    },
    prediction: {
      primary_label: 'malignant',
      primary_display: '恶性',
      category: '恶性',
      confidence: overrides.confidence ?? 0.91,
      scores,
    },
    explanation: {
      summary: 'Mock推理结果，仅用于接口与业务联调',
      warnings: overrides.warnings ?? ['当前为Mock模型，结果不可用于诊断'],
    },
    timing: {
      received_at: '2026-12-08T12:00:00.000Z',
      completed_at: '2026-12-08T12:00:01.000Z',
      latency_ms: 12,
    },
    disclaimer: 'AI结果仅供辅助，必须由病理医师复核。',
  };
}

async function expectAppError(p: Promise<unknown>, status: number, message?: RegExp): Promise<void> {
  let caught: unknown;
  try {
    await p;
  } catch (e) {
    caught = e;
  }
  expect(caught, '应抛出 AppError').toBeInstanceOf(AppError);
  const err = caught as AppError;
  expect(err.status).toBe(status);
  if (message) expect(err.message).toMatch(message);
}

describe('runAiImageInference', () => {
  it('成功调用模型服务、按契约入库并落盘图片', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase();

    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);

    expect(r.case_id).toBe(caseId);
    expect(r.primary_label).toBe('malignant');
    expect(r.primary_display).toBe('恶性');
    expect(r.confidence).toBeCloseTo(0.91, 6);
    expect(r.scores).toHaveLength(2);
    expect(r.model.backend).toBe('mock');
    expect(r.model.name).toBe('prism2-breakhis-binary');
    expect(r.warnings[0]).toContain('Mock');
    expect(r.review_status).toBe('pending');
    expect(r.operator_name).toBe(firstDoc.name);
    expect(r.latency_ms).toBe(12);
    expect(r.image_path).toMatch(/^\/api\/uploads\/[A-Za-z0-9_-]{8,40}\.png$/);
    expect(isValidStoredPath(r.image_path)).toBe(true);
    expect(r.request_id).toBeTruthy();

    const row = db.prepare('SELECT * FROM ai_image_results WHERE id = ?').get(r.id) as { scores_json: string; review_status: string };
    expect(JSON.parse(row.scores_json)).toHaveLength(2);
    expect(row.review_status).toBe('pending');
  });

  it('清洗模型提示中的 Prism2 旧措辞，业务侧不再展示', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        inferenceBody({
          warnings: ['当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断'],
        }),
      ),
    );
    const caseId = newCase();

    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);

    expect(r.warnings).toEqual(['当前为Baseline模型（ResNet50），结果不可用于诊断']);
    expect(r.warnings.join(' ')).not.toMatch(/Prism2/i);

    const row = db.prepare('SELECT warnings_json FROM ai_image_results WHERE id = ?').get(r.id) as {
      warnings_json: string;
    };
    expect(JSON.parse(row.warnings_json)).toEqual(['当前为Baseline模型（ResNet50），结果不可用于诊断']);
  });

  it('按接口契约携带 Bearer、multipart 字段与不透明 request_id', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase();
    await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8000/api/v1/inference');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer dev-model-service-key-change-me');
    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('task')).toBe('breast_histology_binary');
    expect(String(form.get('request_id'))).toMatch(new RegExp(`^case-${caseId}-[0-9a-f-]{36}$`));
    const file = form.get('image') as File;
    expect(file.type).toBe('image/png');
  });

  it('非乳腺病例被拒且不调用模型服务', async () => {
    const caseId = newCase({ bodySite: '结肠' });
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 409, /仅适用于/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['细胞学', '免疫组化'])('乳腺病例但标本类型为%s时被拒且不调用模型服务', async (specimenType) => {
    const caseId = newCase({ specimenType });
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 409, /仅适用于/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('乳腺冰冻切片可通过适用范围校验', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase({ specimenType: '冰冻切片' });
    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);
    expect(r.case_id).toBe(caseId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('模型返回任务类型不匹配时拒绝入库且不落盘图片', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody({ task: 'other_task' })));
    const caseId = newCase();
    const before = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir).length : 0;
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 502, /任务类型/);
    const after = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir).length : 0;
    expect(after).toBe(before);
    const n = db.prepare('SELECT COUNT(*) AS n FROM ai_image_results WHERE case_id = ?').get(caseId) as { n: number };
    expect(n.n).toBe(0);
  });

  it('已作废病例被拒且不调用模型服务', async () => {
    const caseId = newCase();
    transitionCase(caseId, 'void', '作废测试', undefined, tech);
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 409, /已作废/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('非医师角色被拒且不调用模型服务', async () => {
    const caseId = newCase();
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, tech), 403, /仅初检医师/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('上游 INVALID_IMAGE 映射为 422，并保留具体原因', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          request_id: 'case-request',
          error: { code: 'INVALID_IMAGE', message: '图片无法解码或文件已损坏', details: {} },
          timestamp: '2026-12-08T12:00:00.000Z',
        },
        422,
      ),
    );
    const caseId = newCase();
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 422, /无法解码/);
  });

  it('上游 UNAUTHORIZED 不直传 401（避免前端误登出），映射为 502', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          request_id: 'case-request',
          error: { code: 'UNAUTHORIZED', message: 'unauthorized', details: {} },
          timestamp: '2026-12-08T12:00:00.000Z',
        },
        401,
      ),
    );
    const caseId = newCase();
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 502, /认证失败/);
  });

  it('模型返回概率和不为 1 时按契约拒绝入库', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        inferenceBody({
          scores: [
            { label: 'benign', display: '良性', category: '良性', probability: 0.5 },
            { label: 'malignant', display: '恶性', category: '恶性', probability: 0.2 },
          ],
          confidence: 0.5,
        }),
      ),
    );
    const caseId = newCase();
    await expectAppError(runAiImageInference(caseId, PNG_DATA_URL, firstDoc), 502, /不符合接口契约/);
    const n = db.prepare('SELECT COUNT(*) AS n FROM ai_image_results WHERE case_id = ?').get(caseId) as { n: number };
    expect(n.n).toBe(0);
  });

  it('非法图片格式被本地拦截，不调用模型服务', async () => {
    const caseId = newCase();
    await expectAppError(runAiImageInference(caseId, 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', firstDoc), 415, /JPEG/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('医师复核与历史列表', () => {
  it('可采纳为参考，也可填写原因后标记不采纳；不采纳缺少原因被拒', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase();
    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);

    const accepted = reviewAiImageResult(r.id, 'accepted', '与镜下形态一致', reviewer);
    expect(accepted.review_status).toBe('accepted');
    expect(accepted.reviewed_by_name).toBe(reviewer.name);
    expect(accepted.reviewed_at).toBeTruthy();

    expect(() => reviewAiImageResult(r.id, 'rejected', '', reviewer)).toThrowError(/请填写原因/);
    const rejected = reviewAiImageResult(r.id, 'rejected', '图像质量差，不予参考', reviewer);
    expect(rejected.review_status).toBe('rejected');
    expect(rejected.review_remark).toContain('图像质量');

    const { list } = listAiImageResults(caseId);
    expect(list).toHaveLength(1);
    expect(list[0].review_status).toBe('rejected');
  });

  it('历史记录按时间倒序返回，且跨病例隔离', async () => {
    const caseA = newCase();
    const caseB = newCase();
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody())).mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const a1 = await runAiImageInference(caseA, PNG_DATA_URL, firstDoc);
    const b1 = await runAiImageInference(caseB, PNG_DATA_URL, firstDoc);

    expect(listAiImageResults(caseA).list.map((x) => x.id)).toEqual([a1.id]);
    expect(listAiImageResults(caseB).list.map((x) => x.id)).toEqual([b1.id]);
  });

  it('全库最近分析附带病例号与患者姓名', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase();
    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);

    const hit = listRecentAiImageResults(20).list.find((x) => x.id === r.id);
    expect(hit).toBeDefined();
    expect(hit?.pathology_no).toMatch(/^2026-/);
    expect(hit?.patient_name).toContain('AI患者');
  });
});

describe('状态探测与病例删除', () => {
  it('模型服务不可达时 /status 仍返回结构化状态而不是抛错', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const s = await getAiImageStatus();
    expect(s.reachable).toBe(false);
    expect(s.ready).toBe(false);
    expect(s.reason).toBe('UNREACHABLE');
  });

  it('模型服务就绪且可鉴权时状态为 ready', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ status: 'ready', backend: 'mock', model_loaded: true, reason: null }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          service: { name: 'pathology-model-service', version: '0.1.0' },
          model: {
            name: 'prism2-breakhis-binary',
            version: '0.1.0-mock',
            backend: 'mock',
            status: 'ready',
            task: 'breast_histology_binary',
            labelset_version: 'breakhis-binary-v1',
          },
          labels: [
            { label: 'benign', display: '良性', category: '良性' },
            { label: 'malignant', display: '恶性', category: '恶性' },
          ],
          input: {
            scope: 'single_image',
            content_types: ['image/jpeg', 'image/png'],
            max_size_bytes: 10485760,
            max_pixels: 20000000,
            min_dimension: 32,
          },
          disclaimer: 'AI结果仅供辅助，必须由病理医师复核。',
        }),
      );
    const s = await getAiImageStatus();
    expect(s.ready).toBe(true);
    expect(s.backend).toBe('mock');
    expect(s.model?.version).toBe('0.1.0-mock');
    expect(s.labels).toHaveLength(2);
  });

  it('模型任务类型不匹配时状态不可用并返回 MODEL_TASK_MISMATCH', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ status: 'ready', backend: 'mock', model_loaded: true, reason: null }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          service: { name: 'pathology-model-service', version: '0.1.0' },
          model: {
            name: 'prism2-breakhis-binary',
            version: '0.1.0-mock',
            backend: 'mock',
            status: 'ready',
            task: 'other_task',
            labelset_version: 'breakhis-binary-v1',
          },
          labels: [
            { label: 'benign', display: '良性', category: '良性' },
            { label: 'malignant', display: '恶性', category: '恶性' },
          ],
          input: {
            scope: 'single_image',
            content_types: ['image/jpeg', 'image/png'],
            max_size_bytes: 10485760,
            max_pixels: 20000000,
            min_dimension: 32,
          },
          disclaimer: 'AI结果仅供辅助，必须由病理医师复核。',
        }),
      );
    const s = await getAiImageStatus();
    expect(s.ready).toBe(false);
    expect(s.reason).toBe('MODEL_TASK_MISMATCH');
  });
  it('删除病例时级联清理 AI 结果及其图片文件', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(inferenceBody()));
    const caseId = newCase();
    const r = await runAiImageInference(caseId, PNG_DATA_URL, firstDoc);
    expect(isValidStoredPath(r.image_path)).toBe(true);

    deleteCase(caseId, admin, 'AI 结果级联清理测试');

    const n = db.prepare('SELECT COUNT(*) AS n FROM ai_image_results WHERE case_id = ?').get(caseId) as { n: number };
    expect(n.n).toBe(0);
    expect(isValidStoredPath(r.image_path)).toBe(false);
  });
});
