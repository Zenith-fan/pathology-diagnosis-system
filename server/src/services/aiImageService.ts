import { randomUUID } from 'node:crypto';
import { db } from '../db';
import { config } from '../config';
import { AppError } from '../middleware/error';
import type { ReqUser } from '../types';
import { fmtDateTime } from '../utils/datetime';
import { AI_IMAGE_MODEL_SCOPE, AI_IMAGE_MODEL_TASK, isBreastHistologyCase } from '../domain/enums';
import { deleteStoredFile, saveDataUrl } from '../utils/imageStore';
import { logger } from '../utils/logger';
import {
  fetchModelInfo,
  fetchReadiness,
  runModelInference,
  ModelServiceError,
  type InferenceResponse,
  type InferenceScore,
  type LabelMetadata,
  type ModelInputSpec,
  type ModelMetadata,
  type ModelServiceErrorCode,
} from './modelClient';

/** 有权限发起/复核 AI 图像诊断的角色 */
const AI_IMAGE_ROLES: ReadonlySet<string> = new Set(['初检医师', '审核医师', '管理员']);

export const AI_IMAGE_DISCLAIMER = 'AI结果仅供辅助，必须由病理医师复核。';

/** 业务侧不再展示 Prism2 相关措辞；兼容清洗模型服务和历史记录中的旧提示。 */
const LEGACY_BASELINE_WARNING = '当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断';
const BASELINE_WARNING = '当前为Baseline模型（ResNet50），结果不可用于诊断';

function normalizeAiWarning(warning: unknown): string {
  if (typeof warning !== 'string') return '';
  return warning
    .replace(LEGACY_BASELINE_WARNING, BASELINE_WARNING)
    .replace(/，?不是Prism2；?/g, '；')
    .replace(/Prism2/g, '该模型')
    .replace(/；{2,}/g, '；')
    .trim();
}

function normalizeAiWarnings(warnings: unknown): string[] {
  if (!Array.isArray(warnings)) return [];
  return warnings.map(normalizeAiWarning).filter(Boolean);
}

export type AiImageReviewStatus = 'pending' | 'accepted' | 'rejected';

export interface AiImageResultDto {
  id: number;
  case_id: number;
  image_path: string;
  image_content_type: string;
  image_size_bytes: number;
  image_width: number | null;
  image_height: number | null;
  image_sha256: string;
  request_id: string;
  inference_id: string;
  model: {
    name: string;
    version: string;
    backend: string;
    task: string;
    labelset_version: string;
  };
  primary_label: 'benign' | 'malignant';
  primary_display: string;
  category: string;
  confidence: number;
  scores: InferenceScore[];
  summary: string;
  warnings: string[];
  disclaimer: string;
  latency_ms: number | null;
  operator_id: number;
  operator_name: string;
  review_status: AiImageReviewStatus;
  reviewed_by_id: number | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  review_remark: string;
  created_at: string;
}

export interface AiImageStatusDto {
  configured: boolean;
  reachable: boolean;
  ready: boolean;
  backend: string | null;
  reason: string | null;
  model: ModelMetadata | null;
  labels: LabelMetadata[];
  input: ModelInputSpec | null;
  disclaimer: string | null;
  checked_at: string;
}

/** 首页「最近 AI 分析」用：附带病例号与患者姓名（仅业务库内部展示） */
export interface RecentAiImageResultDto extends AiImageResultDto {
  pathology_no: string;
  patient_name: string;
}

interface AiImageRow {
  id: number;
  case_id: number;
  image_path: string;
  image_content_type: string;
  image_size_bytes: number;
  image_width: number | null;
  image_height: number | null;
  image_sha256: string;
  request_id: string;
  inference_id: string;
  model_name: string;
  model_version: string;
  model_backend: string;
  task: string;
  labelset_version: string;
  primary_label: 'benign' | 'malignant';
  primary_display: string;
  category: string;
  confidence: number;
  scores_json: string;
  summary: string;
  warnings_json: string;
  disclaimer: string;
  latency_ms: number | null;
  operator_id: number;
  operator_name: string;
  review_status: AiImageReviewStatus;
  reviewed_by_id: number | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  review_remark: string;
  created_at: string;
}

