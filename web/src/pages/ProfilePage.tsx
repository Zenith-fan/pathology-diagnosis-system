import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Menu,
  Modal,
  Radio,
  Row,
  Space,
  Statistic,
  Tag,
  Timeline,
  Typography,
  Upload,
} from 'antd';
import { PlusOutlined, UserOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { changePassword, deleteMe, me as apiMe, updateMe } from '../api/auth';
import { fetchMyActivities } from '../api/users';
import { useAuth } from '../stores/auth';
import { replaceToken } from '../api/client';
import { toast } from '../components/MessageBridge';
import PageHero from '../components/PageHero';
import { EVENT_COLOR, EVENT_LABEL, ROLE_COLOR } from '../constants';
import { compressImage } from '../utils/image';
import type { MeUser, MyActivities } from '../types';

const { Text, Title } = Typography;

type Panel = 'info' | 'security' | 'activity' | 'delete';

const PANEL_LABEL: Record<Panel, string> = {
  info: '基本信息',
  security: '安全设置',
  activity: '我的动态',
  delete: '注销账号',
};

interface InfoFormValue {
  name: string;
  gender: '男' | '女' | null;
  bio: string;
  phone: string;
  email: string;
}

interface PwdFormValue {
  oldPassword: string;
  newPassword: string;
  confirm: string;
}

export default function ProfilePage() {
  const { user, reload, logout } = useAuth();
  const [panel, setPanel] = useState<Panel>('info');
  const [editing, setEditing] = useState(false);
  const [info, setInfo] = useState<MeUser | null>(null);
  const [avatarDraft, setAvatarDraft] = useState<string | null>(null);
  const [activities, setActivities] = useState<MyActivities | null>(null);
  const [infoForm] = Form.useForm<InfoFormValue>();
  const [pwdForm] = Form.useForm<PwdFormValue>();
  const [deleteForm] = Form.useForm<{ password: string }>();
  const [savingInfo, setSavingInfo] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const syncInfoForm = useCallback(
    (u: MeUser) => {
      infoForm.setFieldsValue({
        name: u.name,
        gender: u.gender,
        bio: u.bio,
        phone: u.phone ?? '',
        email: u.email ?? '',
      });
      setAvatarDraft(u.avatar);
    },
    [infoForm],
  );

  const load = useCallback(() => {
    apiMe().then((r) => {
      if (r.user) {
        setInfo(r.user);
        syncInfoForm(r.user);
      }
    });
    fetchMyActivities().then(setActivities);
  }, [syncInfoForm]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) return null;

  const saveInfo = async (v: InfoFormValue) => {
    setSavingInfo(true);
    try {
      await updateMe({
        name: v.name,
        gender: v.gender,
        bio: v.bio,
        avatar: avatarDraft,
        phone: v.phone.trim() || null,
        email: v.email.trim() || null,
      });
      await reload(); // 顶栏姓名即时刷新
      load();
      setEditing(false);
      toast().success('基本信息已保存');
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setSavingInfo(false);
    }
  };

  const savePassword = async (v: PwdFormValue) => {
    setSavingPwd(true);
    try {
      const r = await changePassword(v.oldPassword, v.newPassword);
      if (r.token) replaceToken(r.token); // 旧 token 已吊销，换新 token 后本设备保持登录
      pwdForm.resetFields();
      toast().success('密码已更新，请牢记新密码（其他设备需重新登录）');
      void reload(); // 刷新用户态，使通知 SSE 以新 token 重连
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setSavingPwd(false);
    }
  };

  const confirmDelete = (password: string) => {
    Modal.confirm({
      title: `确认注销账号「${user.name}（${user.username}）」？`,
      content: '注销后账号无法恢复，手机号/邮箱将被释放；历史病例记录中的操作人姓名将保留。',
      okText: '确认注销',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeleting(true);
        try {
          await deleteMe(password);
          toast().success('账号已注销，感谢使用');
          logout();
        } catch {
          // 错误提示已由 api/client 统一处理
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  const cancelEdit = () => {
    if (info) syncInfoForm(info);
    setEditing(false);
  };

  return (
    <div>
      <PageHero
        eyebrow="PROFILE · 个人中心"
        title="账号与偏好"
        desc="维护个人资料、联系方式与登录密码；修改密码后其他设备上的会话将立即失效。"
      />
      <Row gutter={12}>
      <Col xs={24} md={6} lg={5}>
        <Card styles={{ body: { padding: 0 } }}>
          <div style={{ padding: '12px 16px', fontWeight: 600, borderBottom: '1px solid #f0f0f0' }}>
            账号管理
          </div>
          <Menu
            mode="inline"
            selectedKeys={[panel]}
            onClick={({ key }) => setPanel(key as Panel)}
            items={(Object.keys(PANEL_LABEL) as Panel[]).map((k) => ({
              key: k,
              label: PANEL_LABEL[k],
              ...(k === 'delete' ? { danger: true } : {}),
            }))}
            style={{ borderInlineEnd: 'none' }}
          />
        </Card>
      </Col>

      <Col xs={24} md={18} lg={19}>
        {panel === 'info' && (
          <Card
            title={PANEL_LABEL.info}
            extra={
              editing ? null : (
                <Button type="link" onClick={() => setEditing(true)}>
                  修改
                </Button>
              )
            }
            styles={{ body: { paddingTop: 12 } }}
          >
            {editing ? (
              <Form form={infoForm} layout="vertical" onFinish={saveInfo} style={{ maxWidth: 520 }}>
                <Form.Item label="头像">
                  <Space align="start">
                    <Upload
                      accept="image/*"
                      showUploadList={false}
                      beforeUpload={(file) => {
                        if (!file.type.startsWith('image/')) {
                          toast().error('只能上传图片文件');
                          return false;
                        }
                        if (file.size > 2 * 1024 * 1024) {
                          toast().error('图片不能超过 2MB');
                          return false;
                        }
                        compressImage(file, 240, 0.85)
                          .then(setAvatarDraft)
                          .catch(() => toast().error('图片处理失败，请换一张试试'));
                        return false; // 阻止自动上传，仅本地处理
                      }}
                    >
                      {avatarDraft ? (
                        <Avatar size={96} src={avatarDraft} />
                      ) : (
                        <div
                          style={{
                            width: 96,
                            height: 96,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: '1px dashed #d9d9d9',
                            borderRadius: 8,
                            color: '#999',
                            background: '#fafafa',
                            cursor: 'pointer',
                          }}
                        >
                          <PlusOutlined style={{ fontSize: 20 }} />
                          <span style={{ fontSize: 12, marginTop: 4 }}>上传头像</span>
                        </div>
                      )}
                    </Upload>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      点击图片更换头像
                      <br />
                      支持 jpg/png/gif/webp，2MB 以内
                      <br />
                      保存时自动压缩为 240×240
                    </Text>
                  </Space>
                </Form.Item>
                <Form.Item label="工号">
                  <Input value={info?.username ?? user.username} disabled />
                </Form.Item>
                <Form.Item label="角色">
                  <Input value={user.role} disabled />
                </Form.Item>
                <Form.Item
                  name="name"
                  label="姓名"
                  rules={[
                    { required: true, message: '请填写姓名' },
                    { max: 30, message: '姓名不超过 30 个字符' },
                  ]}
                >
                  <Input style={{ maxWidth: 320 }} />
                </Form.Item>
                <Form.Item name="gender" label="性别">
                  <Radio.Group
                    options={[
                      { label: '男', value: '男' },
                      { label: '女', value: '女' },
                    ]}
                  />
                </Form.Item>
                <Form.Item
                  name="phone"
                  label="手机号"
                  rules={[
                    { required: true, message: '请填写手机号' },
                    { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' },
                  ]}
                >
                  <Input style={{ maxWidth: 320 }} placeholder="可用于登录 / 找回密码" />
                </Form.Item>
                <Form.Item
                  name="email"
                  label="邮箱"
                  rules={[{ pattern: /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/, message: '邮箱格式不正确' }]}
                >
                  <Input style={{ maxWidth: 320 }} placeholder="选填，可用于登录 / 找回密码" />
                </Form.Item>
                <Form.Item name="bio" label="个人简介">
                  <Input.TextArea rows={3} maxLength={500} showCount placeholder="介绍一下自己（选填）" />
                </Form.Item>
                <Form.Item style={{ marginBottom: 0 }}>
                  <Space>
                    <Button type="primary" htmlType="submit" loading={savingInfo}>
                      保存
                    </Button>
                    <Button onClick={cancelEdit}>取消</Button>
                  </Space>
                </Form.Item>
              </Form>
            ) : (
              <Descriptions
                bordered
                column={1}
                size="small"
                labelStyle={{ width: 120 }}
                items={[
                  {
                    key: 'avatar',
                    label: '头像',
                    children: (
                      <Avatar
                        size={64}
                        src={info?.avatar ?? undefined}
                        icon={<UserOutlined />}
                      />
                    ),
                  },
                  { key: 'name', label: '姓名', children: info?.name ?? '-' },
                  { key: 'gender', label: '性别', children: info?.gender ?? '未填写' },
                  { key: 'username', label: '工号', children: info?.username ?? user.username },
                  { key: 'phone', label: '手机号', children: info?.phone ?? '未绑定' },
                  { key: 'email', label: '邮箱', children: info?.email ?? '未绑定' },
                  {
                    key: 'role',
                    label: '角色',
                    children: <Tag color={ROLE_COLOR[user.role] ?? 'default'}>{user.role}</Tag>,
                  },
                  { key: 'created', label: '创建时间', children: info?.created_at ?? '-' },
                  {
                    key: 'bio',
                    label: '个人简介',
                    children: info?.bio ? (
                      <Text style={{ whiteSpace: 'pre-wrap' }}>{info.bio}</Text>
                    ) : (
                      <Text type="secondary">未填写</Text>
                    ),
                  },
                ]}
              />
            )}
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 16 }}>
              * 我们确保你所提供的信息均处于严格保密状态，不会泄露
            </Text>
          </Card>
        )}

        {panel === 'security' && (
          <Card title={PANEL_LABEL.security} styles={{ body: { paddingTop: 12 } }}>
            <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
              修改密码
            </Title>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
              修改后当前登录会话保持有效，其他设备需使用新密码登录
            </Text>
            <Form form={pwdForm} layout="vertical" onFinish={savePassword} style={{ maxWidth: 420 }}>
              <Form.Item name="oldPassword" label="原密码" rules={[{ required: true, message: '请输入原密码' }]}>
                <Input.Password placeholder="当前使用的密码" style={{ maxWidth: 320 }} />
              </Form.Item>
              <Form.Item
                name="newPassword"
                label="新密码"
                rules={[
                  { required: true, message: '请输入新密码' },
                  { min: 6, message: '新密码至少 6 位' },
                ]}
              >
                <Input.Password placeholder="至少 6 位" style={{ maxWidth: 320 }} />
              </Form.Item>
              <Form.Item
                name="confirm"
                label="确认新密码"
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
                <Input.Password placeholder="再次输入新密码" style={{ maxWidth: 320 }} />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={savingPwd}>
                更新密码
              </Button>
            </Form>
          </Card>
        )}

        {panel === 'activity' && (
          <Card title={PANEL_LABEL.activity} styles={{ body: { paddingTop: 12 } }}>
            {activities && (
              <Space size={32} style={{ marginBottom: 16 }}>
                <Statistic title="累计操作" value={activities.stats.total} />
                <Statistic title="本月操作" value={activities.stats.thisMonth} />
              </Space>
            )}
            {activities && activities.list.length > 0 ? (
              <Timeline
                mode="left"
                items={activities.list.map((e) => ({
                  key: e.id,
                  label: (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {e.created_at}
                    </Text>
                  ),
                  color: EVENT_COLOR[e.action] ?? 'blue',
                  children: (
                    <>
                      <Text strong>{EVENT_LABEL[e.action] ?? e.action}</Text>
                      <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                        <Link to={`/cases/${e.case_id}`}>{e.pathology_no}</Link>
                        {e.from_status ? ` · ${e.from_status} → ${e.to_status}` : ''}
                      </Text>
                      {e.remark && (
                        <div style={{ fontSize: 12, color: '#666' }}>原因：{e.remark}</div>
                      )}
                    </>
                  ),
                }))}
              />
            ) : (
              <Text type="secondary">暂无操作记录。</Text>
            )}
          </Card>
        )}

        {panel === 'delete' && (
          <Card title={PANEL_LABEL.delete} styles={{ body: { paddingTop: 12 } }}>
            {user.username === 'admin' ? (
              <Alert
                type="warning"
                showIcon
                message="内置管理员账号不可注销"
                description="内置管理员是系统预置账号，承担全部管理职责，不支持注销。"
              />
            ) : (
              <>
                <Alert
                  type="error"
                  showIcon
                  message="注销操作不可恢复，请谨慎操作"
                  description={
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      <li>账号信息（姓名、联系方式、头像、个人简介）将被永久删除</li>
                      <li>工号、手机号、邮箱将被释放，他人可重新注册使用</li>
                      <li>历史病例与流转记录中的操作人姓名将保留，以保证医疗记录完整</li>
                    </ul>
                  }
                  style={{ marginBottom: 16 }}
                />
                <Form
                  form={deleteForm}
                  layout="vertical"
                  onFinish={(v) => confirmDelete(v.password)}
                  style={{ maxWidth: 420 }}
                >
                  <Form.Item
                    name="password"
                    label="当前密码"
                    rules={[{ required: true, message: '请输入当前密码确认身份' }]}
                  >
                    <Input.Password placeholder="输入当前密码确认" style={{ maxWidth: 320 }} />
                  </Form.Item>
                  <Button danger type="primary" htmlType="submit" loading={deleting}>
                    注销账号
                  </Button>
                </Form>
              </>
            )}
          </Card>
        )}
      </Col>
      </Row>
    </div>
  );
}
