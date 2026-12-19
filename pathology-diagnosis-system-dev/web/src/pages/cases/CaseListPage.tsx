import { Button, Card, DatePicker, Form, Input, Modal, Select, Space, Table, Tag, Popconfirm, Tooltip } from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { Dayjs } from 'dayjs';
import { exportCasesCsv, fetchCases, transition } from '../../api/cases';
import StatusTag from '../../components/StatusTag';
import PageHero from '../../components/PageHero';
import { toast } from '../../components/MessageBridge';
import { useAuth } from '../../stores/auth';
import { ACTION_LABEL, SPECIMEN_TYPES, STATUSES, ageText, allowedActions } from '../../constants';
import type { Action, CaseRow } from '../../types';

const { RangePicker } = DatePicker;

/** 有效状态集（已作废隔离到独立页面） */
const ACTIVE_STATUSES = STATUSES.filter((s) => s !== '已作废');

interface FilterValues {
  pathologyNo?: string;
  patientName?: string;
  visitNo?: string;
  status?: string;
  specimenType?: string;
  range?: [Dayjs | null, Dayjs | null] | null;
}

/** voided=true 时为「作废病例」视图：仅展示已作废，状态筛选锁定 */
export default function CaseListPage({ voided = false }: { voided?: boolean }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [form] = Form.useForm<FilterValues>();
  const [list, setList] = useState<CaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [voidTarget, setVoidTarget] = useState<CaseRow | null>(null);
  const [voidRemark, setVoidRemark] = useState('');
  const [actingId, setActingId] = useState<number | null>(null); // 行内快速操作防重复提交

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
        // 作废视图锁定已作废；标本管理默认查全部有效状态（排除已作废）
        status: voided ? '已作废' : (searchParams.get('status') ?? ACTIVE_STATUSES.join(',')),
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
  }, [searchParams, page, pageSize, voided]);

  useEffect(() => {
    load();
  }, [load]);

  // 记住标本管理的查询状态(分页/筛选),供详情页「返回列表」恢复
  useEffect(() => {
    if (!voided) {
      const q = searchParams.toString();
      sessionStorage.setItem('casesLastQuery', q ? `?${q}` : '');
    }
  }, [searchParams, voided]);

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
    setActingId(row.id);
    try {
      const result = await transition(row.id, action, options);
      toast().success(`${ACTION_LABEL[action]}成功：${row.pathology_no} → ${result.caseRow.status}`);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setActingId(null);
    }
  };

  /** 操作列等宽小按钮(文字长短不一时保持对齐) */
  const actBtn = (
    key: string,
    label: string,
    opts: { danger?: boolean; confirm?: string; onClick: () => void },
  ) =>
    opts.confirm ? (
      <Popconfirm key={key} title={opts.confirm} onConfirm={opts.onClick}>
        <Button type="link" size="small" className="act-btn" danger={opts.danger} loading={actingId !== null}>
          {label}
        </Button>
      </Popconfirm>
    ) : (
      <Button key={key} type="link" size="small" className="act-btn" danger={opts.danger} onClick={opts.onClick}>
        {label}
      </Button>
    );

  const rowActions = (row: CaseRow) => {
    if (!user) return null;
    const actions = allowedActions(row.status, user.role);
    const nodes: React.ReactNode[] = [];
    const quick = actions.find((a) => a.action === 'sample' || a.action === 'prepare');
    if (quick) {
      nodes.push(
        actBtn('quick', ACTION_LABEL[quick.action], {
          confirm: `确认${ACTION_LABEL[quick.action]}？`,
          onClick: () => doTransition(row, quick.action),
        }),
      );
    }
    if (row.status === '待初诊' || row.status === '待审核') {
      nodes.push(
        actBtn('handle', row.status === '待初诊' ? '去初诊' : '去审核', {
          onClick: () => navigate(`/cases/${row.id}`),
        }),
      );
    }
    if (row.status === '已签发') {
      nodes.push(actBtn('print', '打印', { onClick: () => navigate(`/print/${row.id}`) }));
    }
    if (actions.some((a) => a.action === 'void')) {
      nodes.push(
        actBtn('void', '作废', {
          danger: true,
          onClick: () => {
            setVoidTarget(row);
            setVoidRemark('');
          },
        }),
      );
    }
    return nodes;
  };

  // 标本管理：全流程列表
  const activeColumns: TableColumnsType<CaseRow> = [
    {
      title: '病理号',
      dataIndex: 'pathology_no',
      width: 110,
      fixed: 'left' as const,
      render: (v: string, r: CaseRow) => (
        <Link to={`/cases/${r.id}`} style={{ fontFamily: 'Consolas, monospace' }}>{v}</Link>
      ),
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
      width: 200,
      fixed: 'right' as const,
      render: (_, row) => (
        <Space size={8} wrap={false}>
          <Button type="link" size="small" className="act-btn" onClick={() => navigate(`/cases/${row.id}`)}>
            详情
          </Button>
          {rowActions(row)}
        </Space>
      ),
    },
  ];

  // 作废病例：归档视图（核心是作废人/原因/时间）
  const archiveColumns: TableColumnsType<CaseRow> = [
    {
      title: '病理号',
      dataIndex: 'pathology_no',
      width: 110,
      fixed: 'left' as const,
      render: (v: string, r: CaseRow) => (
        <Link to={`/cases/${r.id}`} style={{ fontFamily: 'Consolas, monospace' }}>{v}</Link>
      ),
    },
    { title: '患者', dataIndex: 'patient_name', width: 90 },
    {
      title: '性别/年龄',
      width: 90,
      render: (_, r) => `${r.patient_gender} ${ageText(r.patient_age, r.patient_age_unit)}`,
    },
    { title: '取材部位', dataIndex: 'body_site', ellipsis: true },
    { title: '标本类型', dataIndex: 'specimen_type', width: 95 },
    { title: '登记时间', dataIndex: 'received_at', width: 145 },
    { title: '作废人', dataIndex: 'voided_by', width: 90, render: (v) => v ?? '-' },
    {
      title: '作废原因',
      dataIndex: 'void_remark',
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <span style={{ color: '#cf1322' }}>{v}</span>
          </Tooltip>
        ) : (
          '-'
        ),
    },
    { title: '作废时间', dataIndex: 'voided_at', width: 145 },
    {
      title: '操作',
      width: 90,
      fixed: 'right' as const,
      render: (_, row) => (
        <Button type="link" size="small" className="act-btn" onClick={() => navigate(`/cases/${row.id}`)}>
          详情
        </Button>
      ),
    },
  ];

  return (
    <div>
      <PageHero
        eyebrow={voided ? 'ARCHIVE · 作废归档' : 'CASES · 病例档案'}
        title={voided ? '作废病例归档' : '病理档案库'}
        desc={
          voided
            ? '已作废的病例在此归档，不占用主列表；作废原因与操作人保留完整追溯。'
            : '从登记、取材、制片到初诊与签发，每一例标本的流转状态与报告进度都在这里。'
        }
        extra={<Tag className="dense-tag">共 {total} 例</Tag>}
      />
      <Card
      title={
        <Space size={12}>
          <span>{voided ? '作废归档' : '全部病例'}</span>
          {voided && (
            <span style={{ fontSize: 12, fontWeight: 400, color: '#999' }}>
              已作废的病例在此归档，不占用主列表
            </span>
          )}
        </Space>
      }
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>
            刷新
          </Button>
          {!voided && (
            <Button
              onClick={() => exportCasesCsv(`?${searchParams.toString()}`).catch(() => toast().error('导出失败'))}
            >
              导出 Excel
            </Button>
          )}
          {!voided && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/cases/new')}>
              登记送检
            </Button>
          )}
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
        {!voided && (
          <Form.Item name="status">
            <Select placeholder="状态" allowClear style={{ width: 100 }} options={ACTIVE_STATUSES.map((s) => ({ label: s, value: s }))} />
          </Form.Item>
        )}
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
        columns={voided ? archiveColumns : activeColumns}
        scroll={{ x: voided ? 1150 : 1200 }}
      />

      <Modal
        title={`作废 ${voidTarget?.pathology_no ?? ''}`}
        open={!!voidTarget}
        okButtonProps={{ loading: actingId !== null }}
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
    </div>
  );
}
