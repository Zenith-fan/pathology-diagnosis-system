import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, App as AntdApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './stores/auth';
import ErrorBoundary from './components/ErrorBoundary';
import './styles/global.css';

dayjs.locale('zh-cn'); // DatePicker/RangePicker 中文必需，与 ConfigProvider 缺一不可

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#2f7d5c',
          colorInfo: '#2f7d5c',
          colorLink: '#2f7d5c',
          colorText: '#153a2a',
          colorTextSecondary: '#6b8577',
          colorBorder: '#d9e8dc',
          colorBorderSecondary: '#e5efe7',
          colorBgContainer: 'rgba(255,255,255,0.78)',
          colorBgLayout: 'transparent',
          borderRadius: 12,
          borderRadiusLG: 18,
          fontSize: 13,
          fontFamily:
            "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', -apple-system, 'Segoe UI', sans-serif",
          controlHeight: 34,
        },
        components: {
          Table: { cellPaddingBlockSM: 5, cellPaddingInlineSM: 8, headerBg: 'rgba(232,243,234,0.78)' },
          Form: { itemMarginBottom: 12 },
          Button: { fontWeight: 500 },
        },
      }}
    >
      <AntdApp>
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </AntdApp>
    </ConfigProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
