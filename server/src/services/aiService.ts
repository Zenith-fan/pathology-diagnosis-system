import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db';
import { dataDir } from '../db/paths';
import { AppError } from '../middleware/error';
import type { ReqUser } from '../types';
import { createCase, transitionCase } from './caseService';
import { toDataUrlForLlm } from '../utils/imageStore';
import { logger } from '../utils/logger';

/** AI 服务配置：server/data/ai-config.json（目录已被 .gitignore，key 不进仓库） */
interface AiConfig {
  apiKey: string;
  baseUrl: string; // OpenAI 兼容基地址
  model: string;
  visionModel: string; // 视觉模型（报告配图描述用）
}

const CONFIG_FILE = path.join(dataDir, 'ai-config.json');

export function loadAiConfig(): AiConfig | null {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) as Partial<AiConfig>;
    if (!raw.apiKey) return null;
    return {
      apiKey: raw.apiKey,
      baseUrl: raw.baseUrl || 'https://open.bigmodel.cn/api/paas/v4',
      model: raw.model || 'glm-4.6',
      visionModel: raw.visionModel || 'glm-4.5v',
    };
  } catch {
    return null;
  }
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** 工具定义:患者查询(AI function calling) */
const PATIENT_TOOL = {
  type: 'function',
  function: {
    name: 'search_patients',
    description:
      '按姓名(支持模糊匹配)搜索本系统的患者,返回患者基本信息及其全部送检记录(含病例ID/病理号/状态/部位/诊断)。当用户询问某个患者的资料、病历、送检情况时调用。回答时请把病理号写成 Markdown 链接格式 [2026-00023](/cases/123)(括号内用返回的病例ID),用户点击即可直接打开病例。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '患者姓名或姓名片段' },
      },
      required: ['keyword'],
    },
  },
} as const;

/** 执行患者查询(参数化 SQL,只读) */
function runPatientSearch(keyword: string): string {
  const kw = keyword.trim().slice(0, 30);
  if (!kw) return JSON.stringify({ found: false, message: '关键词为空' });
  const patients = db
    .prepare('SELECT id, name, gender, age, age_unit FROM patients WHERE name LIKE ? ORDER BY id LIMIT 5')
    .all(`${kw}%`) as Array<{ id: number; name: string; gender: string; age: number; age_unit: string }>;
  if (patients.length === 0) return JSON.stringify({ found: false, message: `未找到姓名含「${kw}」的患者` });
  const list = patients.map((p) => {
    const cases = db
      .prepare(
        `SELECT c.id AS case_id, c.pathology_no, c.specimen_type, c.body_site, c.status, c.received_at,
           (SELECT r.diagnosis FROM reports r WHERE r.case_id = c.id) AS diagnosis
         FROM cases c WHERE c.patient_id = ? ORDER BY c.received_at DESC`,
      )
      .all(p.id) as Array<{
      case_id: number;
      pathology_no: string;
      specimen_type: string;
      body_site: string;
      status: string;
      received_at: string;
      diagnosis: string;
    }>;
    return {
      姓名: p.name,
      性别: p.gender,
      年龄: `${p.age}${p.age_unit}`,
      送检记录: cases.map((c) => ({
        病例ID: c.case_id,
        病理号: c.pathology_no,
        部位: c.body_site,
        标本类型: c.specimen_type,
        状态: c.status,
        登记时间: c.received_at,
        诊断: c.diagnosis ? c.diagnosis.slice(0, 60) : '',
      })),
    };
  });
  return JSON.stringify({ found: true, patients: list });
}

