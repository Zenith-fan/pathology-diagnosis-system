import { Card, Form, Input, Button, Space, Typography } from 'antd';
import { LockOutlined, UserOutlined, ExperimentOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { MessageBridge, toast } from '../components/MessageBridge';
import type { Role } from '../types';

const { Title, Text } = Typography;

const QUICK_ACCOUNTS: Array<{ username: string; password: string; name: string; role: Role; desc: string }> = [
  { username: 'tech1', password: '123456', name: '王技师', role: '技师', desc: '登记、取材、制片' },
  { username: 'patho1', password: '123456', name: '陈初检', role: '初检医师', desc: '书写报告、提交初诊' },
  { username: 'patho2', password: '123456', name: '林审核', role: '审核医师', desc: '审核签发、退回' },
  { username: 'admin', password: '123456', name: '管理员', role: '管理员', desc: '全部操作' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form] = Form.useForm<{ username: string; password: string }>();

  const doLogin = async (username: string, password: string) => {
    try {
      const user = await login(username, password);
      toast().success(`欢迎，${user.name}（${user.role}）`);
      navigate('/', { replace: true });
    } catch {
      // 错误提示已由 api/client 统一处理
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #1668dc 0%, #0d3d8f 100%)',
      }}
    >
      <MessageBridge />
      <Card style={{ width: 420, boxShadow: '0 4px 24px rgba(0,0,0,0.25)' }} styles={{ body: { padding: 28 } }}>
        <Space direction="vertical" size={4} style={{ width: '100%', textAlign: 'center', marginBottom: 20 }}>
          <ExperimentOutlined style={{ fontSize: 34, color: '#1668dc' }} />
          <Title level={4} style={{ margin: 0 }}>
            病理报告管理系统
          </Title>
          <Text type="secondary">××医院病理科</Text>
        </Space>

        <Form form={form} onFinish={(v) => doLogin(v.username, v.password)} size="large">
          <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined />} placeholder="用户名" autoFocus />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="密码" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 12 }}>
            <Button type="primary" htmlType="submit" block>
              登 录
            </Button>
          </Form.Item>
        </Form>

        <Text type="secondary" style={{ fontSize: 12 }}>
          演示账号（密码均为 123456），点击卡片快捷登录：
        </Text>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
          {QUICK_ACCOUNTS.map((acc) => (
            <Card
              key={acc.username}
              size="small"
              hoverable
              onClick={() => doLogin(acc.username, acc.password)}
              styles={{ body: { padding: '8px 10px' } }}
            >
              <div style={{ fontWeight: 600 }}>
                {acc.name} <Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>({acc.username})</Text>
              </div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {acc.role} · {acc.desc}
              </Text>
            </Card>
          ))}
        </div>
      </Card>
    </div>
  );
}
