import { Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import {
  addIhc,
  addSpecimen,
  deleteIhc,
  deleteSpecimen,
  fetchIhc,
  fetchSpecimens,
  updateIhc,
  updateSpecimen,
  type IhcRow,
  type SpecimenRow,
} from '../api/cases';
import { toast } from './MessageBridge';

const { Text } = Typography;

/**
 * 病例扩展面板:标本(取材号/蜡块号/切片号)+ 免疫组化结果。
 * editable 时可增删改;只读时仅展示。
 */
export default function CaseExtrasPanel({ caseId, editable, showIhc }: { caseId: number; editable: boolean; showIhc: boolean }) {
  const [specimens, setSpecimens] = useState<SpecimenRow[]>([]);
  const [ihc, setIhc] = useState<IhcRow[]>([]);
  const [specModal, setSpecModal] = useState<SpecimenRow | 'new' | null>(null);
  const [ihcModal, setIhcModal] = useState<IhcRow | 'new' | null>(null);
  const [specForm] = Form.useForm<SpecimenRow>();
  const [ihcForm] = Form.useForm<IhcRow>();
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    fetchSpecimens(caseId).then((r) => setSpecimens(r.list));
    fetchIhc(caseId).then((r) => setIhc(r.list));
  }, [caseId]);

  useEffect(() => {
    load();
  }, [load]);

  const saveSpec = async (v: SpecimenRow) => {
    setSaving(true);
    try {
      if (specModal === 'new') await addSpecimen(caseId, v);
      else await updateSpecimen(caseId, (specModal as SpecimenRow).id, v);
      toast().success('已保存');
      setSpecModal(null);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setSaving(false);
    }
  };

  const saveIhc = async (v: IhcRow) => {
    setSaving(true);
    try {
      if (ihcModal === 'new') await addIhc(caseId, v);
      else await updateIhc(caseId, (ihcModal as IhcRow).id, v);
      toast().success('已保存');
      setIhcModal(null);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Card
        title="取材信息(标本 / 蜡块 / 切片)"
        extra={
          editable && (
            <Button size="small" icon={<PlusOutlined />} onClick={() => { specForm.resetFields(); setSpecModal('new'); }}>
              添加标本
            </Button>
          )
        }
        styles={{ body: { paddingTop: 12 } }}
      >
        <Table<SpecimenRow>
          size="small"
          bordered
          rowKey="id"
          dataSource={specimens}
          pagination={false}
          columns={[
            { title: '取材号', dataIndex: 'specimen_no', width: 80 },
            { title: '蜡块号', dataIndex: 'block_no', width: 130, render: (v) => v || <Text type="secondary">待编</Text> },
            { title: '切片号', dataIndex: 'slide_no', width: 130, render: (v) => v || <Text type="secondary">待编</Text> },
            { title: '取材部位', dataIndex: 'site', ellipsis: true },
            { title: '备注', dataIndex: 'note', ellipsis: true, render: (v) => v || '-' },
            ...(editable
              ? [
                  {
                    title: '操作',
                    width: 110,
                    render: (_: unknown, row: SpecimenRow) => (
                      <Space size={8}>
                        <a onClick={() => { specForm.setFieldsValue(row); setSpecModal(row); }}>编辑</a>
                        <Popconfirm title="删除该标本记录?" onConfirm={() => { deleteSpecimen(caseId, row.id).then(load); }}>
                          <a style={{ color: '#cf1322' }}>删除</a>
                        </Popconfirm>
                      </Space>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {showIhc && (
        <Card
          title="免疫组化结果"
          style={{ marginTop: 12 }}
          extra={
            editable && (
              <Button size="small" icon={<PlusOutlined />} onClick={() => { ihcForm.resetFields(); setIhcModal('new'); }}>
                添加抗体
              </Button>
            )
          }
          styles={{ body: { paddingTop: 12 } }}
        >
          <Table<IhcRow>
            size="small"
            bordered
            rowKey="id"
            dataSource={ihc}
            pagination={false}
            columns={[
              { title: '抗体', dataIndex: 'antibody', width: 110 },
              { title: '阳性率', dataIndex: 'positive_rate', width: 110, render: (v) => v || '-' },
              {
                title: '染色强度',
                dataIndex: 'intensity',
                width: 100,
                render: (v) => (v ? <Tag color={v.includes('3') ? 'red' : v.includes('2') ? 'orange' : 'blue'}>{v}</Tag> : '-'),
              },
              { title: '定位', dataIndex: 'location', ellipsis: true, render: (v) => v || '-' },
              ...(editable
                ? [
                    {
                      title: '操作',
                      width: 110,
                      render: (_: unknown, row: IhcRow) => (
                        <Space size={8}>
                          <a onClick={() => { ihcForm.setFieldsValue(row); setIhcModal(row); }}>编辑</a>
                          <Popconfirm title="删除该抗体结果?" onConfirm={() => { deleteIhc(caseId, row.id).then(load); }}>
                            <a style={{ color: '#cf1322' }}>删除</a>
                          </Popconfirm>
                        </Space>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Card>
      )}

      <Modal
        title={specModal === 'new' ? '添加标本' : `编辑标本 · ${typeof specModal === 'object' && specModal ? specModal.specimen_no : ''}`}
        open={!!specModal}
        onCancel={() => setSpecModal(null)}
        onOk={() => specForm.submit()}
        okButtonProps={{ loading: saving }}
        destroyOnHidden
      >
        <Form form={specForm} layout="vertical" onFinish={saveSpec} style={{ marginTop: 8 }}>
          <Space wrap>
            <Form.Item name="specimen_no" label="取材号" rules={[{ required: true, message: '必填' }]}>
              <Input style={{ width: 120 }} />
            </Form.Item>
            <Form.Item name="block_no" label="蜡块号">
              <Input style={{ width: 150 }} placeholder="如 2026-00023-1" />
            </Form.Item>
            <Form.Item name="slide_no" label="切片号">
              <Input style={{ width: 150 }} placeholder="如 A1" />
            </Form.Item>
          </Space>
          <Form.Item name="site" label="取材部位">
            <Input />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={ihcModal === 'new' ? '添加免疫组化结果' : `编辑 · ${typeof ihcModal === 'object' && ihcModal ? ihcModal.antibody : ''}`}
        open={!!ihcModal}
        onCancel={() => setIhcModal(null)}
        onOk={() => ihcForm.submit()}
        okButtonProps={{ loading: saving }}
        destroyOnHidden
      >
        <Form form={ihcForm} layout="vertical" onFinish={saveIhc} style={{ marginTop: 8 }}>
          <Space wrap>
            <Form.Item name="antibody" label="抗体" rules={[{ required: true, message: '必填' }]}>
              <Input style={{ width: 140 }} placeholder="如 ER / PR / Ki-67" />
            </Form.Item>
            <Form.Item name="positive_rate" label="阳性率">
              <Input style={{ width: 130 }} placeholder="如 约80% / -" />
            </Form.Item>
          </Space>
          <Space wrap>
            <Form.Item name="intensity" label="染色强度">
              <Select style={{ width: 130 }} allowClear options={['1+', '2+', '3+'].map((v) => ({ label: v, value: v }))} />
            </Form.Item>
            <Form.Item name="location" label="定位">
              <Select
                style={{ width: 150 }}
                allowClear
                options={['细胞核', '细胞膜', '细胞浆'].map((v) => ({ label: v, value: v }))}
              />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
