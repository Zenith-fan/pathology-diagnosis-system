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
        token: { fontSize: 13 },
        components: {
          Table: { cellPaddingBlockSM: 4, cellPaddingInlineSM: 8 },
          Form: { itemMarginBottom: 12 },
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
