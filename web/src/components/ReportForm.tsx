import { Form, Image, Input, Select, Space, Typography, Upload } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useRef } from 'react';
import DiagnosisCategoryTag from './DiagnosisCategoryTag';
import { toast } from './MessageBridge';
import { DIAGNOSIS_CATEGORIES } from '../constants';
import { compressImage } from '../utils/image';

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
    <Upload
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
        compressImage(file, 1000, 0.85)
          .then((dataUrl) => {
            const next = [...latest.current, dataUrl].slice(0, MAX_IMAGES);
            latest.current = next;
            onChange(next);
          })
          .catch(() => toast().error('图片处理失败，请换一张试试'));
        return false; // 阻止自动上传，仅本地处理
      }}
      onRemove={(file) => onChange(value.filter((_, i) => String(i) !== file.uid))}
    >
      {value.length < MAX_IMAGES && (
        <div>
          <PlusOutlined />
          <div style={{ marginTop: 4, fontSize: 12 }}>上传</div>
        </div>
      )}
    </Upload>
  );
}

/** 详情页报告编辑区：受控组件，readOnly 态全部禁用 */
export default function ReportForm({
  value,
  onChange,
  readOnly,
}: {
  value: ReportFormValue;
  onChange: (v: ReportFormValue) => void;
  readOnly: boolean;
}) {
  const set = (patch: Partial<ReportFormValue>) => onChange({ ...value, ...patch });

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
      <Form.Item
        label="肉眼所见"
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
      <Form.Item label="镜下所见" style={{ marginBottom: 0 }}>
        <Input.TextArea
          value={value.microscopicDescription}
          onChange={(e) => set({ microscopicDescription: e.target.value })}
          readOnly={readOnly}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder={readOnly ? '' : '显微镜下组织学/细胞学描述'}
        />
      </Form.Item>
      {imageArea(value.microImages, 'microImages')}
      <Form.Item label={<span>病理诊断<span style={{ color: '#ff4d4f' }}> *</span></span>} style={{ marginBottom: 12 }}>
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
    </Form>
  );
}