const STATUS_BY_CODE: Record<ModelServiceErrorCode, number> = {
  UNAUTHORIZED: 502, // 不向浏览器透传 401，避免前端误判为登录过期
  INVALID_REQUEST: 400,
  UNSUPPORTED_IMAGE_TYPE: 415,
  IMAGE_TOO_LARGE: 413,
  INVALID_IMAGE: 422,
  UNSUITABLE_IMAGE: 422,
  MODEL_NOT_READY: 503,
  INFERENCE_FAILED: 502,
  INTERNAL_ERROR: 502,
  NOT_FOUND: 502,
  CONTRACT_VIOLATION: 502,
  UNREACHABLE: 503,
  TIMEOUT: 504,
};

/** 对用户展示的通用文案；参数/图片类错误保留上游的具体原因 */
const GENERIC_MESSAGE: Partial<Record<ModelServiceErrorCode, string>> = {
  UNAUTHORIZED: 'AI 图像服务认证失败，请检查服务端 MODEL_SERVICE_API_KEY 配置',
  MODEL_NOT_READY: 'AI 模型尚未就绪，请稍后重试',
  INFERENCE_FAILED: 'AI 模型推理失败，请稍后重试',
  INTERNAL_ERROR: 'AI 图像服务内部错误，请稍后重试',
  NOT_FOUND: 'AI 图像服务接口不存在，请确认服务版本与接口契约匹配',
  CONTRACT_VIOLATION: 'AI 模型返回结果不符合接口契约，请联系管理员',
  UNREACHABLE: 'AI 图像服务不可达，请确认 model-service 已启动',
  TIMEOUT: 'AI 图像服务响应超时，请稍后重试',
};

export function assertAiImageRole(user: ReqUser): void {
  if (!AI_IMAGE_ROLES.has(user.role)) {
    throw new AppError(403, '仅初检医师、审核医师或管理员可使用 AI 图像辅助诊断');
  }
}

function rowToDto(row: AiImageRow): AiImageResultDto {
  const parseArray = <T>(json: string): T[] => {
    try {
      const v: unknown = JSON.parse(json);
      return Array.isArray(v) ? (v as T[]) : [];
    } catch {
      return [];
    }
  };
  return {
    id: row.id,
    case_id: row.case_id,
    image_path: row.image_path,
    image_content_type: row.image_content_type,
    image_size_bytes: row.image_size_bytes,
    image_width: row.image_width,
    image_height: row.image_height,
    image_sha256: row.image_sha256,
    request_id: row.request_id,
    inference_id: row.inference_id,
    model: {
      name: row.model_name,
      version: row.model_version,
      backend: row.model_backend,
      task: row.task,
      labelset_version: row.labelset_version,
    },
    primary_label: row.primary_label,
    primary_display: row.primary_display,
    category: row.category,
    confidence: row.confidence,
    scores: parseArray<InferenceScore>(row.scores_json),
    summary: row.summary,
    warnings: normalizeAiWarnings(parseArray<string>(row.warnings_json)),
    disclaimer: row.disclaimer,
    latency_ms: row.latency_ms,
    operator_id: row.operator_id,
    operator_name: row.operator_name,
    review_status: row.review_status,
    reviewed_by_id: row.reviewed_by_id,
    reviewed_by_name: row.reviewed_by_name,
    reviewed_at: row.reviewed_at,
    review_remark: row.review_remark,
    created_at: row.created_at,
  };
}

/** 模型服务状态：不可达/未就绪也返回 200，由前端决定是否禁用上传 */
export async function getAiImageStatus(): Promise<AiImageStatusDto> {
  // 状态探测用短超时，避免模型服务卡死拖慢病例详情页
  const timeout = Math.min(config.modelService.timeoutMs, 3000);
  const [readiness, info] = await Promise.allSettled([fetchReadiness(timeout), fetchModelInfo(timeout)]);
  const readyVal = readiness.status === 'fulfilled' ? readiness.value : null;
  const infoVal = info.status === 'fulfilled' ? info.value : null;
  const infoErr = info.status === 'rejected' ? info.reason : null;
  const taskMismatch = Boolean(infoVal && infoVal.model.task !== AI_IMAGE_MODEL_TASK);
  const reason = taskMismatch
    ? 'MODEL_TASK_MISMATCH'
    : readyVal?.reason ??
      (infoErr instanceof ModelServiceError
        ? infoErr.code
        : infoErr
          ? 'INTERNAL_ERROR'
          : readyVal?.status === 'not_ready'
            ? 'MODEL_LOADING'
            : null);
  return {
    configured: Boolean(config.modelService.baseUrl),
    reachable: readyVal != null || infoVal != null,
    // 就绪探针通过、模型信息可鉴权且任务类型匹配时才允许推理
    ready: Boolean(
      readyVal?.status === 'ready' &&
        readyVal.model_loaded === true &&
        infoVal &&
        infoVal.model.task === AI_IMAGE_MODEL_TASK,
    ),
    backend: readyVal?.backend ?? infoVal?.model.backend ?? null,
    reason,
    model: infoVal?.model ?? null,
    labels: infoVal?.labels ?? [],
    input: infoVal?.input ?? null,
    disclaimer: infoVal?.disclaimer ?? null,
    checked_at: fmtDateTime(),
  };
}

