import { Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Radio, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createPatient, deletePatient, fetchPatient, fetchPatients, updatePatient } from '../../api/patients';
import StatusTag from '../../components/StatusTag';
import PageHero from '../../components/PageHero';
import { toast } from '../../components/MessageBridge';
import { useAuth } from '../../stores/auth';
import { AGE_UNITS, ageText } from '../../constants';
import type { Patient, PatientCaseItem } from '../../types';

const { Text } = Typography;

interface PatientFormValues {
  name: string;
  gender: string;
  age: number;
  age_unit?: string;
}

export default function PatientListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [list, setList] = useState<Patient[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, PatientCaseItem[]>>({});
  const [expandedLoading, setExpandedLoading] = useState<Record<number, boolean>>({});
  const [expandedErrors, setExpandedErrors] = useState<Record<number, string>>({});
  const [modal, setModal] = useState<{ mode: 'create' | 'edit'; patient?: Patient } | null>(null);
  const [form] = Form.useForm<PatientFormValues>();

  const load = useCallback(() => {
    setLoading(true);
    fetchPatients(keyword, page, pageSize)
      .then((r) => {
        setList(r.list);
        setTotal(r.total);
      })
      .finally(() => setLoading(false));
  }, [keyword, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const loadPatientCases = useCallback((patientId: number) => {
    setExpandedLoading((prev) => ({ ...prev, [patientId]: true }));
    setExpandedErrors((prev) => {
      const next = { ...prev };
      delete next[patientId];
      return next;
    });
    fetchPatient(patientId)
      .then((r) => setExpanded((prev) => ({ ...prev, [patientId]: r.cases })))
      .catch(() => setExpandedErrors((prev) => ({ ...prev, [patientId]: '送检记录加载失败' })))
      .finally(() => setExpandedLoading((prev) => ({ ...prev, [patientId]: false })));
  }, []);

  // Ant Design 的 onExpand 每次只对应一行；不能从 expandedRowKeys 反查“第一行”，
  // 否则同时展开多名患者时会把请求发到错误的患者上，真正展开的行会一直停在加载中。
  const onExpand = (isExpanded: boolean, row: Patient) => {
    if (!isExpanded || expanded[row.id] || expandedLoading[row.id]) return;
    loadPatientCases(row.id);
  };

  const openCreate = () => {
    form.resetFields();
    form.setFieldsValue({ gender: '男', age: 40, age_unit: '岁' });
    setModal({ mode: 'create' });
  };

  const openEdit = (p: Patient) => {
    form.setFieldsValue({ name: p.name, gender: p.gender, age: p.age, age_unit: p.age_unit });
    setModal({ mode: 'edit', patient: p });
  };

  const submitModal = async () => {
    const values = await form.validateFields();
    try {
      if (modal?.mode === 'create') {
        await createPatient(values);
        toast().success(`患者 ${values.name} 已创建`);
      } else if (modal?.patient) {
        await updatePatient(modal.patient.id, values);
        toast().success('患者信息已更新');
      }
      setModal(null);
      load();
    } catch {
      // 统一错误提示
    }
  };

  const onDelete = async (p: Patient) => {
    try {
      await deletePatient(p.id);
      toast().success(`患者 ${p.name} 已删除`);
      // 当前页删空后回退一页,避免停留在空页
      if (list.length === 1 && page > 1) setPage(page - 1);
      else load();
    } catch {
      // 统一错误提示(有送检记录等场景由后端拒绝)
    }
  };

  return (
    <div>
      <PageHero
        eyebrow="PATIENTS · 患者库"
        title="患者与送检记录"
        desc="按姓名或住院号检索患者，展开即可查看其全部送检记录与病理诊断。"
      />
      <Card
      title="患者管理"
      extra={
        <Space>
          <Input
            prefix={<SearchOutlined />}
            placeholder="姓名 / 住院号"
            allowClear
            style={{ width: 200 }}
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建患者
          </Button>
        </Space>
      }
      styles={{ body: { paddingTop: 12 } }}
    >
      <Table<Patient>
        className="dense-table"
        size="small"
        bordered
        rowKey="id"
        loading={loading}
        dataSource={list}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 名患者`,
          onChange: (p, ps) => {
            setPage(p);
            setPageSize(ps);
          },
        }}
        expandable={{
          onExpand,
          expandedRowRender: (row) => {
            if (expandedErrors[row.id]) {
              return (
                <Space size={8}>
                  <Text type="danger">{expandedErrors[row.id]}</Text>
                  <Button type="link" size="small" style={{ padding: 0 }} onClick={() => loadPatientCases(row.id)}>
                    重试
                  </Button>
                </Space>
              );
            }
            const cases = expanded[row.id];
            if (!cases || expandedLoading[row.id]) return <Text type="secondary">加载中…</Text>;
            if (cases.length === 0) return <Text type="secondary">该患者暂无送检记录</Text>;
            return (
              <Table<PatientCaseItem>
                size="small"
                rowKey="id"
                dataSource={cases}
                pagination={false}
                columns={[
                  {
                    title: '病理号',
                    dataIndex: 'pathology_no',
                    width: 120,
                    render: (v, r) => <Link to={`/cases/${r.id}`}>{v}</Link>,
                  },
                  { title: '标本类型', dataIndex: 'specimen_type', width: 100 },
                  { title: '状态', dataIndex: 'status', width: 90, render: (s) => <StatusTag status={s} /> },
                  { title: '登记时间', dataIndex: 'received_at', width: 150 },
                  { title: '病理诊断', dataIndex: 'diagnosis', render: (v) => v || <Text type="secondary">（尚未诊断）</Text> },
                ]}
              />
            );
          },
        }}
        columns={[
          { title: '姓名', dataIndex: 'name', width: 110 },
          { title: '性别', dataIndex: 'gender', width: 70, render: (g) => <Tag color={g === '男' ? 'blue' : 'magenta'}>{g}</Tag> },
          { title: '年龄', width: 90, render: (_, r) => ageText(r.age, r.age_unit) },
          { title: '送检次数', dataIndex: 'case_count', width: 90 },
          { title: '最近送检', dataIndex: 'last_received_at', width: 170, render: (v) => v ?? '-' },
          {
            title: '操作',
            width: 130,
            render: (_, row) => (
              <Space size={12}>
                <Button type="link" size="small" style={{ padding: 0 }} onClick={() => openEdit(row)}>
                  编辑
                </Button>
                {user?.role === '管理员' &&
                  ((row.case_count ?? 0) > 0 ? (
                    <Tooltip title={`该患者有 ${row.case_count} 条送检记录不可删除，点击前往其病例列表，处理完病例后可回来删除`}>
                      <Button
                        type="link"
                        size="small"
                        style={{ padding: 0 }}
                        onClick={() => navigate(`/cases?patientName=${encodeURIComponent(row.name)}`)}
                      >
                        删除
                      </Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm title={`确认删除患者「${row.name}」？`} onConfirm={() => onDelete(row)} okText="删除" okButtonProps={{ danger: true }}>
                      <Button type="link" size="small" danger style={{ padding: 0 }}>
                        删除
                      </Button>
                    </Popconfirm>
                  ))}
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title={modal?.mode === 'create' ? '新建患者' : `编辑患者 · ${modal?.patient?.name ?? ''}`}
        open={!!modal}
        onOk={submitModal}
        onCancel={() => setModal(null)}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
          <Space size={16} wrap>
            <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请填写姓名' }]}>
              <Input placeholder="姓名" style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="gender" label="性别" rules={[{ required: true }]}>
              <Radio.Group options={[{ label: '男', value: '男' }, { label: '女', value: '女' }]} optionType="button" />
            </Form.Item>
            <Form.Item name="age" label="年龄" rules={[{ required: true, message: '请填写年龄' }]}>
              <InputNumber min={0} max={150} style={{ width: 90 }} />
            </Form.Item>
            <Form.Item name="age_unit" label="单位">
              <Radio.Group options={AGE_UNITS.map((u) => ({ label: u, value: u }))} optionType="button" size="small" />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
      </Card>
    </div>
  );
}
