import { Layout, Menu, Dropdown, Space, Tag, Button } from 'antd';
import {
  DashboardOutlined,
  ExperimentOutlined,
  StopOutlined,
  TeamOutlined,
  BarChartOutlined,
  UserOutlined,
  LogoutOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  AuditOutlined,
} from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { MessageBridge } from '../components/MessageBridge';
import { fetchMessages, markAllMessagesRead, markMessageRead, subscribeMessages } from '../api/messages';
import { Badge, Empty, Typography } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import AiAssistant from '../components/AiAssistant';
import { ROLE_COLOR } from '../constants';

const { Header, Sider, Content } = Layout;

const MENU_ITEMS = [
  { key: '/', icon: <DashboardOutlined />, label: '工作台' },
  { key: '/cases', icon: <ExperimentOutlined />, label: '标本管理' },
  { key: '/voided', icon: <StopOutlined />, label: '作废病例' },
  { key: '/patients', icon: <TeamOutlined />, label: '患者管理' },
  { key: '/stats', icon: <BarChartOutlined />, label: '统计看板' },
  { key: '/users', icon: <AuditOutlined />, label: '用户管理', adminOnly: true },
];

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [notices, setNotices] = useState<{ list: import('../api/messages').MessageRow[]; unread: number }>({ list: [], unread: 0 });
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // 站内消息:SSE 实时推送为主(流转即达),30s 轮询+窗口聚焦作保底重连补偿
  const pollNotices = () => fetchMessages().then((r) => setNotices({ list: r.list, unread: r.unread })).catch(() => {});
  useEffect(() => {
    pollNotices();
    const unsub = subscribeMessages((r) => setNotices(r));
    const t = setInterval(pollNotices, 30_000);
    const onFocus = () => pollNotices();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      unsub();
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  const selectedKey =
    location.pathname === '/'
      ? '/'
      : MENU_ITEMS.map((m) => m.key)
          .filter((k) => k !== '/')
          .find((k) => location.pathname.startsWith(k)) ?? '/';

  const visibleMenu = MENU_ITEMS.filter((m) => !('adminOnly' in m && m.adminOnly) || user?.role === '管理员');

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <MessageBridge />
      <AiAssistant />
      <Sider theme="dark" collapsed={collapsed} width={180}>
        <div
          style={{
            height: 48,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontWeight: 700,
            fontSize: collapsed ? 13 : 15,
            letterSpacing: 1,
            borderBottom: '1px solid rgba(255,255,255,0.12)',
          }}
        >
          病理报告管理
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey]}
          items={visibleMenu}
          onClick={({ key }) => navigate(key)}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            background: '#fff',
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid #e8e8e8',
            height: 48,
            lineHeight: '48px',
          }}
        >
          <span style={{ color: '#999', fontSize: 13 }}>
            ××医院病理科 · 病理报告管理系统
          </span>
          <Dropdown
            menu={{
              items:
                notices.list.length === 0
                  ? [{ key: 'empty', label: <Empty style={{ margin: '8px auto', width: 200 }} description="暂无消息" /> }]
                  : notices.list.slice(0, 8).map((m) => ({
                      key: m.id,
                      label: (
                        <div
                          style={{ width: 300, opacity: m.is_read ? 0.55 : 1, cursor: m.link || m.case_id ? 'pointer' : 'default' }}
                          onClick={() => {
                            markMessageRead(m.id).then(pollNotices);
                            // 优先通用跳转链接(如审核通知→用户管理),病例通知跳详情
                            if (m.link) navigate(m.link);
                            else if (m.case_id) navigate(`/cases/${m.case_id}`);
                          }}
                        >
                          <div style={{ fontWeight: m.is_read ? 400 : 600, fontSize: 13 }}>{m.title}</div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {m.content.slice(0, 40)}…
                          </Typography.Text>
                          <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{m.created_at}</div>
                        </div>
                      ),
                    })),
              ...(notices.unread > 0
                ? [
                    { type: 'divider' as const },
                    { key: 'readall', label: <a onClick={() => markAllMessagesRead().then(pollNotices)}>全部标记已读</a> },
                  ]
                : []),
            }}
          >
            <Badge count={notices.unread} size="small" style={{ cursor: 'pointer', marginRight: 12 }}>
              <BellOutlined style={{ fontSize: 16, cursor: 'pointer' }} />
            </Badge>
          </Dropdown>
          <Dropdown
            menu={{
              items: [
                {
                  key: 'profile',
                  icon: <UserOutlined />,
                  label: '个人中心',
                  onClick: () => navigate('/profile'),
                },
                { type: 'divider' },
                {
                  key: 'logout',
                  icon: <LogoutOutlined />,
                  label: '退出登录',
                  onClick: logout,
                },
              ],
            }}
          >
            <Space style={{ cursor: 'pointer' }}>
              <Button
                type="text"
                size="small"
                icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={() => setCollapsed(!collapsed)}
              />
              <UserOutlined />
              <span>{user?.name}</span>
              {user && <Tag color={ROLE_COLOR[user.role] ?? 'default'}>{user.role}</Tag>}
            </Space>
          </Dropdown>
        </Header>
        <Content style={{ margin: 12, overflow: 'auto' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
