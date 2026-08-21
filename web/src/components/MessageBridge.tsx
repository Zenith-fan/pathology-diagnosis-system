import { App } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';

// antd 5 静态 message 无法消费 context，通过桥接组件在挂载后注入实例
let api: MessageInstance | null = null;

export function MessageBridge(): null {
  const { message } = App.useApp();
  api = message;
  return null;
}

/** 全局轻提示；桥接未就绪时静默降级为 console */
export function toast(): Pick<MessageInstance, 'success' | 'error' | 'info' | 'warning'> {
  return (
    api ??
    ({
      success: (m) => console.log(m),
      error: (m) => console.error(m),
      info: (m) => console.info(m),
      warning: (m) => console.warn(m),
    } as Pick<MessageInstance, 'success' | 'error' | 'info' | 'warning'>)
  );
}
