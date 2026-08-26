import { Card, List, Space, Tag, Typography } from 'antd';
import { FileSearchOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api/client';
import type { PatientCaseItem } from '../types';
import StatusTag from './StatusTag';

const { Text } = Typography;

interface PatientCasesResp {
  patient: { id: number; name: string };
  cases: PatientCaseItem[];
}

/** 病例详情侧栏:该患者既往送检与报告,便于历史对比 */
export default function PatientHistoryCard({ patientId, currentCaseId }: { patientId: number; currentCaseId: number }) {
  const [data, setData] = useState<PatientCaseItem[] | null>(null);

  useEffect(() => {
    get<PatientCasesResp>(`/patients/${patientId}`).then((r) => setData(r.cases)).catch(() => setData([]));
  }, [patientId]);

  const others = (data ?? []).filter((c) => c.id !== currentCaseId);

  return (
    <Card
      title={
        <Space size={6}>
          <FileSearchOutlined />
          <span>该患者历史报告</span>
        </Space>
      }
      styles={{ body: { paddingTop: 8 } }}
    >
      {data === null ? (
        <Text type="secondary">加载中…</Text>
      ) : others.length === 0 ? (
        <Text type="secondary">该患者无其他送检记录。</Text>
      ) : (
        <List
          size="small"
          dataSource={others}
          renderItem={(c) => (
            <List.Item style={{ padding: '6px 0' }}>
              <div style={{ width: '100%' }}>
                <Space size={6}>
                  <Link to={`/cases/${c.id}`} style={{ fontFamily: 'Consolas, monospace' }}>{c.pathology_no}</Link>
                  <StatusTag status={c.status} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{c.received_at?.slice(0, 10)}</Text>
                </Space>
                <div style={{ fontSize: 12, marginTop: 2 }}>
                  {c.diagnosis ? <Text type="secondary">{c.diagnosis.slice(0, 60)}{c.diagnosis.length > 60 ? '…' : ''}</Text> : <Tag>未出诊断</Tag>}
                </div>
              </div>
            </List.Item>
          )}
        />
      )}
    </Card>
  );
}
