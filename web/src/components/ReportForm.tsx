import { Form, Input, Select, Space } from 'antd';
import DiagnosisCategoryTag from './DiagnosisCategoryTag';
import { DIAGNOSIS_CATEGORIES } from '../constants';

export interface ReportFormValue {
  grossDescription: string;
  microscopicDescription: string;
  diagnosis: string;
  remarks: string;
  diagnosisCategory: string | null;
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

  return (
    <Form layout="vertical" component="div">
      <Form.Item
        label="肉眼所见"
        style={{ marginBottom: 12 }}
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
      <Form.Item label="镜下所见" style={{ marginBottom: 12 }}>
        <Input.TextArea
          value={value.microscopicDescription}
          onChange={(e) => set({ microscopicDescription: e.target.value })}
          readOnly={readOnly}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder={readOnly ? '' : '显微镜下组织学/细胞学描述'}
        />
      </Form.Item>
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
