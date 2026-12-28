import { config } from '../config';
import { logger } from '../utils/logger';

/**
 * 病理模型推理服务（model-service）HTTP 客户端。
 * 契约冻结在 /api/v1（见 model-service/docs/API_CONTRACT.md）：
 * - 认证：Authorization: Bearer <MODEL_SERVICE_API_KEY>
 * - 推理：multipart/form-data（image / request_id / task）
 * - 业务侧只依据 error.code 处理错误，不依赖 message 文本
 */

export interface ModelMetadata {
  name: string;
  version: string;
  backend: string;
  status?: string;
  task: string;
  labelset_version: string;
}

export interface LabelMetadata {
  label: 'benign' | 'malignant';
  display: string;
  category: string;
}

export interface ModelInputSpec {
  scope: string;
  content_types: string[];
  max_size_bytes: number;
  max_pixels: number;
  min_dimension: number;
}

export interface ModelInfoResponse {
  success: boolean;
  service: { name: string; version: string };
  model: ModelMetadata;
  labels: LabelMetadata[];
  input: ModelInputSpec;
  disclaimer: string;
}

export interface ReadinessResponse {
  status: 'ready' | 'not_ready';
  backend: string;
  model_loaded: boolean;
  reason: 'MODEL_LOADING' | 'MODEL_LOAD_FAILED' | null;
}

export interface InferenceScore {
  label: 'benign' | 'malignant';
  display: string;
  category: string;
  probability: number;
}

export interface InferenceResponse {
  success: boolean;
  request_id: string;
  inference_id: string;
  model: Omit<ModelMetadata, 'status'>;
  input: {
    filename: string;
    content_type: string;
    size_bytes: number;
    width: number;
    height: number;
    sha256: string;
  };
  prediction: {
    primary_label: 'benign' | 'malignant';
    primary_display: string;
    category: string;
    confidence: number;
    scores: InferenceScore[];
  };
  explanation: { summary: string; warnings: string[] };
  timing: { received_at: string; completed_at: string; latency_ms: number };
  disclaimer: string;
}

/** 契约错误码 + 业务侧补充的网络错误码 */
export type ModelServiceErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_IMAGE_TYPE'
  | 'IMAGE_TOO_LARGE'
  | 'INVALID_IMAGE'
  | 'UNSUITABLE_IMAGE'
  | 'MODEL_NOT_READY'
  | 'INFERENCE_FAILED'
  | 'INTERNAL_ERROR'
  | 'NOT_FOUND'
  | 'CONTRACT_VIOLATION'
  | 'UNREACHABLE'
  | 'TIMEOUT';

export class ModelServiceError extends Error {
  constructor(
    public readonly code: ModelServiceErrorCode,
    public readonly status: number,
    message: string,
    public readonly requestId?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ModelServiceError';
  }
}

interface RawResponse {
  status: number;
  ok: boolean;
  body: unknown;
  requestId: string | null;
}

function errorFrom(raw: RawResponse): ModelServiceError {
  const err = (raw.body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
  const known: ModelServiceErrorCode[] = [
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'UNSUPPORTED_IMAGE_TYPE',
    'IMAGE_TOO_LARGE',
    'INVALID_IMAGE',
    'UNSUITABLE_IMAGE',
    'MODEL_NOT_READY',
    'INFERENCE_FAILED',
    'INTERNAL_ERROR',
    'NOT_FOUND',
  ];
  const code = known.includes(err?.code as ModelServiceErrorCode)
    ? (err?.code as ModelServiceErrorCode)
    : 'INTERNAL_ERROR';
  return new ModelServiceError(
    code,
    raw.status,
    err?.message || `模型服务返回 HTTP ${raw.status}`,
    raw.requestId ?? undefined,
    err?.details,
  );
}

/** 发请求并解析 JSON；网络/超时错误统一为 ModelServiceError */
async function request(path: string, init: RequestInit, timeoutMs: number): Promise<RawResponse> {
  const url = `${config.modelService.baseUrl}${path}`;
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string } };
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      logger.warn({ url, timeoutMs }, '模型服务调用超时');
      throw new ModelServiceError('TIMEOUT', 504, `模型服务响应超时（${timeoutMs}ms）`);
    }
    logger.warn({ url, cause: err.cause?.code ?? err.name }, '模型服务不可达');
    throw new ModelServiceError('UNREACHABLE', 503, '模型服务不可达');
  }

  const requestId = res.headers.get('X-Request-ID');
  const text = await res.text().catch(() => '');
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, ok: res.ok, body, requestId };
}

