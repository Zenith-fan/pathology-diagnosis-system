import { Alert, Button, Card, Checkbox, Form, Image, Input, Modal, Select, Space, Typography, Upload } from 'antd';
import { DeleteOutlined, EyeOutlined, PlusOutlined, RobotOutlined } from '@ant-design/icons';
import { useRef, useState } from 'react';
import DiagnosisCategoryTag from './DiagnosisCategoryTag';
import { toast } from './MessageBridge';
import { DIAGNOSIS_CATEGORIES, REPORT_TEMPLATES, type ReportTemplate } from '../constants';
import { compressImage } from '../utils/image';
import { aiDiagnosisDraft, aiReportDraft } from '../api/ai';
import { autoReportDraft } from '../api/cases';

const { Text } = Typography;

export interface ReportFormValue {
  grossDescription: string;
  microscopicDescription: string;
  diagnosis: string;
  remarks: string;
  diagnosisCategory: string | null;
  grossImages: string[];
  microImages: string[];
}

const MAX_IMAGES = 6;

/** 报告栏目图片列表：编辑态上传/删除，只读态缩略图墙（点开大图） */
function ReportImageList({
  value,
  onChange,
  readOnly,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  readOnly: boolean;
}) {
  // 批量上传时 beforeUpload 闭包里的 value 是旧值，用 ref 同步最新列表避免丢图
  const latest = useRef(value);
  latest.current = value;
  // 编辑态点击 Upload 预览眼睛时的大图预览（antd 需显式接 onPreview）
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewSrc, setPreviewSrc] = useState('');

  if (readOnly) {
    if (value.length === 0) return null;
    return (
      <Image.PreviewGroup>
        <Space wrap size={8}>
          {value.map((src, i) => (
            <Image key={i} src={src} width={96} height={96} style={{ objectFit: 'cover', borderRadius: 4 }} />
          ))}
        </Space>
      </Image.PreviewGroup>
    );
  }
  return (
    <>
      <Upload
      className="report-image-upload"
      listType="picture-card"
      accept="image/*"
      multiple
      fileList={value.map((src, i) => ({ uid: String(i), name: `图${i + 1}`, status: 'done' as const, url: src }))}
      beforeUpload={(file) => {
        if (!file.type.startsWith('image/')) {
          toast().error('只能上传图片文件');
          return false;
        }
        if (file.size > 2 * 1024 * 1024) {
          toast().error('单张图片不能超过 2MB');
          return false;
        }
        if (latest.current.length >= MAX_IMAGES) {
          toast().warning(`每栏最多 ${MAX_IMAGES} 张图片`);
          return false;
        }
        compressImage(file, 1024, 0.8)
          .then((dataUrl) => {
            const next = [...latest.current, dataUrl].slice(0, MAX_IMAGES);
            latest.current = next;
            onChange(next);
          })
          .catch(() => toast().error('图片处理失败，请换一张试试'));
        return false; // 阻止自动上传，仅本地处理
      }}
      onRemove={(file) => onChange(value.filter((_, i) => String(i) !== file.uid))}
      itemRender={(_originNode, file) => (
        <div className="report-image-thumb">
          <img src={file.url} alt={file.name} />
          <span
            className="thumb-btn thumb-preview"
            title="预览大图"
            onClick={(e) => {
              e.stopPropagation();
              setPreviewSrc(file.url ?? '');
              setPreviewOpen(true);
            }}
          >
            <EyeOutlined />
          </span>
          <span
            className="thumb-btn thumb-remove"
            title="删除这张图"
            onClick={(e) => {
              e.stopPropagation();
              onChange(value.filter((_, i) => String(i) !== file.uid));
            }}
          >
            <DeleteOutlined />
          </span>
        </div>
      )}
    >
      {value.length < MAX_IMAGES && (
        <div>
          <PlusOutlined />
          <div style={{ marginTop: 4, fontSize: 12 }}>上传</div>
        </div>
      )}
    </Upload>
    {/* 隐藏大图预览容器：由 Upload 的 onPreview 触发 */}
    <Image
      wrapperStyle={{ display: 'none' }}
      src={previewSrc}
      preview={{
        visible: previewOpen,
        onVisibleChange: (v) => setPreviewOpen(v),
      }}
    />
    </>
  );
}

