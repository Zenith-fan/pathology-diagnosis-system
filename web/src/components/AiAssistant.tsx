import { Alert, Button, Drawer, FloatButton, Input, Space, Typography } from 'antd';
import { ClearOutlined, RobotOutlined, SendOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { aiChat, type AiMessage } from '../api/ai';

const { Text } = Typography;

interface UiMessage extends AiMessage {
  id: number;
  error?: boolean;
}

const WELCOME: UiMessage = {
  id: 0,
  role: 'assistant',
  content:
    '你好，我是病理系统的 AI 小助手 🤖 可以问我系统的使用问题，例如：\n· 为什么报告填写不了？\n· 怎么作废病例？\n· 报告怎么上传图片？',
};

/** 全局悬浮 AI 聊天窗（会话仅存于内存，刷新即清空） */
export default function AiAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setUnavailable(false);
    setMessages((prev) => [...prev, { id: ++idRef.current, role: 'user', content: text }]);
    setSending(true);
    try {
      const userMsg: UiMessage = { id: ++idRef.current, role: 'user', content: text };
      const history: AiMessage[] = [...messages, userMsg]
        .filter((m) => !m.error && m.id !== 0)
        .slice(-20)
        .map(({ role, content }) => ({ role, content }));
      const r = await aiChat(history);
      setMessages((prev) => [...prev, { id: ++idRef.current, role: 'assistant', content: r.reply }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '请求失败';
      if (msg.includes('未配置')) setUnavailable(true);
      setMessages((prev) => [
        ...prev,
        { id: ++idRef.current, role: 'assistant', content: `抱歉，出错了：${msg}`, error: true },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <FloatButton
        icon={<RobotOutlined />}
        tooltip="AI 小助手"
        onClick={() => setOpen(true)}
        style={{ insetInlineEnd: 24, insetBlockEnd: 24 }}
      />
      <Drawer
        title={
          <Space>
            <RobotOutlined style={{ color: '#1677ff' }} />
            <span>AI 小助手</span>
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
              系统使用咨询
            </Text>
          </Space>
        }
        placement="right"
        width={400}
        open={open}
        onClose={() => setOpen(false)}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
        footer={
          <Space direction="vertical" size={8} style={{ display: 'flex', width: '100%' }}>
            <Input.TextArea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入问题…（Enter 发送，Shift+Enter 换行）"
              autoSize={{ minRows: 1, maxRows: 4 }}
              maxLength={2000}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={sending}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Button
                size="small"
                type="text"
                icon={<ClearOutlined />}
                disabled={messages.length <= 1}
                onClick={() => {
                  setMessages([WELCOME]);
                  setUnavailable(false);
                }}
              >
                清空会话
              </Button>
              <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={send}>
                发送
              </Button>
            </div>
          </Space>
        }
      >
        {unavailable && (
          <Alert
            type="warning"
            showIcon
            message="AI 助手未配置"
            description="管理员尚未配置 API key（server/data/ai-config.json），请联系管理员。"
            style={{ margin: 12 }}
          />
        )}
        <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                padding: '8px 12px',
                borderRadius: 10,
                background: m.role === 'user' ? '#1677ff' : '#f5f5f5',
                color: m.role === 'user' ? '#fff' : m.error ? '#cf1322' : 'rgba(0,0,0,0.88)',
                fontSize: 13,
                lineHeight: 1.7,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {m.content}
            </div>
          ))}
          {sending && (
            <div style={{ alignSelf: 'flex-start', padding: '8px 12px', borderRadius: 10, background: '#f5f5f5', fontSize: 13, color: '#999' }}>
              正在思考…
            </div>
          )}
        </div>
      </Drawer>
    </>
  );
}