interface ParsedImage {
  buffer: Buffer;
  mime: 'image/png' | 'image/jpeg';
  extension: 'png' | 'jpg';
}

const DATA_URL_RE = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/;
/** 与报告图片同一上限（base64 字符数，约 525KB 解码后），前端已压缩到最长边 1280px */
const MAX_DATA_URL_CHARS = 700_000;

function parseImageDataUrl(image: string): ParsedImage {
  const m = image.match(DATA_URL_RE);
  if (!m) throw new AppError(415, '仅支持 JPEG / PNG 图像');
  if (m[2].length > MAX_DATA_URL_CHARS) throw new AppError(413, '图片过大，请压缩后重试');
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length === 0) throw new AppError(422, '图片内容为空');
  const png = m[1] === 'png';
  const magicOk = png
    ? buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    : buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!magicOk) throw new AppError(422, '图片内容与声明的格式不一致');
  return png ? { buffer, mime: 'image/png', extension: 'png' } : { buffer, mime: 'image/jpeg', extension: 'jpg' };
}

/**
 * 调用模型服务完成单图推理，并把图片、预测、模型元信息和免责声明全部入库。
 * request_id 只包含病例 ID 与随机串，不携带患者身份信息。
 */
export async function runAiImageInference(
  caseId: number,
  image: string,
  user: ReqUser,
): Promise<AiImageResultDto> {
  assertAiImageRole(user);
  const caseRow = db.prepare('SELECT id, status, body_site, specimen_type FROM cases WHERE id = ?').get(caseId) as
    | { id: number; status: string; body_site: string; specimen_type: string }
    | undefined;
  if (!caseRow) throw new AppError(404, '病例不存在');
  if (caseRow.status === '已作废') throw new AppError(409, '已作废病例不能执行 AI 图像辅助诊断');
  if (caseRow.status === '已签发') throw new AppError(409, '报告已签发的病例不能再发起 AI 图像辅助诊断，仅可查看历史分析记录');
  if (!isBreastHistologyCase(caseRow.body_site, caseRow.specimen_type)) {
    throw new AppError(
      409,
      `当前 AI 模型仅适用于${AI_IMAGE_MODEL_SCOPE}，该病例的取材部位或标本类型不在适用范围内`,
    );
  }

  const parsed = parseImageDataUrl(image);
  const requestId = `case-${caseId}-${randomUUID()}`;

  let result: InferenceResponse;
  try {
    result = await runModelInference(parsed.buffer, parsed.mime, `patch.${parsed.extension}`, requestId);
  } catch (e) {
    throw mapModelServiceError(e);
  }

  if (result.model.task !== AI_IMAGE_MODEL_TASK) {
    throw new AppError(502, '模型任务类型与当前适用范围不匹配，已拒绝入库');
  }

  let storedPath: string;
  try {
    storedPath = saveDataUrl(image);
  } catch (e) {
    throw new AppError(422, e instanceof Error ? e.message : '图片保存失败');
  }

  const latency = Number.isFinite(result.timing?.latency_ms) ? result.timing.latency_ms : null;
  const now = fmtDateTime();
  try {
    const info = db
      .prepare(
        `INSERT INTO ai_image_results (
           case_id, image_path, image_content_type, image_size_bytes, image_width, image_height, image_sha256,
           request_id, inference_id, model_name, model_version, model_backend, task, labelset_version,
           primary_label, primary_display, category, confidence, scores_json, summary, warnings_json, disclaimer,
           latency_ms, operator_id, operator_name, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        caseId,
        storedPath,
        result.input?.content_type || parsed.mime,
        result.input?.size_bytes ?? parsed.buffer.length,
        result.input?.width ?? null,
        result.input?.height ?? null,
        result.input?.sha256 ?? '',
        result.request_id || requestId,
        result.inference_id,
        result.model.name,
        result.model.version,
        result.model.backend,
        result.model.task,
        result.model.labelset_version,
        result.prediction.primary_label,
        result.prediction.primary_display,
        result.prediction.category,
        result.prediction.confidence,
        JSON.stringify(result.prediction.scores),
        result.explanation?.summary ?? '',
        JSON.stringify(normalizeAiWarnings(result.explanation?.warnings ?? [])),
        result.disclaimer,
        latency,
        user.id,
        user.name,
        now,
      );
    const row = db.prepare('SELECT * FROM ai_image_results WHERE id = ?').get(Number(info.lastInsertRowid)) as AiImageRow;
    logger.info(
      {
        caseId,
        resultId: row.id,
        requestId: result.request_id || requestId,
        inferenceId: result.inference_id,
        backend: result.model.backend,
        primary: result.prediction.primary_label,
        confidence: result.prediction.confidence,
        operator: user.username,
      },
      'AI 图像分析完成',
    );
    return rowToDto(row);
  } catch (e) {
    deleteStoredFile(storedPath); // 入库失败则清掉刚落盘的图片，避免孤儿文件
    throw e;
  }
}

export function listAiImageResults(caseId: number): { list: AiImageResultDto[] } {
  const exists = db.prepare('SELECT id FROM cases WHERE id = ?').get(caseId);
  if (!exists) throw new AppError(404, '病例不存在');
  const rows = db
    .prepare('SELECT * FROM ai_image_results WHERE case_id = ? ORDER BY created_at DESC, id DESC LIMIT 100')
    .all(caseId) as AiImageRow[];
  return { list: rows.map(rowToDto) };
}

/** 全库最近 AI 分析记录（首页概览），最多 20 条 */
export function listRecentAiImageResults(limit = 6): { list: RecentAiImageResultDto[] } {
  const n = Math.min(Math.max(Math.trunc(limit) || 6, 1), 20);
  const rows = db
    .prepare(
      `SELECT a.*, c.pathology_no, p.name AS patient_name
       FROM ai_image_results a
       JOIN cases c ON c.id = a.case_id
       JOIN patients p ON p.id = c.patient_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ?`,
    )
    .all(n) as Array<AiImageRow & { pathology_no: string; patient_name: string }>;
  return {
    list: rows.map((row) => ({
      ...rowToDto(row),
      pathology_no: row.pathology_no,
      patient_name: row.patient_name,
    })),
  };
}

/** 医师复核：采纳为参考 / 不采纳（不采纳必须填写原因） */
export function reviewAiImageResult(
  id: number,
  status: 'accepted' | 'rejected',
  remark: string,
  user: ReqUser,
): AiImageResultDto {
  assertAiImageRole(user);
  const row = db.prepare('SELECT * FROM ai_image_results WHERE id = ?').get(id) as AiImageRow | undefined;
  if (!row) throw new AppError(404, 'AI 分析记录不存在');
  const reason = remark.trim();
  if (status === 'rejected' && reason.length < 2) throw new AppError(400, '标记为不采纳时请填写原因');
  const now = fmtDateTime();
  db.prepare(
    `UPDATE ai_image_results
     SET review_status = ?, reviewed_by_id = ?, reviewed_by_name = ?, reviewed_at = ?, review_remark = ?
     WHERE id = ?`,
  ).run(status, user.id, user.name, now, reason, id);
  logger.info({ resultId: id, caseId: row.case_id, status, by: user.username }, 'AI 图像结果已复核');
  return rowToDto(db.prepare('SELECT * FROM ai_image_results WHERE id = ?').get(id) as AiImageRow);
}

/** 把模型服务错误映射为业务 HTTP 错误（401 不直传，防止前端误登出） */
export function mapModelServiceError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof ModelServiceError) {
    logger.warn(
      { code: e.code, upstreamStatus: e.status, requestId: e.requestId },
      'AI 图像服务调用失败',
    );
    return new AppError(STATUS_BY_CODE[e.code] ?? 502, GENERIC_MESSAGE[e.code] ?? e.message);
  }
  logger.error({ err: e instanceof Error ? e.message : String(e) }, 'AI 图像诊断未知错误');
  return new AppError(500, 'AI 图像诊断失败，请稍后重试');
}
