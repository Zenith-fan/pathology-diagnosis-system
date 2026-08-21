import { AutoComplete, Form, Input, InputNumber, Radio, Segmented, Space } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { suggestPatients } from '../api/patients';
import { AGE_UNITS } from '../constants';
import type { Patient } from '../types';

export interface PatientPickerValue {
  patientId?: number;
  newPatient?: { name: string; gender: string; age: number; age_unit?: string };
}

/** 登记页患者选择：搜索既有患者（姓名/住院号）或内联新建 */
export default function PatientPicker({ value, onChange }: { value?: PatientPickerValue; onChange?: (v: PatientPickerValue) => void }) {
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [keyword, setKeyword] = useState('');
  const [options, setOptions] = useState<Patient[]>([]);

  const val = value ?? {};
  const selected = useMemo(() => options.find((o) => o.id === val.patientId), [options, val.patientId]);

  useEffect(() => {
    if (mode !== 'existing' || !keyword.trim()) {
      setOptions([]);
      return;
    }
    const timer = setTimeout(() => {
      suggestPatients(keyword.trim())
        .then((r) => setOptions(r.list))
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [keyword, mode]);

  const switchMode = (m: 'existing' | 'new') => {
    setMode(m);
    setKeyword('');
    onChange?.(m === 'new' ? { newPatient: { name: '', gender: '男', age: 40, age_unit: '岁' } } : {});
  };

  if (mode === 'new') {
    return (
      <Space wrap align="start">
        <Segmented value={mode} options={[{ label: '选择既有患者', value: 'existing' }, { label: '新建患者', value: 'new' }]} onChange={(v) => switchMode(v as 'existing' | 'new')} />
        <Form.Item name={['newPatient', 'name']} rules={[{ required: true, message: '请填写姓名' }]} style={{ marginBottom: 0 }}>
          <Input placeholder="姓名" style={{ width: 110 }} />
        </Form.Item>
        <Form.Item name={['newPatient', 'gender']} initialValue="男" rules={[{ required: true }]} style={{ marginBottom: 0 }}>
          <Radio.Group options={[{ label: '男', value: '男' }, { label: '女', value: '女' }]} optionType="button" size="small" />
        </Form.Item>
        <Space.Compact>
          <Form.Item name={['newPatient', 'age']} rules={[{ required: true, message: '请填写年龄' }]} style={{ marginBottom: 0 }}>
            <InputNumber placeholder="年龄" min={0} max={150} style={{ width: 90 }} />
          </Form.Item>
          <Form.Item name={['newPatient', 'age_unit']} initialValue="岁" style={{ marginBottom: 0 }}>
            <Radio.Group options={AGE_UNITS.map((u) => ({ label: u, value: u }))} optionType="button" size="small" />
          </Form.Item>
        </Space.Compact>
      </Space>
    );
  }

  return (
    <Space direction="vertical" size={4} style={{ width: '100%' }}>
      <Segmented value={mode} options={[{ label: '选择既有患者', value: 'existing' }, { label: '新建患者', value: 'new' }]} onChange={(v) => switchMode(v as 'existing' | 'new')} />
      <AutoComplete
        value={selected ? `${selected.name}（${selected.gender} ${selected.age}${selected.age_unit}）` : keyword}
        options={options.map((p) => ({
          value: String(p.id),
          label: `${p.name}（${p.gender} ${p.age}${p.age_unit}）`,
          patient: p,
        }))}
        onSearch={(text) => {
          setKeyword(text);
          if (val.patientId) onChange?.({});
        }}
        onSelect={(_v, option) => {
          const p = (option as { patient: Patient }).patient;
          setKeyword(p.name);
          setOptions([p]);
          onChange?.({ patientId: p.id });
        }}
        placeholder="输入患者姓名或住院号/门诊号搜索（至少 2 个字符）"
        style={{ width: 360 }}
        allowClear
      />
    </Space>
  );
}