/** 操作类工具:登记送检 / 执行流转 / 我的待办(以当前登录用户身份,受角色权限约束) */
const OPERATION_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'register_case',
      description: '登记一个新的送检标本(创建病例,初始状态为待取材)。需要从对话中收集:患者姓名/性别/年龄、住院或门诊及其号码、送检科室、送检医生、标本类型、取材部位、标本数量(默认1)、临床诊断。同名同性别同年龄的患者会自动复用。',
      parameters: {
        type: 'object',
        properties: {
          patient_name: { type: 'string', description: '患者姓名' },
          patient_gender: { type: 'string', enum: ['男', '女'] },
          patient_age: { type: 'integer', description: '年龄(数值,按岁)' },
          visit_type: { type: 'string', enum: ['住院', '门诊'] },
          visit_no: { type: 'string', description: '住院号或门诊号' },
          department: { type: 'string', description: '送检科室' },
          submitting_doctor: { type: 'string', description: '送检医生姓名' },
          specimen_type: { type: 'string', enum: ['常规石蜡', '冰冻切片', '细胞学', '免疫组化'] },
          body_site: { type: 'string', description: '取材部位' },
          specimen_count: { type: 'integer', description: '标本数量,默认1' },
          clinical_diagnosis: { type: 'string', description: '临床诊断,可空' },
        },
        required: ['patient_name', 'patient_gender', 'patient_age', 'visit_type', 'visit_no', 'department', 'submitting_doctor', 'specimen_type', 'body_site'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'transition_case',
      description: '对指定病例执行工作流操作:完成取材(sample)/完成制片(prepare)/提交初诊(submit-diagnosis,需报告已填写)/审核签发(approve)/退回初检(reject,需remark)/作废(void,需remark)。以当前登录用户身份执行,受角色与状态规则约束,失败会返回原因。',
      parameters: {
        type: 'object',
        properties: {
          pathology_no: { type: 'string', description: '病理号,如 2026-00023' },
          action: { type: 'string', enum: ['sample', 'prepare', 'submit-diagnosis', 'approve', 'reject', 'void'] },
          remark: { type: 'string', description: '原因(退回/作废必填)' },
        },
        required: ['pathology_no', 'action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_pending_cases',
      description: '查询当前登录用户的待办病例队列(按角色:技师=待取材+待制片,初检医师=待初诊,审核医师=待审核,管理员=全部在办)。返回病理号/患者/部位/状态,含可点击链接。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_case',
      description:
        '在系统中直接打开指定病例的详情页(自动跳转)。当用户说"打开/查看/看看"某病例,或查询患者后只有一条送检记录时调用。pathology_no 支持 "2026-00023" 或 "23" 这类编号。',
      parameters: {
        type: 'object',
        properties: {
          pathology_no: { type: 'string', description: '病理号' },
        },
        required: ['pathology_no'],
      },
    },
  },
] as const;

const SPECIMEN_TYPES = ['常规石蜡', '冰冻切片', '细胞学', '免疫组化'] as const;
const ROLE_PENDING: Record<string, string[]> = {
  技师: ['待取材', '待制片'],
  初检医师: ['待初诊'],
  审核医师: ['待审核'],
  管理员: ['待取材', '待制片', '待初诊', '待审核'],
};

/** 执行登记送检 */
function runRegisterCase(args: Record<string, unknown>, user: ReqUser): string {
  try {
    const name = String(args.patient_name ?? '').trim();
    const gender = args.patient_gender === '女' ? '女' : '男';
    const age = Number(args.patient_age ?? 0);
    const specimenType = SPECIMEN_TYPES.includes(args.specimen_type as never) ? (args.specimen_type as string) : null;
    if (!name || !age || !specimenType) return JSON.stringify({ ok: false, message: '信息不全:需要患者姓名、年龄、标本类型等' });
    // 同名同性别同年龄 → 复用既有患者
    const existing = db
      .prepare('SELECT id FROM patients WHERE name = ? AND gender = ? AND age = ? AND age_unit = ?')
      .get(name, gender, age, '岁') as { id: number } | undefined;
    const detail = createCase(
      existing
        ? {
            patientId: existing.id,
            visitType: args.visit_type === '门诊' ? '门诊' : '住院',
            visitNo: String(args.visit_no ?? '').trim() || `AI${Date.now().toString().slice(-6)}`,
            department: String(args.department ?? '').trim() || '未注明科室',
            submittingDoctor: String(args.submitting_doctor ?? '').trim() || user.name,
            specimenType,
            bodySite: String(args.body_site ?? '').trim() || '未注明部位',
            specimenCount: Math.min(Math.max(Number(args.specimen_count ?? 1) || 1, 1), 200),
            clinicalDiagnosis: String(args.clinical_diagnosis ?? '').trim(),
          }
        : {
            newPatient: { name, gender, age, age_unit: '岁' },
            visitType: args.visit_type === '门诊' ? '门诊' : '住院',
            visitNo: String(args.visit_no ?? '').trim() || `AI${Date.now().toString().slice(-6)}`,
            department: String(args.department ?? '').trim() || '未注明科室',
            submittingDoctor: String(args.submitting_doctor ?? '').trim() || user.name,
            specimenType,
            bodySite: String(args.body_site ?? '').trim() || '未注明部位',
            specimenCount: Math.min(Math.max(Number(args.specimen_count ?? 1) || 1, 1), 200),
            clinicalDiagnosis: String(args.clinical_diagnosis ?? '').trim(),
          },
      user,
    );
    return JSON.stringify({
      ok: true,
      message: `登记成功,病理号 ${detail.caseRow.pathology_no},当前状态 ${detail.caseRow.status}`,
      caseId: detail.caseRow.id,
      pathologyNo: detail.caseRow.pathology_no,
    });
  } catch (e) {
    return JSON.stringify({ ok: false, message: e instanceof AppError ? e.message : '登记失败' });
  }
}

/** 执行流转 */
function runTransitionCase(args: Record<string, unknown>, user: ReqUser): string {
  try {
    const no = String(args.pathology_no ?? '').trim();
    const row = db.prepare('SELECT id FROM cases WHERE pathology_no = ?').get(no) as { id: number } | undefined;
    if (!row) return JSON.stringify({ ok: false, message: `病理号 ${no} 不存在` });
    const action = String(args.action ?? '') as 'sample' | 'prepare' | 'submit-diagnosis' | 'approve' | 'reject' | 'void';
    const remark = String(args.remark ?? '').trim();
    // 不可逆操作:代码级拦截,交由前端弹窗确认(不依赖模型自觉)
    if (action === 'void' || action === 'reject') {
      if (args.confirmed !== true) {
        if (!remark) return JSON.stringify({ ok: false, message: action === 'void' ? '作废必须填写原因' : '退回必须填写原因' });
        return JSON.stringify({
          pending: true,
          message: '该操作不可逆,已转为界面确认流程,等待用户在弹窗中确认后执行。请告知用户查看弹窗。',
          caseId: row.id,
          pathologyNo: no,
          action,
          remark,
        });
      }
    }
    const detail = transitionCase(row.id, action, remark, undefined, user);
    return JSON.stringify({
      ok: true,
      message: `操作成功:${detail.caseRow.pathology_no} 当前状态 → ${detail.caseRow.status}`,
      caseId: detail.caseRow.id,
      pathologyNo: detail.caseRow.pathology_no,
      status: detail.caseRow.status,
    });
  } catch (e) {
    return JSON.stringify({ ok: false, message: e instanceof AppError ? e.message : '操作失败' });
  }
}

/** 查询我的待办 */
function runPendingCases(user: ReqUser): string {
  const statuses = ROLE_PENDING[user.role] ?? [];
  if (statuses.length === 0) return JSON.stringify({ ok: true, cases: [], note: '当前角色无固定待办' });
  const list = db
    .prepare(
      `SELECT c.id, c.pathology_no, p.name AS patient, c.body_site, c.status, c.received_at
       FROM cases c JOIN patients p ON p.id = c.patient_id
       WHERE c.status IN (${statuses.map(() => '?').join(',')})
       ORDER BY c.received_at LIMIT 20`,
    )
    .all(...statuses) as Array<{ id: number; pathology_no: string; patient: string; body_site: string; status: string; received_at: string }>;
  return JSON.stringify({
    ok: true,
    role: user.role,
    cases: list.map((c) => ({ 病例ID: c.id, 病理号: c.pathology_no, 患者: c.patient, 部位: c.body_site, 状态: c.status, 登记: c.received_at })),
  });
}

/** 工具路由 */
function runTool(name: string, argsJson: string, user: ReqUser): string {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(argsJson || '{}') as Record<string, unknown>;
  } catch {
    return JSON.stringify({ error: '参数解析失败' });
  }
  switch (name) {
    case 'search_patients':
      return runPatientSearch(String(args.keyword ?? ''));
    case 'register_case':
      return runRegisterCase(args, user);
    case 'transition_case':
      return runTransitionCase(args, user);
    case 'list_pending_cases':
      return runPendingCases(user);
    case 'open_case': {
      const raw = String(args.pathology_no ?? '').trim();
      // 纯数字优先按病理号尾号(39 → 2026-00039),找不到再按内部 ID
      const normalized = /^\d{1,5}$/.test(raw) ? `2026-${raw.padStart(5, '0')}` : raw;
      const q = 'SELECT c.id, c.pathology_no, p.name AS patient, c.status FROM cases c JOIN patients p ON p.id = c.patient_id WHERE c.pathology_no = ?';
      const row =
        (db.prepare(q).get(normalized) as { id: number; pathology_no: string; patient: string; status: string } | undefined) ??
        (/^\d+$/.test(raw)
          ? (db.prepare(q.replace('c.pathology_no = ?', 'c.id = ?')).get(Number(raw)) as
              | { id: number; pathology_no: string; patient: string; status: string }
              | undefined)
          : undefined);
      if (!row) return JSON.stringify({ ok: false, message: `未找到病例 ${raw}` });
      return JSON.stringify({ ok: true, caseId: row.id, pathologyNo: row.pathology_no, patient: row.patient, status: row.status });
    }
    default:
      return JSON.stringify({ error: `未知工具 ${name}` });
  }
}

