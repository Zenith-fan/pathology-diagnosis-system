import { Alert, Button, Card, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { adminDeleteUser, approveUser, fetchUsers, rejectUser, type UserAdminRow } from '../../api/users';
import { toast } from '../../components/MessageBridge';
import PageHero from '../../components/PageHero';
import { useAuth } from '../../stores/auth';
import { ROLE_COLOR } from '../../constants';

const { Text } = Typography;

/** 用户管理(仅管理员):管理员注册审核(通过/拒绝) + 全员一览 */
export default function UsersPage() {
  const { user } = useAuth();
  const [list, setList] = useState<UserAdminRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetchUsers()
      .then((r) => setList(r.list))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (user?.role !== '管理员') {
    return (
      <Card>
        <Alert type="warning" showIcon message="仅管理员可访问用户管理" />
      </Card>
    );
  }

  const pending = list.filter((u) => u.status === 'pending');
  const doApprove = async (row: UserAdminRow) => {
    setActingId(row.id);
    try {
      await approveUser(row.id);
      toast().success(`已通过 ${row.name}（${row.username}）的管理员注册`);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setActingId(null);
    }
  };
  const doReject = async (row: UserAdminRow) => {
    setActingId(row.id);
    try {
      await rejectUser(row.id);
      toast().success(`已拒绝并删除待审账号 ${row.username}`);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setActingId(null);
    }
  };
  const doDelete = async (row: UserAdminRow) => {
    setActingId(row.id);
    try {
      await adminDeleteUser(row.id);
      toast().success(`已注销 ${row.name}（${row.username}）的账号`);
      load();
    } catch {
      // 统一错误提示
    } finally {
      setActingId(null);
    }
  };

  return (
    <div>
      <PageHero
        eyebrow="TEAM · 用户与权限"
        title="团队与账号"
        desc="维护技师、初检医师、审核医师与管理员账号；管理员注册需现有管理员审核通过。"
      />
      <Card
      title={
        <Space size={12}>
          <span>用户管理</span>
          {pending.length > 0 && <Tag color="orange">{pending.length} 个管理员注册待审核</Tag>}
        </Space>
      }
      extra={
        <Button icon={<ReloadOutlined />} onClick={load}>
          刷新
        </Button>
      }
      styles={{ body: { paddingTop: 12 } }}
    >
      {pending.length > 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="有人注册了管理员账号，等待您的审核"
          description="「通过」后该账号即可登录；「拒绝」将删除该待审账号（对方可重新注册）。"
        />
      )}
      <Table<UserAdminRow>
        className="dense-table"
        size="small"
        bordered
        rowKey="id"
        loading={loading}
        dataSource={list}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 个账号` }}
        columns={[
          { title: '工号', dataIndex: 'username', width: 110, render: (v) => <Text code>{v}</Text> },
          { title: '姓名', dataIndex: 'name', width: 100 },
          {
            title: '角色',
            dataIndex: 'role',
            width: 100,
            render: (r: string) => <Tag color={ROLE_COLOR[r] ?? 'default'}>{r}</Tag>,
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 90,
            filters: [
              { text: '待审核', value: 'pending' },
              { text: '正常', value: 'active' },
            ],
            onFilter: (v, r) => r.status === v,
            render: (s: UserAdminRow['status']) =>
              s === 'pending' ? <Tag color="orange">待审核</Tag> : <Tag color="green">正常</Tag>,
          },
          { title: '手机号', dataIndex: 'phone', width: 120, render: (v) => v ?? '-' },
          { title: '邮箱', dataIndex: 'email', ellipsis: true, render: (v) => v ?? '-' },
          { title: '注册时间', dataIndex: 'created_at', width: 145 },
          {
            title: '操作',
            width: 190,
            render: (_, row) => (
              <Space size={8}>
                {row.status === 'pending' ? (
                  <>
                    <Popconfirm title={`通过 ${row.name} 的管理员注册？通过后即可登录。`} onConfirm={() => doApprove(row)}>
                      <Button type="link" size="small" style={{ padding: 0 }} loading={actingId === row.id}>
                        通过
                      </Button>
                    </Popconfirm>
                    <Popconfirm title={`拒绝并删除待审账号 ${row.username}？`} okText="拒绝" okButtonProps={{ danger: true }} onConfirm={() => doReject(row)}>
                      <Button type="link" size="small" danger style={{ padding: 0 }}>
                        拒绝
                      </Button>
                    </Popconfirm>
                  </>
                ) : row.username !== 'admin' && row.id !== user.id ? (
                  <Popconfirm
                    title={`注销 ${row.name}（${row.username}）的账号？`}
                    description="账号将被物理删除且立即退出登录；工号随之释放可重新注册。历史病例中的操作人姓名保留显示。"
                    okText="注销"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => doDelete(row)}
                  >
                    <Button type="link" size="small" danger style={{ padding: 0 }} loading={actingId === row.id}>
                      注销
                    </Button>
                  </Popconfirm>
                ) : row.id === user.id ? (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    当前登录
                  </Text>
                ) : (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    内置账号
                  </Text>
                )}
              </Space>
            ),
          },
        ]}
      />
      </Card>
    </div>
  );
}