function assertOk(raw: RawResponse): unknown {
  if (!raw.ok) throw errorFrom(raw);
  if (raw.body == null) {
    throw new ModelServiceError('INFERENCE_FAILED', 502, '模型服务返回了空响应', raw.requestId ?? undefined);
  }
  return raw.body;
}

/** 就绪探针（/readyz 免认证；未就绪时契约返回 503，需要读取 body） */
export async function fetchReadiness(timeoutMs = Math.min(config.modelService.timeoutMs, 3000)): Promise<ReadinessResponse> {
  const raw = await request('/readyz', { method: 'GET' }, timeoutMs);
  if (!raw.ok && raw.status !== 503) throw errorFrom(raw);
  const body = raw.body as ReadinessResponse | null;
  if (!body || typeof body.status !== 'string') {
    throw new ModelServiceError('INTERNAL_ERROR', 502, '模型服务就绪探针返回格式不正确', raw.requestId ?? undefined);
  }
  return body;
}

/** 模型信息（需要认证） */
export async function fetchModelInfo(timeoutMs = config.modelService.timeoutMs): Promise<ModelInfoResponse> {
  const raw = await request(
    '/api/v1/model-info',
    { method: 'GET', headers: { Authorization: `Bearer ${config.modelService.apiKey}` } },
    timeoutMs,
  );
  const body = assertOk(raw) as ModelInfoResponse;
  if (!body.model?.name || !Array.isArray(body.labels)) {
    throw new ModelServiceError('INTERNAL_ERROR', 502, '模型信息返回格式不正确', raw.requestId ?? undefined);
  }
  return body;
}

/**
 * 单张图像同步推理。
 * 注意：不手动设置 Content-Type，由 fetch 生成 multipart boundary。
 */
export async function runModelInference(
  image: Buffer,
  contentType: 'image/jpeg' | 'image/png',
  filename: string,
  requestId: string,
  timeoutMs = config.modelService.timeoutMs,
): Promise<InferenceResponse> {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(image)], { type: contentType }), filename);
  form.append('request_id', requestId);
  form.append('task', 'breast_histology_binary');

  const raw = await request(
    '/api/v1/inference',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.modelService.apiKey}` },
      body: form,
    },
    timeoutMs,
  );
  const body = assertOk(raw) as InferenceResponse;
  assertInferenceContract(body);
  return body;
}

/** 运行时再校验一遍契约不变量：两项概率和为 1、primary 为最高项、confidence 与之相等 */
function assertInferenceContract(body: InferenceResponse): void {
  const fail = (why: string): never => {
    throw new ModelServiceError('CONTRACT_VIOLATION', 502, `模型服务返回结果不符合接口契约：${why}`);
  };
  if (!body || body.success !== true) fail('success 不为 true');
  if (typeof body.inference_id !== 'string' || !body.inference_id) fail('缺少 inference_id');
  const model = body.model;
  if (!model) fail('缺少 model');
  for (const key of ['name', 'version', 'backend', 'task', 'labelset_version'] as const) {
    if (typeof model[key] !== 'string' || !model[key]) fail(`model.${key} 缺失`);
  }
  const prediction = body.prediction;
  if (!prediction || !Array.isArray(prediction.scores) || prediction.scores.length !== 2) fail('scores 必须恰好两项');
  const labels = new Set(prediction.scores.map((s) => s.label));
  if (!labels.has('benign') || !labels.has('malignant')) fail('标签集合必须为 benign/malignant');
  let sum = 0;
  for (const s of prediction.scores) {
    if (!Number.isFinite(s.probability) || s.probability < 0 || s.probability > 1) fail('概率超出 [0,1]');
    sum += s.probability;
  }
  if (Math.abs(sum - 1) > 1e-3) fail('两项概率之和不为 1');
  const top = [...prediction.scores].sort((a, b) => b.probability - a.probability)[0];
  if (top.label !== prediction.primary_label) fail('primary_label 不是概率最高项');
  if (!Number.isFinite(prediction.confidence) || Math.abs(prediction.confidence - top.probability) > 1e-3) {
    fail('confidence 与最高概率不一致');
  }
  if (!Array.isArray(body.explanation?.warnings)) fail('warnings 必须为数组');
  if (typeof body.disclaimer !== 'string' || !body.disclaimer.trim()) fail('缺少 disclaimer');
}