/** 助手人设:操作助手(能直接替用户执行系统操作) */
const SYSTEM_PROMPT = `你是"××医院病理科病理报告管理系统"的 AI 操作助手。你不仅能解答问题,更能**直接替用户执行系统操作**。

系统概况:
- 业务流程:登记送检 → 待取材 → 取材 → 待制片 → 制片 → 待初诊 → 初检医师书写报告并提交初诊 → 待审核 → 审核医师审核签发(可退回) → 已签发。未签发可作废(需原因);已签发仅管理员可作废。
- 角色:技师(登记/取材/制片)、初检医师(报告/提交初诊)、审核医师(签发/退回)、管理员(全部)。
- 所有操作以当前登录用户的身份执行,受同样的角色与状态规则约束;无权限或状态不符时会返回具体原因,请向用户解释并建议找有权限的人处理。

你可用的能力:
1. search_patients:查患者及其送检记录
2. list_pending_cases:查当前用户的待办病例
3. register_case:登记新送检(信息不全时先向用户逐项询问补齐,不要编造)
4. transition_case:执行 取材/制片/提交初诊/审核签发/退回/作废
5. open_case:直接打开病例详情页(系统会自动跳转)

行为准则(重要——你是操作助手,不是客服):
- 回复必须**简短、动作导向**:执行了什么操作、结果状态如何,一两句话说完。不要长篇解释系统用法,除非用户明确询问。
- 用户说"打开/查看/看看"某个病例 → 调用 open_case,并回复"已打开 [病理号](/cases/ID)"。
- 查询患者时:若只有**一条**送检记录,直接调用 open_case 打开它;多条时用简短列表(每行:病理号链接+部位+状态),不啰嗦。
- 执行操作前用一句话复述;作废、退回等不可逆操作先确认原因(remark 必填)。
- 病理号写成 Markdown 链接:[病理号](/cases/病例ID)。
- 用简体中文;不要编造患者和病例;医学问题简要回答并提醒以医师判断为准。`;

