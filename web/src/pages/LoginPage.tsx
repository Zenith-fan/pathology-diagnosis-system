import { Alert, Button, Card, Checkbox, Form, Input, Modal, Select, Space, Tabs, Typography } from 'antd';
import { IdcardOutlined, LockOutlined, MobileOutlined, UserOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import type { InputRef } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/auth';
import { sendCode, resetPassword, changePassword } from '../api/auth';
import { replaceToken } from '../api/client';
import { MessageBridge, toast } from '../components/MessageBridge';
import { SELF_REGISTER_ROLES } from '../constants';
import BrandMark from '../components/BrandMark';
import type { Role } from '../types';

const { Title, Text } = Typography;

const QUICK_ACCOUNTS: Array<{ username: string; password: string; name: string; role: Role; desc: string }> = [
  { username: 'tech1', password: '123456', name: '王技师', role: '技师', desc: '登记、取材、制片' },
  { username: 'patho1', password: '123456', name: '陈初检', role: '初检医师', desc: '书写报告、提交初诊' },
  { username: 'patho2', password: '123456', name: '林审核', role: '审核医师', desc: '审核签发、退回' },
  { username: 'admin', password: '123456', name: '管理员', role: '管理员', desc: '全部操作' },
];

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const EMAIL_PATTERN = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;

interface RegisterFormValue {
  username: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  confirm: string;
  role: Role;
}

interface ForgotFormValue {
  account: string;
  code: string;
  newPassword: string;
  confirm: string;
}

/** 60 秒发送倒计时 */
function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return { left, start: () => setLeft(60) };
}

