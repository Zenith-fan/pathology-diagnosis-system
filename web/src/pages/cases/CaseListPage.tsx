import { Button, Card, DatePicker, Form, Input, Modal, Select, Space, Table, Tag, Popconfirm } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Dayjs } from 'dayjs';
import { fetchCases, transition } from '../../api/cases';
import StatusTag from '../../components/StatusTag';
import { toast } from '../../components/MessageBridge';
import { useAuth } from '../../stores/auth';
import { ACTION_LABEL, SPECIMEN_TYPES, STATUSES, ageText, allowedActions } from '../../constants';
import type { Action, CaseRow } from '../../types';

const { RangePicker } = DatePicker;

interface FilterValues {
  pathologyNo?: string;
  patientName?: string;
  visitNo?: string;
  status?: string;
  specimenType?: string;
  range?: [Dayjs | null, Dayjs | null] | null;
}

export default function CaseListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [form] = Form.useForm<FilterValues>();
  const [list, setList] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [voidTarget, setVoidTarget] = useState<CaseRow | null>(null);
  const [voidRemark, setVoidRemark] = useState('');

  const page = Number(searchParams.get('page') ?? 1);
  const pageSize = Number(searchParams.get('pageSize') ?? 20);

  const load = useCallback(async () => {
    setLoading(true);
    const range = form.getFieldValue('range');
    try {
      const r = await fetchCases({
        pathologyNo: searchParams.get('pathologyNo') ?? undefined,
        patientName: searchParams.get('patientName') ?? undefined,
        visitNo: searchParams.get('visitNo') ?? undefined,
        status: searchParams.get('status') ?? undefined,
        specimenType: searchParams.get('specimenType') ?? undefined,
        dateFrom: range?.[0]?.format('YYYY-MM-DD') ?? undefined,
        dateTo: range?.[1]?.format('YYYY-MM-DD') ?? undefined,
        page,
        pageSize,
      });
      setList(r.list);
      setTotal(r.total);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  // 从 URL 恢复筛选（首次）
  useEffect(() => {
    form.setFieldsValue({
      pathologyNo: searchParams.get('pathologyNo') ?? undefined,
      patientName: searchParams.get('patientName') ?? undefined,
      visitNo: searchParams.get('visitNo') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      specimenType: searchParams.get('specimenType') ?? undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyFilters = (values: FilterValues) => {
    const p = new URLSearchParams();
    Object.entries(values).forEach(([k, v]) => {
      if (k === 'range') return;
      if (v) p.set(k, String(v));
    });
    if (values.range?.[0]) p.set('dateFrom', values.range[0].format('YYYY-MM-DD'));
    if (values.range?.[1]) p.set('dateTo', values.range[1].format('YYYY-MM-DD'));
    p.set('page', '1');
    p.set('pageSize', String(pageSize));
    setSearchParams(p);
  };

  const doTransition = async (row: CaseRow, action: Action, options: { remark?: string } = {}) => {
    try {
      const result = await transition(row.id, action, options);
      toast().success(`${ACTION_LABEL[action]}成功：${row.pathology_no} → ${result.caseRow.status}`);
      load();
    } catch {
      // 统一错误提示
    }
  };

  const rowActions = (row: CaseRow) => {
    if (!user) return null;
    const actions = allowedActions(row.status, user.role);
    const nodes: React.ReactNode[] = [];
    const quick = actions.find((a) => a.action === 'sample' || a.action === 'prepare');
    if (quick) {
      nodes.push(
        <Popconfirm
          key="quick"
          title={`确认${ACTION_LABEL[quick.action]}？`}
          onConfirm={() => doTransition(row, quick.action)}
        >
          <Button type="link" size="small" style={{ padding: 0 }}>
            {ACTION_LABEL[quick.action]}
          </Button>
        </Popconfirm>,
      );
    }
    if (row.status === '待初诊' || row.status === '待审核') {
      nodes.push(
        <Button key="handle" type="link" size="small" style={{ padding: 0 }} onClick={() => navigate(`/cases/${row.id}`)}>
          {row.status === '待初诊' ? '去初诊' : '去审核'}
        </Button>,
      );
    }
    if (row.status === '已签发') {
      nodes.push(
        <Button key="print" type="link" size="small" style={{ padding: 0 }} onClick={() => window.open(`/print/${row.id}`, '_blank')}>
          打印
        </Button>,
      );
    }
    if (actions.some((a) => a.action === 'void')) {
      nodes.push(
        <Button key="void" type="link" size="small" danger style={{ padding: 0 }} onClick={() => { setVoidTarget(row); setVoidRemark(''); }}>
          作废
        </Button>,
      );
    }
    return nodes;
  };

  return (
    <Card
      title="标本管理"
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>
            刷新
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/cases/new')}>
            登记送检
          </Button>
        </Space>
      }
      styles={{ body: { paddingTop: 12 } }}
    >
      <Form
        form={form}
        layout="inline"
        className="filter-bar"
        onFinish={applyFilters}
        style={{ marginBottom: 4 }}
      >
        <Form.Item name="pathologyNo">
          <Input placeholder="病理号" allowClear style={{ width: 120 }} />
        </Form.Item>
        <Form.Item name="patientName">
          <Input placeholder="患者姓名" allowClear style={{ width: 110 }} />
        </Form.Item>
        <Form.Item name="visitNo">
          <Input placeholder="住院/门诊号" allowClear style={{ width: 130 }} />
        </Form.Item>
        <Form.Item name="status">
          <Select placeholder="状态" allowClear style={{ width: 100 }} options={STATUSES.map((s) => ({ label: s, value: s }))} />
        </Form.Item>
        <Form.Item name="specimenType">
          <Select placeholder="标本类型" allowClear style={{ width: 110 }} options={SPECIMEN_TYPES.map((s) => ({ label: s, value: s }))} />
        </Form.Item>
        <Form.Item name="range">
          <RangePicker placeholder={['登记起', '登记止']} style={{ width: 230 }} />
        </Form.Item>
        <Form.Item>
          <Space>
            <Button type="primary" htmlType="submit">
              查询
            </Button>
            <Button onClick={() => { form.resetFields(); setSearchParams(new URLSearchParams({ page: '1', pageSize: String(pageSize) })); }}>
              重置
            </Button>
          </Space>
        </Form.Item>
      </Form>

      <Table<CaseRow>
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
          pageSizeOptions: [10, 20, 50],
          showTotal: (t) => `共 ${t} 例`,
          onChange: (p, ps) => {
            const params = new URLSearchParams(searchParams);
            params.set('page', String(p));
            params.set('pageSize', String(ps));
            setSearchParams(params);
          },
        }}
        columns={[
          {
            title: '病理号',
            dataIndex: 'pathology_no',
            width: 110,
            fixed: 'left',
            render: (v, r) => <Link to={`/cases/${r.id}`} style={{ fontFamily: 'Consolas, monospace' }}>{v}</Link>,
          },
          { title: '患者', dataIndex: 'patient_name', width: 90 },
          {
            title: '性别/年龄',
            width: 90,
            render: (_, r) => `${r.patient_gender} ${ageText(r.patient_age, r.patient_age_unit)}`,
          },
          {
            title: '就诊',
            width: 130,
            render: (_, r) => (
              <>
                <Tag style={{ marginRight: 4 }}>{r.visit_type}</Tag>
                {r.visit_no}
              </>
            ),
          },
          { title: '送检科室', dataIndex: 'department', width: 100 },
          { title: '取材部位', dataIndex: 'body_site', ellipsis: true },
          { title: '标本类型', dataIndex: 'specimen_type', width: 95 },
          { title: '状态', dataIndex: 'status', width: 85, render: (s) => <StatusTag status={s} /> },
          { title: '登记时间', dataIndex: 'received_at', width: 145 },
          {
            title: '操作',
            width: 170,
            fixed: 'right',
            render: (_, row) => (
              <Space size={8}>
                <Link to={`/cases/${row.id}`}>详情</Link>
                {rowActions(row)}
              </Space>
            ),
          },
        ]}
        scroll={{ x: 1200 }}
      />

      <Modal
        title={`作废 ${voidTarget?.pathology_no ?? ''}`}
        open={!!voidTarget}
        onOk={async () => {
          if (!voidTarget) return;
          if (!voidRemark.trim()) {
            toast().warning('作废必须填写原因');
            return;
          }
          await doTransition(voidTarget, 'void', { remark: voidRemark.trim() });
          setVoidTarget(null);
        }}
        onCancel={() => setVoidTarget(null)}
        destroyOnHidden
      >
        <div style={{ marginBottom: 8, color: '#888', fontSize: 12 }}>
          患者 {voidTarget?.patient_name}，{voidTarget?.body_site}。作废后不可恢复，请填写原因：
        </div>
        <Input.TextArea rows={3} value={voidRemark} onChange={(e) => setVoidRemark(e.target.value)} placeholder="如：标本与申请单信息不符，临床撤回" maxLength={200} showCount />
      </Modal>
    </Card>
  );
}