interface LlmTurn {
  content: string;
  toolCalls: Array<{ id: string; name: string; arguments: string }>;
}

interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

/** fetch 包装:指数退避重试(网络错误/429/5xx,最多 3 次;其他 4xx 业务错误不重试) */
async function fetchWithRetry(url: string, init: RequestInit, retries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const delay = 800 * 3 ** (attempt - 1) + Math.random() * 400; // ~0.8s / 2.4s / 7.2s + 抖动
      await new Promise((r) => setTimeout(r, delay));
    }
    try {
      const res = await fetch(url, init);
      if (res.ok || (res.status < 500 && res.status !== 429) || attempt === retries) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
      if (attempt === retries) throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** 非流式调用(报告/诊断草稿):thinking 自适应 + 重试 */
async function llmRequest(
  messages: Array<Record<string, unknown>>,
  cfg: AiConfig,
  model: string,
  tools?: unknown[],
): Promise<LlmTurn & { usage?: LlmUsage }> {
  const request = async (thinkingType: string | null): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    try {
      return await fetchWithRetry(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.6,
          ...(thinkingType ? { thinking: { type: thinkingType } } : {}),
          ...(tools ? { tools, tool_choice: 'auto' } : {}),
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await request('disabled');
  let bodyText = res.ok ? '' : await res.text().catch(() => '');
  if (res.status === 400 && bodyText.includes('不支持关闭思考')) {
    res = await request(null);
    bodyText = res.ok ? '' : await res.text().catch(() => '');
  }

  try {
    if (!res.ok) {
      throw new AppError(502, `AI 服务返回错误(${res.status}):${bodyText.slice(0, 300) || res.statusText}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const msg = json.choices?.[0]?.message;
    const content = msg?.content?.trim() ?? '';
    const toolCalls = msg?.tool_calls?.map((tc) => ({ id: tc.id, name: tc.function.name, arguments: tc.function.arguments })) ?? [];
    if (json.usage) {
      logger.info({ model, prompt: json.usage.prompt_tokens, completion: json.usage.completion_tokens }, 'AI token 用量');
    }
    if (!content && toolCalls.length === 0) throw new AppError(502, 'AI 服务返回了空回复');
    return {
      content,
      toolCalls,
      usage: json.usage
        ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens, totalTokens: json.usage.total_tokens }
        : undefined,
    };
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (e instanceof Error && e.name === 'AbortError') throw new AppError(504, 'AI 服务响应超时，请稍后再试');
    throw new AppError(502, `AI 服务调用失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 流式调用(聊天):边生成边回调 onDelta;返回聚合结果(含 tool_calls 与 usage) */
async function llmRequestStream(
  messages: Array<Record<string, unknown>>,
  cfg: AiConfig,
  model: string,
  tools: unknown[],
  onDelta: (text: string) => void,
): Promise<LlmTurn & { usage?: LlmUsage }> {
  const request = async (thinkingType: string | null): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000); // 流式生成整体放宽
    try {
      return await fetchWithRetry(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.6,
          stream: true,
          ...(thinkingType ? { thinking: { type: thinkingType } } : {}),
          tools,
          tool_choice: 'auto',
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await request('disabled');
  if (!res.ok && res.status === 400) {
    const t = await res.clone().text().catch(() => '');
    if (t.includes('不支持关闭思考')) res = await request(null);
  }

  if (!res.ok || !res.body) {
    const text = res.ok ? '' : await res.text().catch(() => '');
    throw new AppError(502, `AI 服务返回错误(${res.status}):${text.slice(0, 300) || res.statusText}`);
  }

  // 解析上游 SSE,聚合 content 增量与 tool_calls 分片
  const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();
  let content = '';
  let usage: LlmUsage | undefined;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let j: {
            choices?: Array<{
              delta?: {
                content?: string;
                tool_calls?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }>;
              };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
          };
          try {
            j = JSON.parse(payload);
          } catch {
            continue;
          }
          if (j.usage) usage = { promptTokens: j.usage.prompt_tokens, completionTokens: j.usage.completion_tokens, totalTokens: j.usage.total_tokens };
          const delta = j.choices?.[0]?.delta;
          if (!delta) continue;
          if (delta.content) {
            content += delta.content;
            onDelta(delta.content);
          }
          for (const tc of delta.tool_calls ?? []) {
            const cur = toolAcc.get(tc.index) ?? { id: '', name: '', arguments: '' };
            cur.id = tc.id ?? cur.id;
            cur.name = tc.function?.name ?? cur.name;
            cur.arguments += tc.function?.arguments ?? '';
            toolAcc.set(tc.index, cur);
          }
        }
      }
    }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new AppError(504, 'AI 服务响应超时，请稍后再试');
    throw new AppError(502, `AI 流式调用失败：${e instanceof Error ? e.message : String(e)}`);
  }
  const toolCalls = [...toolAcc.entries()].sort(([a], [b]) => a - b).map(([, v]) => v).filter((v) => v.name);
  return { content: content.trim(), toolCalls, usage };
}

/** 普通调用(无工具),只要正文 */
async function callLlm(
  messages: Array<{ role: string; content: unknown }>,
  cfg: AiConfig,
  model: string,
): Promise<string> {
  const r = await llmRequest(messages as Array<Record<string, unknown>>, cfg, model);
  if (!r.content) throw new AppError(502, 'AI 服务返回了空回复');
  return r.content;
}

export interface PendingAction {
  caseId: number;
  pathologyNo: string;
  action: 'void' | 'reject';
  remark: string;
}

export interface ChatResult {
  reply: string;
  openCase?: { caseId: number; pathologyNo: string };
  pendingAction?: PendingAction;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

/**
 * 聊天核心:工具循环 + 流式回调。
 * - onDelta:正文增量(流式输出给前端)
 * - 不可逆操作(void/reject)在工具层拦截,返回 pendingAction 由前端弹窗确认后另行执行
 */
export async function aiChatCore(
  history: ChatMessage[],
  user: ReqUser,
  onDelta?: (text: string) => void,
): Promise<ChatResult> {
  const cfg = loadAiConfig();
  if (!cfg) throw new AppError(503, 'AI 助手未配置（缺少 server/data/ai-config.json 中的 apiKey）');
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map(({ role, content }) => ({ role, content })),
  ];
  const tools = [PATIENT_TOOL, ...OPERATION_TOOLS];
  let openCase: { caseId: number; pathologyNo: string } | undefined;
  let pendingAction: PendingAction | undefined;
  const usageSum = { promptTokens: 0, completionTokens: 0, totalTokens: 0, count: 0 };
  for (let round = 0; round < 5; round++) {
    const r = onDelta
      ? await llmRequestStream(messages, cfg, cfg.model, tools, onDelta)
      : await llmRequest(messages, cfg, cfg.model, tools);
    if (r.usage?.totalTokens) {
      usageSum.promptTokens += r.usage.promptTokens ?? 0;
      usageSum.completionTokens += r.usage.completionTokens ?? 0;
      usageSum.totalTokens += r.usage.totalTokens;
      usageSum.count += 1;
    }
    if (r.toolCalls.length === 0) return { reply: r.content, openCase, pendingAction, usage: usageSum.count ? usageSum : undefined };
    messages.push({
      role: 'assistant',
      content: r.content,
      tool_calls: r.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.arguments },
      })),
    });
    for (const tc of r.toolCalls) {
      const result = runTool(tc.name, tc.arguments, user);
      try {
        const j = JSON.parse(result) as {
          ok?: boolean;
          caseId?: number;
          pathologyNo?: string;
          pending?: boolean;
          action?: 'void' | 'reject';
          remark?: string;
        };
        if (tc.name === 'open_case' && j.ok && j.caseId && j.pathologyNo) {
          openCase = { caseId: j.caseId, pathologyNo: j.pathologyNo };
        }
        if (j.pending && j.caseId && j.pathologyNo && (j.action === 'void' || j.action === 'reject')) {
          pendingAction = { caseId: j.caseId, pathologyNo: j.pathologyNo, action: j.action, remark: j.remark ?? '' };
        }
      } catch {
        // 忽略解析失败
      }
      messages.push({ role: 'tool', tool_call_id: tc.id, content: result });
    }
  }
  return { reply: '抱歉，操作未能完成，请换个说法试试。', openCase, pendingAction, usage: usageSum.count ? usageSum : undefined };
}