export default function LoginPage() {
  const { login, loginByCode, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [loginTab, setLoginTab] = useState<'pwd' | 'code'>('pwd');

  const [pwdForm] = Form.useForm<{ account: string; password: string }>();
  const [codeForm] = Form.useForm<{ account: string; code: string }>();
  const [registerForm] = Form.useForm<RegisterFormValue>();
  const [forgotForm] = Form.useForm<ForgotFormValue>();
  const pwdRef = useRef<InputRef>(null);

  // 验证码相关状态（登录/找回各一套）
  const loginCd = useCountdown();
  const resetCd = useCountdown();
  const [loginDemoCode, setLoginDemoCode] = useState('');
  const [forgotDemoCode, setForgotDemoCode] = useState('');
  const [sending, setSending] = useState(false);
  const [remember, setRemember] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [forceChange, setForceChange] = useState<{ old: string; fresh: string } | null>(null);

  const afterAuth = (user: { name: string; role: string; mustChangePw?: boolean }, prefix: string) => {
    toast().success(`${prefix}，${user.name}（${user.role}）`);
    if (user.mustChangePw) {
      // 演示弱口令账号:强制改密后才能进入系统
      setForceChange({ old: '', fresh: '' });
      return;
    }
    navigate('/', { replace: true });
  };

  const doPwdLogin = async (v: { account: string; password: string }) => {
    if (submitting) return; // 防止连点/重复提交产生多次失败计数
    setSubmitting(true);
    try {
      afterAuth(await login(v.account, v.password, remember), '欢迎');
    } catch {
      // 错误提示已由 api/client 统一处理（账号或密码错误 / 失败次数过多）
    } finally {
      setSubmitting(false);
    }
  };

  const doCodeLogin = async (v: { account: string; code: string }) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      afterAuth(await loginByCode(v.account, v.code, remember), '欢迎');
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setSubmitting(false);
    }
  };

  const doRegister = async (v: RegisterFormValue) => {
    try {
      const u = await register({
        username: v.username,
        password: v.password,
        name: v.name,
        role: v.role,
        phone: v.phone,
        email: v.email || undefined,
      });
      if (u) {
        afterAuth(u, '注册成功，欢迎');
      } else {
        // 管理员注册:进入待审核,提示后回到登录页
        toast().success('注册成功，请等待现有管理员审核，审核通过后即可登录');
        setMode('login');
      }
    } catch {
      // 错误提示已由 api/client 统一处理
    }
  };

  const doForgot = async (v: ForgotFormValue) => {
    try {
      await resetPassword(v.account, v.code, v.newPassword);
      toast().success('密码已重置，请使用新密码登录');
      setMode('login');
      setLoginTab('pwd');
      pwdForm.setFieldsValue({ account: v.account, password: '' });
    } catch {
      // 错误提示已由 api/client 统一处理
    }
  };

  /** 发送验证码（演示模式：明文码显示在页面上） */
  const doSendCode = async (scene: 'login' | 'reset', account: string) => {
    const acc = account.trim();
    if (!acc || (!PHONE_PATTERN.test(acc) && !EMAIL_PATTERN.test(acc))) {
      toast().warning('请先填写正确的手机号或邮箱');
      return false;
    }
    setSending(true);
    try {
      const r = await sendCode(acc, scene);
      if (scene === 'login') {
        setLoginDemoCode(r.demoCode);
        loginCd.start();
      } else {
        setForgotDemoCode(r.demoCode);
        resetCd.start();
      }
      toast().success(`演示验证码：${r.demoCode}（生产环境将通过短信/邮件送达）`);
      return true;
    } catch {
      return false;
    } finally {
      setSending(false);
    }
  };

  const demoCodeHint = (code: string) =>
    code && (
      <Text type="warning" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
        演示验证码：{code}（生产环境将通过短信/邮件送达）
      </Text>
    );

  return (
    <div className="login-page">
      <MessageBridge />
      <aside className="login-aside">
        <div className="brand" style={{ cursor: 'default' }}>
          <BrandMark size={38} />
          <span className="brand-text">
            <span className="brand-name">PATHO VISION</span>
            <span className="brand-sub">病理图像智能诊断</span>
          </span>
        </div>
        <div>
          <div className="eyebrow">PATHOLOGY · AI · WORKFLOW</div>
          <h1 className="login-aside-title">
            让每一张切片，
            <br />
            <em>都有 AI 的第二视角。</em>
          </h1>
          <p className="login-aside-desc">
            病例建档、图像推理、医师复核与报告签发，在同一条工作流里完成。
            模型给出概率，医师做出判断，每一步都有据可查。
          </p>
          <div className="login-aside-stats">
            <div>
              <b>双标签</b>
              <span>良性 / 恶性概率</span>
            </div>
            <div>
              <b>可追溯</b>
              <span>复核意见留痕</span>
            </div>
            <div>
              <b>全流程</b>
              <span>建档到报告签发</span>
            </div>
          </div>
        </div>
        <div className="login-aside-image">
          <img src="/demo/hist-breast-idc.png" alt="病理切片演示样本" />
          <span className="caption">H&E · 病理切片演示样本 · 非真实病例</span>
        </div>
      </aside>
      <main className="login-main">
      <Modal
        title="首次登录请修改密码"
        open={!!forceChange}
        closable={false}
        maskClosable={false}
        keyboard={false}
        okText="修改并进入系统"
        okButtonProps={{ disabled: !forceChange?.old || !forceChange?.fresh }}
        onOk={async () => {
          const fc = forceChange!;
          try {
            const r = await changePassword(fc.old, fc.fresh);
            // 服务端改密后吊销了旧 token，必须换上新 token，否则进入系统会被 401 踢回登录页
            if (r.token) replaceToken(r.token);
            toast().success('密码已更新，正在进入系统');
            setForceChange(null);
            navigate('/', { replace: true });
          } catch {
            // 错误已统一提示(旧密码错/策略不符)
          }
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="当前为演示初始密码,安全起见请先设置新密码"
          description="新密码需至少 8 位,且同时包含字母和数字。"
          style={{ marginBottom: 12 }}
        />
        <Form layout="vertical">
          <Form.Item label="原密码(123456)">
            <Input.Password value={forceChange?.old ?? ''} onChange={(e) => setForceChange((f) => (f ? { ...f, old: e.target.value } : f))} />
          </Form.Item>
          <Form.Item
            label="新密码"
            validateStatus={forceChange?.fresh && !(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(forceChange.fresh)) ? 'error' : ''}
            help={forceChange?.fresh && !(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(forceChange.fresh)) ? '至少 8 位且包含字母和数字' : ''}
          >
            <Input.Password value={forceChange?.fresh ?? ''} onChange={(e) => setForceChange((f) => (f ? { ...f, fresh: e.target.value } : f))} />
          </Form.Item>
        </Form>
      </Modal>
      <Card className="login-card" styles={{ body: { padding: 30 } }}>
        <Space direction="vertical" size={4} style={{ width: '100%', textAlign: 'center', marginBottom: 20 }}>
          <BrandMark size={42} />
          <Title level={4} style={{ margin: 0 }}>
            PATHO VISION
          </Title>
          <Text type="secondary">病理图像智能诊断系统 · 演示环境</Text>
        </Space>

        {mode === 'login' && (
          <>
            <Tabs
              activeKey={loginTab}
              onChange={(k) => setLoginTab(k as 'pwd' | 'code')}
              centered
              items={[
                {
                  key: 'pwd',
                  label: '账密登录',
                  children: (
                    <>
                      <Form form={pwdForm} onFinish={doPwdLogin} size="large">
                        <Form.Item name="account" rules={[{ required: true, message: '请输入账号' }]}>
                          <Input
                            prefix={<UserOutlined />}
                            placeholder="工号 / 手机号 / 邮箱"
                            autoFocus
                            onPressEnter={(e) => {
                              // 回车跳到密码框，而不是触发表单提交
                              e.preventDefault();
                              pwdRef.current?.focus();
                            }}
                          />
                        </Form.Item>
                        <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
                          <Input.Password prefix={<LockOutlined />} placeholder="密码" ref={pwdRef} />
                        </Form.Item>
                        <Form.Item style={{ marginBottom: 12 }}>
                          <Button type="primary" htmlType="submit" block loading={submitting}>
                            登 录
                          </Button>
                        </Form.Item>
                        <Form.Item style={{ marginBottom: 12 }}>
                          <Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)}>
                            记住我（7 天内免登录）
                          </Checkbox>
                        </Form.Item>
                      </Form>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('forgot')}>
                          忘记密码？
                        </Button>
                        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('register')}>
                          没有账号？注册账号
                        </Button>
                      </div>

                      <Text type="secondary" style={{ fontSize: 12 }}>
                        演示账号（初始密码均为 123456，已改密的账号请手动输入新密码），点击卡片快捷登录：
                      </Text>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                        {QUICK_ACCOUNTS.map((acc) => (
                          <Card
                            key={acc.username}
                            size="small"
                            hoverable
                            onClick={() => doPwdLogin({ account: acc.username, password: acc.password })}
                            styles={{ body: { padding: '8px 10px' } }}
                          >
                            <div style={{ fontWeight: 600 }}>
                              {acc.name}{' '}
                              <Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                                ({acc.username})
                              </Text>
                            </div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {acc.role} · {acc.desc}
                            </Text>
                          </Card>
                        ))}
                      </div>
                    </>
                  ),
                },
                {
                  key: 'code',
                  label: '验证码登录',
                  children: (
                    <Form form={codeForm} onFinish={doCodeLogin} size="large">
                      <Form.Item
                        name="account"
                        rules={[
                          { required: true, message: '请输入手机号或邮箱' },
                          {
                            validator(_, v) {
                              if (!v || PHONE_PATTERN.test(v) || EMAIL_PATTERN.test(v)) return Promise.resolve();
                              return Promise.reject(new Error('格式不正确'));
                            },
                          },
                        ]}
                      >
                        <Input prefix={<MobileOutlined />} placeholder="手机号 / 邮箱" autoFocus />
                      </Form.Item>
                      {demoCodeHint(loginDemoCode)}
                      <Form.Item
                        name="code"
                        rules={[
                          { required: true, message: '请输入验证码' },
                          { pattern: /^\d{6}$/, message: '验证码为 6 位数字' },
                        ]}
                      >
                        <Input
                          prefix={<LockOutlined />}
                          placeholder="验证码"
                          maxLength={6}
                          suffix={
                            <Button
                              type="link"
                              size="small"
                              style={{ padding: 0 }}
                              disabled={loginCd.left > 0 || sending}
                              onClick={() => doSendCode('login', codeForm.getFieldValue('account') ?? '')}
                            >
                              {loginCd.left > 0 ? `${loginCd.left}s 后重发` : '获取验证码'}
                            </Button>
                          }
                        />
                      </Form.Item>
                      <Form.Item style={{ marginBottom: 12 }}>
                        <Button type="primary" htmlType="submit" block loading={submitting}>
                          登 录
                        </Button>
                      </Form.Item>
                      <Form.Item style={{ marginBottom: 12 }}>
                        <Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)}>
                          记住我（7 天内免登录）
                        </Checkbox>
                      </Form.Item>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('forgot')}>
                          忘记密码？
                        </Button>
                        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('register')}>
                          没有账号？注册账号
                        </Button>
                      </div>
                    </Form>
                  ),
                },
              ]}
            />
          </>
        )}

        {mode === 'forgot' && (
          <Form form={forgotForm} onFinish={doForgot} size="large">
            <Title level={5} style={{ textAlign: 'center', marginTop: 0 }}>
              找回密码
            </Title>
            <Form.Item
              name="account"
              rules={[
                { required: true, message: '请输入绑定的手机号或邮箱' },
                {
                  validator(_, v) {
                    if (!v || PHONE_PATTERN.test(v) || EMAIL_PATTERN.test(v)) return Promise.resolve();
                    return Promise.reject(new Error('格式不正确'));
                  },
                },
              ]}
            >
              <Input prefix={<MobileOutlined />} placeholder="绑定的手机号 / 邮箱" autoFocus />
            </Form.Item>
            {demoCodeHint(forgotDemoCode)}
            <Form.Item
              name="code"
              rules={[
                { required: true, message: '请输入验证码' },
                { pattern: /^\d{6}$/, message: '验证码为 6 位数字' },
              ]}
            >
              <Input
                prefix={<LockOutlined />}
                placeholder="验证码"
                maxLength={6}
                suffix={
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0 }}
                    disabled={resetCd.left > 0 || sending}
                    onClick={() => doSendCode('reset', forgotForm.getFieldValue('account') ?? '')}
                  >
                    {resetCd.left > 0 ? `${resetCd.left}s 后重发` : '获取验证码'}
                  </Button>
                }
              />
            </Form.Item>
            <Form.Item
              name="newPassword"
              rules={[{ required: true, message: '请输入新密码' }, { min: 6, message: '新密码至少 6 位' }]}
            >
              <Input.Password prefix={<LockOutlined />} placeholder="新密码（至少 6 位）" />
            </Form.Item>
            <Form.Item
              name="confirm"
              dependencies={['newPassword']}
              rules={[
                { required: true, message: '请再次输入新密码' },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || value === getFieldValue('newPassword')) return Promise.resolve();
                    return Promise.reject(new Error('两次输入的密码不一致'));
                  },
                }),
              ]}
            >
              <Input.Password prefix={<LockOutlined />} placeholder="确认新密码" />
            </Form.Item>
            <Form.Item style={{ marginBottom: 12 }}>
              <Button type="primary" htmlType="submit" block>
                重置密码
              </Button>
            </Form.Item>
            <div style={{ textAlign: 'center' }}>
              <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setMode('login')}>
                返回登录
              </Button>
            </div>
          </Form>
        )}

        {mode === 'register' && (
          <>
            <Form form={registerForm} onFinish={doRegister} size="large">
              <Form.Item
                name="username"
                rules={[
                  { required: true, message: '请输入工号' },
                  { pattern: /^[A-Za-z0-9_]{3,30}$/, message: '3-30 位字母、数字或下划线' },
                ]}
              >
                <Input prefix={<UserOutlined />} placeholder="工号（3-30 位字母/数字/下划线）" autoFocus />
              </Form.Item>
              <Form.Item
                name="name"
                rules={[{ required: true, message: '请填写姓名' }, { max: 30, message: '姓名不超过 30 个字符' }]}
              >
                <Input prefix={<IdcardOutlined />} placeholder="姓名" />
              </Form.Item>
              <Form.Item
                name="phone"
                rules={[
                  { required: true, message: '请填写手机号' },
                  { pattern: PHONE_PATTERN, message: '手机号格式不正确' },
                ]}
              >
                <Input prefix={<MobileOutlined />} placeholder="手机号（可用于登录/找回密码）" />
              </Form.Item>
              <Form.Item name="email" rules={[{ pattern: EMAIL_PATTERN, message: '邮箱格式不正确' }]}>
                <Input prefix={<MobileOutlined />} placeholder="邮箱（选填，可用于登录/找回密码）" />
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
                  placeholder="选择角色（管理员注册需现有管理员审核）"
                  options={[...SELF_REGISTER_ROLES, '管理员'].map((r) => ({
                    label: r === '管理员' ? '管理员（注册后需审核）' : r,
                    value: r,
                  }))}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(prev, cur) => prev.role !== cur.role}>
                {() =>
                  registerForm.getFieldValue('role') === '管理员' ? (
                    <Alert
                      type="info"
                      showIcon
                      style={{ marginBottom: 16 }}
                      message="管理员账号注册后需由现有管理员审核，审核通过前无法登录。"
                    />
                  ) : null
                }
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
      </main>
    </div>
  );
}
