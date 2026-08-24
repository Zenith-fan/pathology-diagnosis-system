import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db';
import { dataDir } from '../db/paths';
import { AppError } from '../middleware/error';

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

/** 助手人设：内置系统说明，能回答操作类问题 */
const SYSTEM_PROMPT = `你是"××医院病理科病理报告管理系统"内置的 AI 小助手,帮助用户解答系统使用问题。

系统概况:
- 业务流程:登记送检(技师) → 待取材 → 取材 → 待制片 → 制片 → 待初诊 → 初检医师书写报告并提交初诊 → 待审核 → 审核医师审核签发(可退回初检,需填原因) → 已签发 → 打印 A5 报告单。任意未签发状态可作废(需填原因);已签发仅管理员可作废。
- 角色:技师(登记/取材/制片)、初检医师(书写报告/提交初诊)、审核医师(审核签发/退回)、管理员(全部操作)。
- 报告编辑权限:待初诊状态仅初检医师和管理员可写;待审核状态初检医师/审核医师/管理员可写;其他状态不可编辑(这是"报告无法填写"的最常见原因)。
- 页面:工作台(统计看板)、标本管理(有效病例列表)、作废病例(归档)、患者管理、统计看板、个人中心(账号管理:基本信息/安全设置/我的动态/注销账号)。
- 登录:账号框支持工号/手机号/邮箱 + 密码,或手机号/邮箱 + 验证码(演示模式验证码直接显示在页面上);支持自助注册(可选全部角色)和找回密码。
- 报告支持配图:肉眼所见、镜下所见每栏最多 6 张图片,自动压缩;打印报告单含图片。

回答要求:用简体中文,简洁友好,优先解答系统操作问题;不要编造系统中不存在的功能;涉及医学专业问题可简要回答但提醒以医师判断为准。`;

async function callLlm(
  messages: Array<{ role: string; content: unknown }>,
  cfg: AiConfig,
  model: string,
): Promise<string> {
  /** 常思型模型(如 glm-5.3)不支持 disabled,报错后改为不传 thinking 参数重试 */
  const request = async (thinkingType: string | null): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      return await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        // 默认关闭深度思考:助手/草稿场景响应速度优先;null = 模型默认(常思模型)
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.6,
          ...(thinkingType ? { thinking: { type: thinkingType } } : {}),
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
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const reply = json.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new AppError(502, 'AI 服务返回了空回复');
    return reply;
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (e instanceof Error && e.name === 'AbortError') throw new AppError(504, 'AI 服务响应超时，请稍后再试');
    throw new AppError(502, `AI 服务调用失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 聊天：携带系统提示词 */
export async function aiChat(history: ChatMessage[]): Promise<string> {
  const cfg = loadAiConfig();
  if (!cfg) throw new AppError(503, 'AI 助手未配置（缺少 server/data/ai-config.json 中的 apiKey）');
  return callLlm([{ role: 'system', content: SYSTEM_PROMPT }, ...history], cfg, cfg.model);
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

  const msgs = images?.length
    ? [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...images.slice(0, 3).map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ]
    : [{ role: 'user', content: prompt }];

  return callLlm(msgs, cfg, images?.length ? cfg.visionModel : cfg.model);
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

  const msgs = images?.length
    ? [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...images.slice(0, 3).map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        },
      ]
    : [{ role: 'user', content: prompt }];

  const reply = await callLlm(msgs, cfg, images?.length ? cfg.visionModel : cfg.model);
  // 解析并摘除「分类：」行与「注：」行（注 → 备注）
  const m = reply.match(/分类[：:]\s*(恶性|良性|交界性|炎症|其他)/);
  const category = m?.[1] ?? null;
  let text = category && m ? reply.replace(m[0], '') : reply;
  const nm = text.match(/(?:^|\n)\s*注[：:]\s*([^\n]+)/);
  const remark = nm?.[1]?.trim() ?? '';
  if (nm) text = text.replace(nm[0], '');
  return { draft: text.trim(), remark, category };
}