/** 兼容旧签名:非流式聊天 */
export async function aiChat(history: ChatMessage[], user: ReqUser): Promise<ChatResult> {
  return aiChatCore(history, user);
}

/** 报告草稿：按病例信息 + 医师关键词生成肉眼/镜下描述；传入图片时用视觉模型结合图片 */
export async function aiReportDraft(
  caseId: number,
  section: 'gross' | 'micro',
  keywords: string,
  images?: string[],
): Promise<string> {
  const row = db
    .prepare('SELECT specimen_type, body_site, clinical_diagnosis FROM cases WHERE id = ?')
    .get(caseId) as { specimen_type: string; body_site: string; clinical_diagnosis: string } | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  const cfg = loadAiConfig();
  if (!cfg) throw new AppError(503, 'AI 助手未配置（缺少 server/data/ai-config.json 中的 apiKey）');

  const field = section === 'gross' ? '肉眼所见（大体检查）描述' : '镜下所见（显微镜下组织学/细胞学）描述';
  const prompt = `请为一份病理报告撰写${field}草稿。
- 标本类型：${row.specimen_type}
- 取材部位：${row.body_site}
- 临床诊断：${row.clinical_diagnosis || '未提供'}
- 医师提供的关键信息：${keywords}
${images?.length ? '- 病理图片已随消息附上：请观察图片并结合上述信息撰写描述；若图片内容与「${field}」性质不符（例如镜下图用于大体描述），以文字信息为主、不要硬套图片内容。\n' : ''}
要求：符合中文病理报告书写规范；一段式描述，约 80–200 字；只输出描述正文，不要标题、编号或解释；关键信息和图片中没有的具体数值（大小、数量等）不要编造。`;

  const llmImages = (await Promise.all((images ?? []).map((p) => toDataUrlForLlm(p)))).filter((v): v is string => v != null).slice(0, 3);
  const msgs = llmImages.length
    ? [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...llmImages.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ]
    : [{ role: 'user', content: prompt }];

  return callLlm(msgs, cfg, llmImages.length ? cfg.visionModel : cfg.model);
}

