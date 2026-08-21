import { Button, Card, Form, Input, Select, Space, Typography } from 'antd';
import { ExperimentOutlined, IdcardOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { MessageBridge, toast } from '../components/MessageBridge';
import { SELF_REGISTER_ROLES } from '../constants';
import type { Role } from '../types';

const { Title, Text } = Typography;

const QUICK_ACCOUNTS: Array<{ username: string; password: string; name: string; role: Role; desc: string }> = [
  { username: 'tech1', password: '123456', name: '王技师', role: '技师', desc: '登记、取材、制片' },
  { username: 'patho1', password: '123456', name: '陈初检', role: '初检医师', desc: '书写报告、提交初诊' },
  { username: 'patho2', password: '123456', name: '林审核', role: '审核医师', desc: '审核签发、退回' },
  { username: 'admin', password: '123456', name: '管理员', role: '管理员', desc: '全部操作' },
];

interface RegisterFormValue {
  username: string;
  name: string;
  password: string;
  confirm: string;
  role: Role;
}

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginForm] = Form.useForm<{ username: string; password: string }>();
  const [registerForm] = Form.useForm<RegisterFormValue>();

  const doLogin = async (username: string, password: string) => {
    try {
      const user = await login(username, password);
      toast().success(`欢迎，${user.name}（${user.role}）`);
      navigate('/', { replace: true });
    } catch {
      // 错误提示已由 api/client 统一处理
    }
  };

  const doRegister = async (v: RegisterFormValue) => {
    try {
      const user = await register({ username: v.username, password: v.password, name: v.name, role: v.role });
      toast().success(`注册成功，欢迎，${user.name}（${user.role}）`);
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

        {mode === 'login' ? (
          <>
            <Form form={loginForm} onFinish={(v) => doLogin(v.username, v.password)} size="large">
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
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('register')}>
                没有账号？注册账号
              </Button>
            </div>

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
          </>
        ) : (
          <>
            <Form form={registerForm} onFinish={doRegister} size="large">
              <Form.Item
                name="username"
                rules={[
                  { required: true, message: '请输入用户名' },
                  { pattern: /^[A-Za-z0-9_]{3,30}$/, message: '3-30 位字母、数字或下划线' },
                ]}
              >
                <Input prefix={<UserOutlined />} placeholder="用户名（3-30 位字母/数字/下划线）" autoFocus />
              </Form.Item>
              <Form.Item
                name="name"
                rules={[{ required: true, message: '请填写姓名' }, { max: 30, message: '姓名不超过 30 个字符' }]}
              >
                <Input prefix={<IdcardOutlined />} placeholder="姓名" />
              </Form.Item>
              <Form.Item
                name="password"
                rules={[{ required: true, message: '请输入密码' }, { min: 6, message: '密码至少 6 位' }]}
              >
                <Input.Password prefix={<LockOutlined />} placeholder="密码（至少 6 位）" />
              </Form.Item>
              <Form.Item
                name="confirm"
                dependencies={['password']}
                rules={[
                  { required: true, message: '请再次输入密码' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || value === getFieldValue('password')) return Promise.resolve();
                      return Promise.reject(new Error('两次输入的密码不一致'));
                    },
                  }),
                ]}
              >
                <Input.Password prefix={<LockOutlined />} placeholder="确认密码" />
              </Form.Item>
              <Form.Item name="role" rules={[{ required: true, message: '请选择角色' }]}>
                <Select
                  placeholder="选择角色（管理员由系统预置）"
                  options={SELF_REGISTER_ROLES.map((r) => ({ label: r, value: r }))}
                />
              </Form.Item>
              <Form.Item style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" block>
                  注 册
                </Button>
              </Form.Item>
            </Form>
            <div style={{ textAlign: 'center' }}>
              <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('login')}>
                已有账号？返回登录
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
