import { Form, Input, InputNumber, Radio, AutoComplete, Card, Button, Space, Select } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { createCase } from '../../api/cases';
import PatientPicker from '../../components/PatientPicker';
import PageHero from '../../components/PageHero';
import { toast } from '../../components/MessageBridge';
import { fetchMeta } from '../../api/auth';
import { SPECIMEN_TYPES, VISIT_TYPES } from '../../constants';
import type { Meta } from '../../types';

interface CaseFormValues {
  visitType: '住院' | '门诊';
  visitNo: string;
  department: string;
  submittingDoctor: string;
  specimenType: string;
  bodySite: string;
  specimenCount: number;
  clinicalDiagnosis?: string;
  newPatient?: { name: string; gender: string; age: number; age_unit?: string };
}

export default function CaseNewPage() {
  const navigate = useNavigate();
  const [form] = Form.useForm<CaseFormValues>();
  const [patientId, setPatientId] = useState<number | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [deptOptions, setDeptOptions] = useState<string[]>([]);

  useEffect(() => {
    fetchMeta().then((m) => {
      setMeta(m);
      setDeptOptions(m.departments);
    });
  }, []);

  const onFinish = async (values: CaseFormValues) => {
    if (!patientId && !values.newPatient?.name) {
      toast().error('请选择既有患者或填写新患者信息');
      return;
    }
    setSubmitting(true);
    try {
      const detail = await createCase({
        patientId,
        newPatient: patientId ? undefined : values.newPatient,
        visitType: values.visitType,
        visitNo: values.visitNo.trim(),
        department: values.department.trim(),
        submittingDoctor: values.submittingDoctor.trim(),
        specimenType: values.specimenType,
        bodySite: values.bodySite.trim(),
        specimenCount: values.specimenCount,
        clinicalDiagnosis: values.clinicalDiagnosis?.trim() || '',
      });
      toast().success(`登记成功，病理号 ${detail.caseRow.pathology_no}`);
      navigate(`/cases/${detail.caseRow.id}`);
    } catch {
      // 错误提示由 api/client 统一处理
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHero
        eyebrow="NEW CASE · 登记送检"
        title="登记一例新标本"
        desc="选择既有患者或新建患者，填写送检信息后生成唯一病理号，进入取材与制片流程。"
      />
      <Card
      title="登记送检"
      extra={
        <Button onClick={() => navigate('/cases')}>
          返回列表
        </Button>
      }
      styles={{ body: { paddingTop: 16 } }}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        initialValues={{ visitType: '住院', specimenCount: 1, specimenType: '常规石蜡' }}
        style={{ maxWidth: 760 }}
      >
        <Card type="inner" title="患者信息" size="small" style={{ marginBottom: 12 }}>
          <PatientPicker value={{ patientId }} onChange={(v) => setPatientId(v.patientId)} />
        </Card>

        <Card type="inner" title="送检信息" size="small" style={{ marginBottom: 12 }}>
          <Space size={16} wrap>
            <Form.Item name="visitType" label="就诊类型" rules={[{ required: true }]}>
              <Radio.Group options={VISIT_TYPES.map((v) => ({ label: v, value: v }))} optionType="button" />
            </Form.Item>
            <Form.Item name="visitNo" label="住院号/门诊号" rules={[{ required: true, message: '请填写住院号/门诊号' }]}>
              <Input placeholder="如 Z20260123" style={{ width: 180 }} />
            </Form.Item>
            <Form.Item name="department" label="送检科室" rules={[{ required: true, message: '请填写送检科室' }]}>
              <AutoComplete
                options={deptOptions.map((d) => ({ value: d }))}
                placeholder="如 胃肠外科"
                style={{ width: 160 }}
                onSearch={(text) => {
                  const t = text.trim();
                  setDeptOptions(t ? (meta?.departments ?? []).filter((d) => d.includes(t)) : (meta?.departments ?? []));
                }}
              />
            </Form.Item>
            <Form.Item name="submittingDoctor" label="送检医生" rules={[{ required: true, message: '请填写送检医生' }]}>
              <Input placeholder="如 刘志远" style={{ width: 140 }} />
            </Form.Item>
          </Space>
        </Card>

        <Card type="inner" title="标本信息" size="small" style={{ marginBottom: 16 }}>
          <Space size={16} wrap>
            <Form.Item name="specimenType" label="标本类型" rules={[{ required: true }]}>
              <Select options={SPECIMEN_TYPES.map((t) => ({ label: t, value: t }))} style={{ width: 130 }} />
            </Form.Item>
            <Form.Item name="bodySite" label="取材部位" rules={[{ required: true, message: '请填写取材部位' }]}>
              <Input placeholder="如 胃窦小弯侧" style={{ width: 200 }} />
            </Form.Item>
            <Form.Item name="specimenCount" label="标本数量" rules={[{ required: true, message: '请填写数量' }]}>
              <InputNumber min={1} max={200} style={{ width: 90 }} />
            </Form.Item>
            <Form.Item name="clinicalDiagnosis" label="临床诊断">
              <Input placeholder="如 胃占位病变" style={{ width: 220 }} />
            </Form.Item>
          </Space>
        </Card>

        <Space>
          <Button type="primary" htmlType="submit" loading={submitting}>
            提交登记
          </Button>
          <Button onClick={() => form.resetFields()}>重置</Button>
        </Space>
      </Form>
      </Card>
    </div>
  );
}
