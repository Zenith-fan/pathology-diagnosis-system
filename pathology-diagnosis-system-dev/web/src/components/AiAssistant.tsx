import { Alert, Button, Drawer, Empty, FloatButton, Input, Modal, Popconfirm, Space, Spin, Typography } from 'antd';
import { AudioOutlined, ClearOutlined, DeleteOutlined, HistoryOutlined, LeftOutlined, PlusOutlined, RobotOutlined, SendOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  aiChatStream,
  deleteConversation,
  fetchConversationMessages,
  fetchConversations,
  type AiChatResult,
  type AiConversation,
  type AiMessage,
} from '../api/ai';
import { transition } from '../api/cases';
import { toast } from './MessageBridge';

const { Text } = Typography;

/* ---------- 浏览器语音识别(Chrome/Edge 的 Web Speech API,仅本地识别控制) ---------- */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

function createRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

interface UiMessage extends AiMessage {
  id: number;
  error?: boolean;
}

const WELCOME: UiMessage = {
  id: 0,
  role: 'assistant',
  content: '直接对我说 🤖\n· 打开 2026-00023\n· 查一下张伟\n· 把 2026-00023 完成取材\n· 帮我登记一个新送检\n· 我有哪些待办',
};

/** 渲染消息内文:[文本](/cases/123) 形式的内部链接可点击(白名单校验,其余按普通文本) */
function renderContent(text: string, linkColor: string, onLink: (path: string) => void): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const label = m[1];
    const href = m[2];
    if (/^\/cases\/\d+$/.test(href)) {
      parts.push(
        <a
          key={key++}
          onClick={() => onLink(href)}
          style={{ color: linkColor, textDecoration: 'underline', cursor: 'pointer', fontWeight: 600 }}
        >
          {label}
        </a>,
      );
    } else {
      parts.push(<span key={key++}>{label}</span>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** 全局悬浮 AI 操作助手(会话持久化到数据库,跨设备可续) */
export default function AiAssistant() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'chat' | 'history'>('chat');
  const [messages, setMessages] = useState<UiMessage[]>([WELCOME]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [loadingHist, setLoadingHist] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [listening, setListening] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  const recogRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef(''); // 开始录音时的输入框原文,语音内容追加在其后

  const stopListening = useCallback(() => {
    recogRef.current?.stop();
    setListening(false);
  }, []);

  // 抽屉关闭时停止录音
  useEffect(() => {
    if (!open && listening) stopListening();
  }, [open, listening, stopListening]);
  // 组件卸载时停止
  useEffect(() => () => stopListening(), [stopListening]);

  const toggleListening = () => {
    if (listening) {
      stopListening();
      return;
    }
    const recog = createRecognition();
    if (!recog) {
      toast().warning('当前浏览器不支持语音输入，请使用 Chrome 或 Edge');
      return;
    }
    baseTextRef.current = input;
    recog.lang = 'zh-CN';
    recog.continuous = true;
    recog.interimResults = true;
    recog.onresult = (e) => {
      let finalText = '';
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r[0]?.transcript ?? '';
        if (r.isFinal) finalText += t;
        else interim += t;
      }
      const next = (baseTextRef.current + finalText + interim).slice(0, 2000);
      setInput(next);
      if (finalText) baseTextRef.current = (baseTextRef.current + finalText).slice(0, 2000);
    };
    recog.onend = () => setListening(false);
    recog.onerror = (e) => {
      setListening(false);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        toast().error('麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试');
      } else if (e.error !== 'aborted' && e.error !== 'no-speech') {
        toast().error(`语音识别出错：${e.error ?? '未知'}`);
      }
    };
    recogRef.current = recog;
    try {
      recog.start();
      setListening(true);
    } catch {
      setListening(false);
      toast().error('无法启动语音识别，请重试');
    }
  };

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const loadConversations = useCallback(async () => {
    setLoadingHist(true);
    try {
      const r = await fetchConversations();
      setConversations(r.list);
    } catch {
      // 统一错误提示
    } finally {
      setLoadingHist(false);
    }
  }, []);

  const openHistory = () => {
    setPanel('history');
    loadConversations();
  };

  const newConversation = () => {
    setMessages([WELCOME]);
    setConversationId(null);
    setUnavailable(false);
    setPanel('chat');
  };

  const openConversation = async (id: number) => {
    try {
      const r = await fetchConversationMessages(id);
      setMessages(
        r.list.map((m) => {
          idRef.current += 1;
          return { id: idRef.current, role: m.role, content: m.content };
        }),
      );
      setConversationId(id);
      setUnavailable(false);
      setPanel('chat');
    } catch {
      // 统一错误提示
    }
  };

  const removeConversation = async (id: number) => {
    try {
      await deleteConversation(id);
      if (conversationId === id) newConversation();
      loadConversations();
    } catch {
      // 统一错误提示
    }
  };

  /** 不可逆操作(作废/退回):前端弹窗二次确认后才真正执行 */
  const confirmPending = (pa: NonNullable<AiChatResult['pendingAction']>) => {
    const label = pa.action === 'void' ? '作废' : '退回初检';
    Modal.confirm({
      title: `确认${label} ${pa.pathologyNo}?`,
      content: `该操作不可逆。原因:${pa.remark || '(未填写)'}`,
      okText: `确认${label}`,
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          const next = await transition(pa.caseId, pa.action, { remark: pa.remark });
          toast().success(`${label}成功:${pa.pathologyNo} → ${next.caseRow.status}`);
          setMessages((prev) => [
            ...prev,
            { id: ++idRef.current, role: 'assistant', content: `✓ 已确认执行:${label} ${pa.pathologyNo},当前状态 ${next.caseRow.status}` },
          ]);
        } catch {
          // 统一错误提示
        }
      },
    });
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setUnavailable(false);
    const userMsg: UiMessage = { id: ++idRef.current, role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);
    const replyId = ++idRef.current;
    try {
      const history: AiMessage[] = [...messages, userMsg]
        .filter((m) => !m.error && m.id !== 0)
        .slice(-20)
        .map(({ role, content }) => ({ role, content }));
      // SSE 流式:增量渲染正在生成的回复
      setMessages((prev) => [...prev, { id: replyId, role: 'assistant', content: '' }]);
      const okStream = await aiChatStream(history, conversationId ?? undefined, {
        onDelta: (chunk) => {
          setMessages((prev) => prev.map((m) => (m.id === replyId ? { ...m, content: m.content + chunk } : m)));
        },
        onDone: (r) => {
          setConversationId(r.conversationId);
          if (r.openCase) {
            toast().success(`已为你打开 ${r.openCase.pathologyNo}`);
            setOpen(false);
            navigate(`/cases/${r.openCase.caseId}`);
          }
          if (r.pendingAction) confirmPending(r.pendingAction);
        },
      });
      if (!okStream) return;
      // 兜底:流结束但回复为空(异常情况)
      setMessages((prev) => {
        const last = prev.at(-1);
        return last && last.id === replyId && !last.content ? [...prev.slice(0, -1), { ...last, content: '(空回复)', error: true }] : prev;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '请求失败';
      if (msg.includes('未配置')) setUnavailable(true);
      setMessages((prev) => prev.map((m) => (m.id === replyId ? { ...m, content: `抱歉，出错了：${msg}`, error: true } : m)));
    } finally {
      setSending(false);
    }
  };

  const linkHandler = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <>
      <FloatButton
        icon={<RobotOutlined />}
        tooltip="AI 操作助手"
        onClick={() => setOpen(true)}
        style={{ insetInlineEnd: 24, insetBlockEnd: 24 }}
      />
      <Drawer
        title={
          panel === 'chat' ? (
            <Space>
              <RobotOutlined style={{ color: '#1677ff' }} />
              <span>AI 操作助手</span>
              <Button size="small" type="text" icon={<HistoryOutlined />} onClick={openHistory}>
                历史会话
              </Button>
              <Button size="small" type="text" icon={<PlusOutlined />} onClick={newConversation}>
                新会话
              </Button>
            </Space>
          ) : (
            <Space>
              <Button size="small" type="text" icon={<LeftOutlined />} onClick={() => setPanel('chat')}>
                返回
              </Button>
              <span>历史会话</span>
            </Space>
          )
        }
        placement="right"
        width={420}
        open={open}
        onClose={() => setOpen(false)}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
        footer={
          panel === 'chat' ? (
            <Space direction="vertical" size={8} style={{ display: 'flex', width: '100%' }}>
              <Input.TextArea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  listening
                    ? '🎤 正在聆听…（再点麦克风结束，内容可修改后发送）'
                    : '输入指令…（Enter 发送，Shift+Enter 换行，可点麦克风语音输入）'
                }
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Button
                  size="small"
                  type="text"
                  icon={<ClearOutlined />}
                  disabled={messages.length <= 1}
                  onClick={newConversation}
                >
                  清空会话
                </Button>
                <Space>
                  <Button
                    shape="circle"
                    type={listening ? 'primary' : 'default'}
                    danger={listening}
                    icon={<AudioOutlined />}
                    onClick={toggleListening}
                    title={listening ? '停止录音' : '语音输入(Chrome/Edge)'}
                  />
                  <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={send}>
                    发送
                  </Button>
                </Space>
              </div>
            </Space>
          ) : null
        }
      >
        {panel === 'history' ? (
          loadingHist ? (
            <div style={{ padding: 40, textAlign: 'center' }}>
              <Spin />
            </div>
          ) : conversations.length === 0 ? (
            <Empty style={{ marginTop: 60 }} description="暂无历史会话" />
          ) : (
            <div style={{ padding: 8 }}>
              {conversations.map((c) => (
                <div
                  key={c.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 10px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    background: c.id === conversationId ? '#e6f4ff' : 'transparent',
                  }}
                  onClick={() => openConversation(c.id)}
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#f5f5f5')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = c.id === conversationId ? '#e6f4ff' : 'transparent')}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {c.title}
                    </div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {c.updated_at} · {c.message_count} 条消息
                    </Text>
                  </div>
                  <Popconfirm title="删除该会话？" okText="删除" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={(e) => { e?.stopPropagation(); removeConversation(c.id); }} onCancel={(e) => e?.stopPropagation()}>
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </Popconfirm>
                </div>
              ))}
            </div>
          )
        ) : (
          <>
            {unavailable && (
              <Alert
                type="warning"
                showIcon
                message="AI 助手未配置"
                description="管理员尚未配置 API key（server/data/ai-config.json），请联系管理员。"
                style={{ margin: 12 }}
              />
            )}
            <div
              ref={listRef}
              style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}
            >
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
                  {renderContent(m.content, m.role === 'user' ? '#e6f4ff' : '#1677ff', linkHandler)}
                </div>
              ))}
              {sending && (
                <div
                  style={{
                    alignSelf: 'flex-start',
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: '#f5f5f5',
                    fontSize: 13,
                    color: '#999',
                  }}
                >
                  正在思考…
                </div>
              )}
            </div>
          </>
        )}
      </Drawer>
    </>
  );
}
