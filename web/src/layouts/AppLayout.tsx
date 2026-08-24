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
} from '@ant-design/icons';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { MessageBridge } from '../components/MessageBridge';
import AiAssistant from '../components/AiAssistant';
import { ROLE_COLOR } from '../constants';

const { Header, Sider, Content } = Layout;

const MENU_ITEMS = [
  { key: '/', icon: <DashboardOutlined />, label: '工作台' },
  { key: '/cases', icon: <ExperimentOutlined />, label: '标本管理' },
  { key: '/voided', icon: <StopOutlined />, label: '作废病例' },
  { key: '/patients', icon: <TeamOutlined />, label: '患者管理' },
  { key: '/stats', icon: <BarChartOutlined />, label: '统计看板' },
];

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const selectedKey =
    location.pathname === '/'
      ? '/'
      : MENU_ITEMS.map((m) => m.key)
          .filter((k) => k !== '/')
          .find((k) => location.pathname.startsWith(k)) ?? '/';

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
          items={MENU_ITEMS}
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
