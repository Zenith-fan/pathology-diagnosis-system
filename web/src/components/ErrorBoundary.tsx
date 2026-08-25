import { Button, Result, Typography } from 'antd';
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

const { Paragraph, Text } = Typography;

interface State {
  error: Error | null;
}

/** 全局错误边界:组件树抛错时降级为错误页(而非整页白屏) */
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Result
        status="error"
        title="页面出错了"
        subTitle="渲染过程中发生异常,刷新通常可以恢复。"
        extra={[
          <Button key="reload" type="primary" onClick={() => window.location.reload()}>
            刷新页面
          </Button>,
          <Button key="home" onClick={() => { window.location.href = '/'; }}>
            回到首页
          </Button>,
        ]}
      >
        <Paragraph copyable style={{ maxWidth: 640, margin: '0 auto', textAlign: 'left' }}>
          <Text type="danger" style={{ fontSize: 12 }}>
            {this.state.error.message}
          </Text>
        </Paragraph>
      </Result>
    );
  }
}
