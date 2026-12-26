import { Badge, Button, Drawer, Dropdown, Empty, Space, Typography } from 'antd';
import {
  AuditOutlined,
  BarChartOutlined,
  BellOutlined,
  ExperimentOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { MessageBridge } from '../components/MessageBridge';
import { fetchMessages, markAllMessagesRead, markMessageRead, subscribeMessages } from '../api/messages';
import { getAiImageStatus } from '../api/aiImage';
import AiAssistant from '../components/AiAssistant';
import BrandMark from '../components/BrandMark';
import type { AiImageStatus } from '../types';

const NAV_ITEMS = [
  { key: '/', icon: <HomeOutlined />, label: '首页' },
  { key: '/diagnosis', icon: <ExperimentOutlined />, label: '智能诊断' },
  { key: '/cases', icon: <FolderOpenOutlined />, label: '病例档案' },
  { key: '/stats', icon: <BarChartOutlined />, label: '数据洞察' },
  { key: '/patients', icon: <TeamOutlined />, label: '患者库' },
  { key: '/users', icon: <AuditOutlined />, label: '用户管理', adminOnly: true },
] as const;

export default function AppLayout() {
  const [notices, setNotices] = useState<{ list: import('../api/messages').MessageRow[]; unread: number }>({
    list: [],
    unread: 0,
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiImageStatus | null>(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // 站内消息:SSE 实时推送为主(流转即达),30s 轮询+窗口聚焦作保底重连补偿
  const pollNotices = () =>
    fetchMessages()
      .then((r) => setNotices({ list: r.list, unread: r.unread }))
      .catch(() => {});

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
  }, [user]);

  // AI 图像服务在线状态（失败静默降级，不阻塞导航）
  useEffect(() => {
    let alive = true;
    const load = () =>
      getAiImageStatus()
        .then((s) => alive && setAiStatus(s))
        .catch(() => alive && setAiStatus(null));
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const visibleNav = NAV_ITEMS.filter((m) => !('adminOnly' in m && m.adminOnly) || user?.role === '管理员');

  const selectedKey =
    location.pathname === '/'
      ? '/'
      : visibleNav
          .map((m) => m.key)
          .filter((k) => k !== '/')
          .find((k) => location.pathname.startsWith(k)) ?? (location.pathname.startsWith('/voided') ? '/cases' : '/');

  const modelOnline = Boolean(aiStatus?.ready);
  const modelText = aiStatus?.ready
    ? `模型在线 · ${aiStatus.backend ?? 'mock'}`
    : aiStatus?.reachable
      ? '模型未就绪'
      : '模型未连接';

  const noticeItems =
    notices.list.length === 0
      ? [{ key: 'empty', label: <Empty style={{ margin: '8px auto', width: 200 }} description="暂无消息" /> }]
      : notices.list.slice(0, 8).map((m) => ({
          key: m.id,
          label: (
            <div
              style={{
                width: 300,
                opacity: m.is_read ? 0.55 : 1,
                cursor: m.link || m.case_id ? 'pointer' : 'default',
              }}
              onClick={() => {
                markMessageRead(m.id).then(pollNotices);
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
        }));

  return (
    <div className="app-shell">
      <MessageBridge />
      <AiAssistant />

      <header className="app-header">
        <div className="app-header-inner">
          <Link to="/" className="brand">
            <BrandMark size={34} />
            <span className="brand-text">
              <span className="brand-name">PATHO VISION</span>
              <span className="brand-sub">病理图像智能诊断</span>
            </span>
          </Link>
          <span className="brand-divider" />
          <nav className="top-nav">
            {visibleNav.map((item) => (
              <Link
                key={item.key}
                to={item.key}
                className={`nav-link${selectedKey === item.key ? ' active' : ''}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="header-right">
            <span className="model-pill" title="AI 图像推理服务状态">
              <i className={`model-dot${modelOnline ? '' : ' off'}`} />
              {modelText}
            </span>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  ...noticeItems,
                  ...(notices.unread > 0
                    ? [
                        { type: 'divider' as const },
                        {
                          key: 'readall',
                          label: <a onClick={() => markAllMessagesRead().then(pollNotices)}>全部标记已读</a>,
                        },
                      ]
                    : []),
                ],
              }}
            >
              <Badge count={notices.unread} size="small" offset={[-4, 4]}>
                <button type="button" className="header-icon-btn" aria-label="站内通知">
                  <BellOutlined style={{ fontSize: 15 }} />
                </button>
              </Badge>
            </Dropdown>

            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'profile',
                    icon: <UserOutlined />,
                    label: '个人中心',
                    onClick: () => navigate('/profile'),
                  },
                  { type: 'divider' },
                  { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout },
                ],
              }}
            >
              <Space size={8} style={{ cursor: 'pointer' }}>
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--green-soft)',
                    color: 'var(--green-deep)',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  {user?.name?.slice(0, 1) ?? '医'}
                </span>
                <span className="user-meta" style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>{user?.name}</span>
                  <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                    @{user?.username}
                  </span>
                </span>
              </Space>
            </Dropdown>

            <Button
              className="nav-toggle header-icon-btn"
              type="text"
              icon={<MenuOutlined />}
              onClick={() => setDrawerOpen(true)}
              aria-label="打开导航"
            />
          </div>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <div className="footer-brand">
            <BrandMark size={22} />
            PATHO VISION · 病理图像智能诊断系统
          </div>
          <span>AI 结果仅供辅助，必须由病理医师复核</span>
          <span className="footer-note">PATHOLOGY · AI · REPORT</span>
          <span>© {new Date().getFullYear()} 病理科</span>
        </div>
      </footer>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        placement="right"
        width={280}
        title={
          <Space size={8}>
            <BrandMark size={26} />
            <span style={{ fontWeight: 800, letterSpacing: 0.4 }}>PATHO VISION</span>
          </Space>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {visibleNav.map((item) => (
            <Link
              key={item.key}
              to={item.key}
              className={`nav-link${selectedKey === item.key ? ' active' : ''}`}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px' }}
              onClick={() => setDrawerOpen(false)}
            >
              {item.icon}
              {item.label}
            </Link>
          ))}
        </div>
        <div style={{ borderTop: '1px solid var(--line)', marginTop: 18, paddingTop: 16 }}>
          <Button
            block
            icon={<UserOutlined />}
            onClick={() => {
              setDrawerOpen(false);
              navigate('/profile');
            }}
          >
            个人中心
          </Button>
          <Button block danger icon={<LogoutOutlined />} style={{ marginTop: 8 }} onClick={logout}>
            退出登录
          </Button>
        </div>
      </Drawer>
    </div>
  );
}