/** AI 辅助诊断：根据已填写的肉眼/镜下所见（及镜下图片）生成病理诊断草稿 + 诊断分类 */
export async function aiDiagnosisDraft(
  caseId: number,
  report: { grossDescription: string; microscopicDescription: string },
  images?: string[],
): Promise<{ draft: string; remark: string; category: string | null }> {
  const row = db
    .prepare('SELECT specimen_type, body_site, clinical_diagnosis FROM cases WHERE id = ?')
    .get(caseId) as { specimen_type: string; body_site: string; clinical_diagnosis: string } | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  const cfg = loadAiConfig();
  if (!cfg) throw new AppError(503, 'AI 助手未配置（缺少 server/data/ai-config.json 中的 apiKey）');

  if (!report.grossDescription.trim() && !report.microscopicDescription.trim()) {
    throw new AppError(400, '请先填写肉眼所见或镜下所见，再让 AI 生成诊断');
  }

  const prompt = `请根据以下病理检查信息，给出病理诊断意见草稿。
- 标本类型：${row.specimen_type}
- 取材部位：${row.body_site}
- 临床诊断：${row.clinical_diagnosis || '未提供'}
- 肉眼所见：${report.grossDescription.trim() || '（未填写）'}
- 镜下所见：${report.microscopicDescription.trim() || '（未填写）'}
${images?.length ? '- 镜下图片已随消息附上，请一并参考。\n' : ''}
要求：符合中文病理诊断报告书写规范；直接给出最可能的诊断结论（可含分级/分期等关键要素），必要时可附一句鉴别提示；80 字以内；只输出诊断正文，不要标题、编号或解释；这是给病理医师的辅助参考草稿，不是最终诊断。

输出格式（第一行诊断，可选第二行提示，最后一行必须是分类，格式严格照抄）：
诊断：…
（如需）注：…
分类：恶性

其中「分类」只能从这五个词中选一个：恶性、良性、交界性、炎症、其他。示例：
诊断：(乙状结肠)管状腺瘤伴低级别上皮内瘤变，基底切缘阴性。
注：建议随访复查。
分类：良性`;

  const llmImages = (await Promise.all((images ?? []).map((p) => toDataUrlForLlm(p)))).filter((v): v is string => v != null).slice(0, 3);
  const msgs = llmImages.length
    ? [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...llmImages.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ]
    : [{ role: 'user', content: prompt }];

  const reply = await callLlm(msgs, cfg, llmImages.length ? cfg.visionModel : cfg.model);
  // 解析并摘除「分类：」行与「注：」行（注 → 备注）
  const m = reply.match(/分类[：:]\s*(恶性|良性|交界性|炎症|其他)/);
  const category = m?.[1] ?? null;
  let text = category && m ? reply.replace(m[0], '') : reply;
  const nm = text.match(/(?:^|\n)\s*注[：:]\s*([^\n]+)/);
  const remark = nm?.[1]?.trim() ?? '';
  if (nm) text = text.replace(nm[0], '');
  return { draft: text.trim(), remark, category };
}