/** 详情页报告编辑区：受控组件，readOnly 态全部禁用；caseId 供 AI 草稿生成取病例信息 */
export default function ReportForm({
  value,
  onChange,
  readOnly,
  caseId,
  onAiDiagnosisApplied,
  onAutoDraftApplied,
}: {
  value: ReportFormValue;
  onChange: (v: ReportFormValue) => void;
  readOnly: boolean;
  caseId: number;
  /** 诊断草稿经 AI 填入时通知父组件(用于"AI 草稿,请核实"警示与提交确认) */
  onAiDiagnosisApplied?: (text: string) => void;
  /** 一键完整草稿回填后通知父组件来源与诊断文本 */
  onAutoDraftApplied?: (source: 'ai' | 'template', diagnosis: string) => void;
}) {
  const set = (patch: Partial<ReportFormValue>) => onChange({ ...value, ...patch });

  /* ---------- AI 辅助草稿（肉眼/镜下描述 + 辅助诊断） ---------- */
  const [draftState, setDraftState] = useState<{
    section: 'gross' | 'micro' | 'diagnosis';
    keywords: string;
    draft: string;
    useImages: boolean;
    category?: string | null;
    remark?: string;
  } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [autoDrafting, setAutoDrafting] = useState(false);
  const [autoDraftNotice, setAutoDraftNotice] = useState('');
  const [tplOpen, setTplOpen] = useState(false);

  const runAutoDraft = async () => {
    setAutoDrafting(true);
    try {
      const result = await autoReportDraft(caseId);
      onChange({
        ...value,
        grossDescription: result.grossDescription,
        microscopicDescription: result.microscopicDescription,
        diagnosis: result.diagnosis,
        remarks: result.remarks,
        diagnosisCategory: result.diagnosisCategory,
      });
      setAutoDraftNotice(
        result.notice ??
          (result.source === 'ai'
            ? '已生成 AI 报告草稿，请逐项核实、修改后再保存或提交。'
            : '已生成模板草稿，请按实际所见修改并核实。'),
      );
      onAutoDraftApplied?.(result.source, result.diagnosis);
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setAutoDrafting(false);
    }
  };

  const handleAutoDraft = () => {
    const hasContent = [
      value.grossDescription,
      value.microscopicDescription,
      value.diagnosis,
      value.remarks,
      value.diagnosisCategory ?? '',
    ].some((text) => text.trim());
    if (hasContent) {
      Modal.confirm({
        title: '当前报告已有内容',
        content: '一键生成将覆盖肉眼所见、镜下所见、病理诊断、诊断分类和备注（不会改动报告图片），确认继续？',
        okText: '覆盖并生成',
        cancelText: '取消',
        onOk: () => runAutoDraft(),
      });
    } else {
      void runAutoDraft();
    }
  };

  const applyTemplate = (tpl: ReportTemplate) => {
    const doApply = () => {
      set({ grossDescription: tpl.gross, microscopicDescription: tpl.micro });
      setTplOpen(false);
    };
    if (value.grossDescription.trim() || value.microscopicDescription.trim()) {
      Modal.confirm({
        title: '当前已有描述内容',
        content: `插入模板「${tpl.name}」将覆盖肉眼所见与镜下所见,确认?`,
        okText: '覆盖',
        cancelText: '取消',
        onOk: doApply,
      });
    } else doApply();
  };

  const sectionImages = (section: 'gross' | 'micro' | 'diagnosis'): string[] =>
    section === 'gross' ? value.grossImages : value.microImages;

  const generateDraft = async () => {
    if (!draftState) return;
    if (draftState.section !== 'diagnosis' && !draftState.keywords.trim()) {
      toast().warning('请先填写关键信息');
      return;
    }
    if (draftState.section === 'diagnosis' && !value.grossDescription.trim() && !value.microscopicDescription.trim()) {
      toast().warning('请先填写肉眼所见或镜下所见');
      return;
    }
    setDrafting(true);
    try {
      const imgs = draftState.useImages ? sectionImages(draftState.section).slice(0, 3) : undefined;
      const r =
        draftState.section === 'diagnosis'
          ? await aiDiagnosisDraft(
              caseId,
              { grossDescription: value.grossDescription, microscopicDescription: value.microscopicDescription },
              imgs,
            )
          : await aiReportDraft(caseId, draftState.section, draftState.keywords.trim(), imgs);
      setDraftState((s) =>
        s
          ? {
              ...s,
              draft: r.draft,
              ...(draftState.section === 'diagnosis'
                ? {
                    category: (r as { category?: string | null }).category ?? null,
                    remark: (r as { remark?: string }).remark ?? '',
                  }
                : {}),
            }
          : s,
      );
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setDrafting(false);
    }
  };

  const applyDraft = () => {
    if (!draftState || !draftState.draft.trim()) return;
    const key =
      draftState.section === 'gross'
        ? 'grossDescription'
        : draftState.section === 'micro'
          ? 'microscopicDescription'
          : 'diagnosis';
    const doFill = () => {
      // 诊断草稿同时带上 AI 建议的分类与备注
      if (draftState.section === 'diagnosis') {
        const patch: Partial<ReportFormValue> = { [key]: draftState.draft };
        if (draftState.category) patch.diagnosisCategory = draftState.category;
        if ((draftState.remark ?? '').trim()) patch.remarks = draftState.remark!.trim();
        set(patch);
        onAiDiagnosisApplied?.(draftState.draft);
      } else {
        set({ [key]: draftState.draft } as Partial<ReportFormValue>);
      }
      setDraftState(null);
    };
    if (value[key].trim() || (draftState.section === 'diagnosis' && (draftState.remark ?? '').trim() && value.remarks.trim())) {
      Modal.confirm({
        title: '当前字段已有内容',
        content: '确认用 AI 草稿覆盖原有内容吗？（诊断/备注中已有内容的相关字段会被替换）',
        okText: '覆盖',
        cancelText: '取消',
        onOk: doFill,
      });
    } else {
      doFill();
    }
  };

  const aiLink = (section: 'gross' | 'micro' | 'diagnosis', label = 'AI 辅助') =>
    !readOnly && (
      <a
        style={{ fontSize: 12, fontWeight: 400 }}
        onClick={() => setDraftState({ section, keywords: '', draft: '', useImages: sectionImages(section).length > 0 })}
      >
        <RobotOutlined /> {label}
      </a>
    );

  const imageArea = (images: string[], key: 'grossImages' | 'microImages') =>
    (images.length > 0 || !readOnly) && (
      <div style={{ marginBottom: 12 }}>
        <ReportImageList value={images} onChange={(v) => set({ [key]: v } as Partial<ReportFormValue>)} readOnly={readOnly} />
        {!readOnly && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            最多 {MAX_IMAGES} 张，单张 ≤2MB，保存时自动压缩
          </Text>
        )}
      </div>
    );

  return (
    <Form layout="vertical" component="div">
      {!readOnly && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
            padding: '10px 12px',
            background: '#f6faff',
            border: '1px solid #e6f0ff',
            borderRadius: 6,
          }}
        >
          <Button icon={<RobotOutlined />} loading={autoDrafting} onClick={handleAutoDraft}>
            一键生成报告草稿
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            根据病例信息生成完整草稿；不会自动保存、签发或覆盖报告图片，请务必人工核实。
          </Text>
        </div>
      )}
      {autoDraftNotice && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setAutoDraftNotice('')}
          message="报告草稿已填入"
          description={autoDraftNotice}
          style={{ marginBottom: 12 }}
        />
      )}
      <Form.Item
        label={
          <Space size={10}>
            肉眼所见 {aiLink('gross')}
            {!readOnly && (
              <a style={{ fontSize: 12, fontWeight: 400 }} onClick={() => setTplOpen(true)}>
                📋 插入模板
              </a>
            )}
          </Space>
        }
        style={{ marginBottom: 0 }}
        required={!readOnly}
      >
        <Input.TextArea
          value={value.grossDescription}
          onChange={(e) => set({ grossDescription: e.target.value })}
          readOnly={readOnly}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder={readOnly ? '' : '标本的肉眼观察描述：数量、大小、颜色、质地、切面等'}
        />
      </Form.Item>
      {imageArea(value.grossImages, 'grossImages')}
      <Form.Item
        label={
          <Space size={10}>
            镜下所见 {aiLink('micro')}
          </Space>
        }
        style={{ marginBottom: 0 }}
      >
        <Input.TextArea
          value={value.microscopicDescription}
          onChange={(e) => set({ microscopicDescription: e.target.value })}
          readOnly={readOnly}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder={readOnly ? '' : '显微镜下组织学/细胞学描述'}
        />
      </Form.Item>
      {imageArea(value.microImages, 'microImages')}
      <Form.Item
        label={
          <Space size={10}>
            <span>
              病理诊断<span style={{ color: '#ff4d4f' }}> *</span>
            </span>
            {aiLink('diagnosis', 'AI 辅助诊断')}
          </Space>
        }
        style={{ marginBottom: 12 }}
      >
        <Input.TextArea
          value={value.diagnosis}
          onChange={(e) => set({ diagnosis: e.target.value })}
          readOnly={readOnly}
          autoSize={{ minRows: 2, maxRows: 5 }}
          placeholder={readOnly ? '' : '最终病理诊断结论，提交初诊时必填'}
          style={{ fontWeight: 600 }}
        />
      </Form.Item>
      <Space size={16} align="start" wrap>
        <Form.Item label="诊断分类" style={{ marginBottom: 0 }}>
          <Space>
            <Select
              value={value.diagnosisCategory ?? undefined}
              onChange={(v) => set({ diagnosisCategory: v ?? null })}
              disabled={readOnly}
              allowClear
              placeholder="选择分类（统计用）"
              style={{ width: 150 }}
              options={DIAGNOSIS_CATEGORIES.map((c) => ({ label: c, value: c }))}
            />
            {value.diagnosisCategory && <DiagnosisCategoryTag category={value.diagnosisCategory} />}
          </Space>
        </Form.Item>
        <Form.Item label="备注" style={{ marginBottom: 0, minWidth: 420 }}>
          <Input
            value={value.remarks}
            onChange={(e) => set({ remarks: e.target.value })}
            readOnly={readOnly}
            placeholder={readOnly ? '' : '如：建议免疫组化进一步检测'}
          />
        </Form.Item>
      </Space>

      <Modal
        title={
          <Space>
            <RobotOutlined style={{ color: '#1677ff' }} />
            {draftState?.section === 'diagnosis'
              ? 'AI 辅助诊断'
              : `AI 辅助 · ${draftState?.section === 'gross' ? '肉眼所见' : '镜下所见'}`}
          </Space>
        }
        open={!!draftState}
        onCancel={() => setDraftState(null)}
        width={560}
        footer={[
          <Button key="cancel" onClick={() => setDraftState(null)}>
            取消
          </Button>,
          <Button key="gen" icon={<RobotOutlined />} loading={drafting} onClick={generateDraft}>
            生成草稿
          </Button>,
          <Button key="apply" type="primary" disabled={!draftState?.draft.trim()} onClick={applyDraft}>
            填入
          </Button>,
        ]}
      >
        {draftState?.section === 'diagnosis' ? (
          <div style={{ marginBottom: 8, fontSize: 13, color: '#555', background: '#f6f8fa', padding: '8px 10px', borderRadius: 6 }}>
            AI 将根据当前已填写的<b>肉眼所见 + 镜下所见</b>（及病例信息）生成病理诊断草稿。AI 仅为辅助参考，
            <span style={{ color: '#cf1322' }}>最终诊断须由病理医师确定</span>。
          </div>
        ) : (
          <>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#888' }}>
              用一两句话描述观察要点（AI 会结合病例的标本类型/取材部位/临床诊断生成描述，可编辑后再填入）：
            </div>
            <Input
              value={draftState?.keywords ?? ''}
              onChange={(e) => setDraftState((s) => (s ? { ...s, keywords: e.target.value } : s))}
              maxLength={200}
              showCount
              placeholder={
                draftState?.section === 'gross'
                  ? '如：组织3块，最大者2cm×1.5cm，切面灰白质韧，边界尚清'
                  : '如：异型细胞呈巢团状浸润性生长，核分裂象易见，间质纤维增生'
              }
            />
          </>
        )}
        {draftState && sectionImages(draftState.section).length > 0 && (
          <div style={{ marginTop: 8 }}>
            <Checkbox
              checked={draftState.useImages}
              onChange={(e) => setDraftState((s) => (s ? { ...s, useImages: e.target.checked } : s))}
            >
              参考已上传的{draftState.section === 'gross' ? '' : '镜下'}图片（{sectionImages(draftState.section).length}{' '}
              张，将使用视觉模型识别图片内容）
            </Checkbox>
          </div>
        )}
        {draftState?.section === 'diagnosis' && draftState.category && (
          <div style={{ marginTop: 12 }}>
            <Text type="secondary" style={{ fontSize: 12, marginRight: 8 }}>
              AI 建议分类（填入时自动选中，可手动改）：
            </Text>
            <DiagnosisCategoryTag category={draftState.category} />
          </div>
        )}
        {draftState?.draft && (
          <>
            <div style={{ margin: '12px 0 6px', fontSize: 12, color: '#888' }}>草稿（可修改）：</div>
            <Input.TextArea
              value={draftState.draft}
              onChange={(e) => setDraftState((s) => (s ? { ...s, draft: e.target.value } : s))}
              autoSize={{ minRows: 4, maxRows: 10 }}
            />
            {draftState.section === 'diagnosis' && (
              <>
                <div style={{ margin: '12px 0 6px', fontSize: 12, color: '#888' }}>
                  备注（填入「备注」字段，可清空后不填）：
                </div>
                <Input
                  value={draftState.remark ?? ''}
                  onChange={(e) => setDraftState((s) => (s ? { ...s, remark: e.target.value } : s))}
                  maxLength={200}
                  placeholder="AI 从「注：」行提取的建议，清空则不写入备注"
                />
              </>
            )}
          </>
        )}
      </Modal>

      <Modal title="报告模板库" open={tplOpen} onCancel={() => setTplOpen(false)} footer={null} width={620}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {REPORT_TEMPLATES.map((tpl) => (
            <Card
              key={tpl.key}
              size="small"
              hoverable
              onClick={() => applyTemplate(tpl)}
              styles={{ body: { padding: '8px 10px' } }}
            >
              <div style={{ fontWeight: 600 }}>
                {tpl.name} <Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>({tpl.category})</Text>
              </div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {tpl.gross.slice(0, 40)}…
              </Text>
            </Card>
          ))}
        </div>
        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 10 }}>
          点击模板将填充肉眼所见与镜下所见(已有内容会先确认);X 为占位符,请按实际替换。
        </Text>
      </Modal>
    </Form>
  );
}
