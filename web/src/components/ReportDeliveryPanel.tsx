import { Alert, Button, Card, Form, Input, Select, Space, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { ReloadOutlined, SendOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchReportDeliveries, sendReportDelivery } from '../api/cases';
import { fetchUserDirectory, type UserDirectoryRow } from '../api/users';
import { toast } from './MessageBridge';
import { useAuth } from '../stores/auth';
import type { ReportDelivery, ReportDeliveryStatus } from '../types';

const { Text } = Typography;

interface SendFormValues {
  recipientUserIds: number[];
  message?: string;
}

const STATUS_META: Partial<Record<ReportDeliveryStatus, { label: string; color: string }>> = {
  sent: { label: '已送达', color: 'green' },
  failed: { label: '发送失败', color: 'red' },
};

/** 已签发报告的站内投递与留痕：收件人在「消息通知」中收到提醒，点击直达报告打印/导出 PDF 页面 */
export default function ReportDeliveryPanel({
  caseId,
  caseStatus,
  reportIssuedAt,
}: {
  caseId: number;
  caseStatus: string;
  reportIssuedAt?: string | null;
}) {
  const { user } = useAuth();
  const [form] = Form.useForm<SendFormValues>();
  const [list, setList] = useState<ReportDelivery[]>([]);
  const [directory, setDirectory] = useState<UserDirectoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const canSend = caseStatus === '已签发' && (user?.role === '审核医师' || user?.role === '管理员');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchReportDeliveries(caseId);
      setList(result.list);
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!canSend) return;
    fetchUserDirectory()
      .then((r) => setDirectory(r.list))
      .catch(() => {
        // 错误提示已由 api/client 统一处理
      });
  }, [canSend]);

  // 不把发送人自己列进默认候选，避免误发给自己
  const recipientOptions = useMemo(
    () =>
      directory
        .filter((u) => u.id !== user?.id)
        .map((u) => ({ value: u.id, label: `${u.name}（${u.username}）· ${u.role}` })),
    [directory, user?.id],
  );

  const handleSend = async (values: SendFormValues) => {
    setSending(true);
    try {
      const { list: sent } = await sendReportDelivery(caseId, {
        recipientUserIds: values.recipientUserIds,
        message: values.message?.trim() || undefined,
      });
      toast().success(`报告已发送给 ${sent.length} 位收件人，对方可在「消息通知」中查看`);
      form.resetFields(['recipientUserIds', 'message']);
      await load();
    } catch {
      // 错误提示已由 api/client 统一处理
    } finally {
      setSending(false);
    }
  };

  const columns: TableColumnsType<ReportDelivery> = [
    { title: '收件人', dataIndex: 'recipient', key: 'recipient', width: 210 },
    { title: '主题', dataIndex: 'subject', key: 'subject', width: 260, ellipsis: true },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (status: ReportDeliveryStatus) => {
        const meta = STATUS_META[status] ?? { label: status, color: 'default' };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    { title: '操作人', dataIndex: 'operator_name', key: 'operator_name', width: 110 },
    { title: '时间', dataIndex: 'created_at', key: 'created_at', width: 170 },
    {
      title: '失败原因',
      dataIndex: 'error_message',
      key: 'error_message',
      width: 240,
      ellipsis: true,
      render: (value: string) => value || '-',
    },
  ];

  return (
    <Card
      title="报告发送与记录"
      styles={{ body: { paddingTop: 12 } }}
      extra={
        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          刷新
        </Button>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="报告通过站内通知发送，无需配置邮箱"
        description="选择收件人后，对方会在右上角「消息通知」中收到提醒，点开即可查看报告，并打印或导出 PDF。"
      />

      {canSend ? (
        <Form form={form} layout="vertical" onFinish={(v) => void handleSend(v)} style={{ marginBottom: 16 }}>
          <Form.Item
            name="recipientUserIds"
            label="收件人（可多选）"
            rules={[{ required: true, message: '请选择至少一位收件人' }]}
            style={{ marginBottom: 12 }}
          >
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              placeholder="按姓名 / 工号 / 角色搜索并选择收件人"
              options={recipientOptions}
              maxTagCount="responsive"
              loading={canSend && directory.length === 0}
            />
          </Form.Item>
          <Form.Item name="message" label="附言（可选）" style={{ marginBottom: 12 }}>
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 5 }}
              maxLength={4000}
              showCount
              placeholder="留空则使用默认通知内容；附言会显示在对方的消息通知里"
            />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit" icon={<SendOutlined />} loading={sending}>
              发送报告
            </Button>
            {reportIssuedAt ? <Text type="secondary">签发时间：{reportIssuedAt}</Text> : null}
          </Space>
        </Form>
      ) : null}

      <Table<ReportDelivery>
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={list}
        loading={loading}
        pagination={false}
        scroll={{ x: 1050 }}
        locale={{ emptyText: '暂无报告发送记录' }}
      />
    </Card>
  );
}