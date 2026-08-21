import { Card, Col, Row, Statistic, Table, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { fetchCases, fetchDashboard } from '../api/cases';
import { useAuth } from '../stores/auth';
import { ROLE_PENDING, ageText } from '../constants';
import StatusTag from '../components/StatusTag';
import type { CaseRow, DashboardData } from '../types';

const { Text } = Typography;

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [todo, setTodo] = useState<CaseRow[]>([]);
  const [recent, setRecent] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const pendingStatuses = ROLE_PENDING[user.role] ?? [];
    Promise.all([
      fetchDashboard(dayjs().year()),
      fetchCases({ status: pendingStatuses.join(','), page: 1, pageSize: 10 }),
      fetchCases({ status: '已签发', page: 1, pageSize: 8 }),
    ])
      .then(([d, t, r]) => {
        setData(d);
        setTodo(t.list);
        setRecent(r.list);
      })
      .finally(() => setLoading(false));
  }, [user]);

  const ov = data?.overview;
  const pending = ov?.pending ?? {};

  return (
    <div>
      <Row gutter={[12, 12]}>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic title="本月登记" value={ov?.thisMonth ?? 0} loading={loading} />
          </Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic title="待取材" value={pending['待取材'] ?? 0} loading={loading} />
          </Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic title="待制片" value={pending['待制片'] ?? 0} loading={loading} />
          </Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic title="待初诊" value={pending['待初诊'] ?? 0} loading={loading} />
          </Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic title="待审核" value={pending['待审核'] ?? 0} loading={loading} />
          </Card>
        </Col>
        <Col xs={12} md={4}>
          <Card size="small">
            <Statistic
              title={`已签发(今年) / 恶性占比`}
              value={ov?.signed ?? 0}
              suffix={
                <Text type="danger" style={{ fontSize: 14 }}>
                  {' '}
                  / {((ov?.malignantRatio ?? 0) * 100).toFixed(1)}%
                </Text>
              }
              loading={loading}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} lg={14}>
          <Card size="small" title={`我的待办（${user?.role}）`} styles={{ body: { padding: 0 } }}>
            <Table<CaseRow>
              className="dense-table"
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={todo}
              pagination={false}
              locale={{ emptyText: '暂无待办' }}
              onRow={(record) => ({ onClick: () => window.open(`/cases/${record.id}`, '_self'), style: { cursor: 'pointer' } })}
              columns={[
                {
                  title: '病理号',
                  dataIndex: 'pathology_no',
                  width: 110,
                  render: (v, r) => <Link to={`/cases/${r.id}`} onClick={(e) => e.stopPropagation()}>{v}</Link>,
                },
                { title: '患者', dataIndex: 'patient_name', width: 90 },
                {
                  title: '性别/年龄',
                  width: 90,
                  render: (_, r) => `${r.patient_gender} ${ageText(r.patient_age, r.patient_age_unit)}`,
                },
                { title: '标本类型', dataIndex: 'specimen_type', width: 90 },
                { title: '状态', dataIndex: 'status', width: 80, render: (s) => <StatusTag status={s} /> },
                { title: '登记时间', dataIndex: 'received_at', width: 150 },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title="最近签发" styles={{ body: { padding: 0 } }}>
            <Table<CaseRow>
              className="dense-table"
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={recent}
              pagination={false}
              locale={{ emptyText: '暂无签发记录' }}
              columns={[
                {
                  title: '病理号',
                  dataIndex: 'pathology_no',
                  width: 110,
                  render: (v, r) => <Link to={`/cases/${r.id}`}>{v}</Link>,
                },
                { title: '患者', dataIndex: 'patient_name', width: 90 },
                { title: '标本类型', dataIndex: 'specimen_type', width: 90 },
                { title: '登记时间', dataIndex: 'received_at' },
              ]}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
