import { Button, Card, Descriptions, Drawer, Space, Tag, Typography } from 'antd';
import { HistoryOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { fetchReportVersions, type ReportVersion } from '../api/cases';
import DiagnosisCategoryTag from './DiagnosisCategoryTag';

const { Text, Paragraph } = Typography;

/**
 * 报告历史版本抽屉:每次保存的快照可查看与回滚。
 * 回滚 = 用旧快照内容走正常的保存接口(仍受当前状态权限约束)。
 */
export default function ReportVersionsDrawer({
  caseId,
  open,
  onClose,
  onRollback,
}: {
  caseId: number;
  open: boolean;
  onClose: () => void;
  /** 用快照内容回填编辑表单(由父组件决定如何提交) */
  onRollback: (snapshot: ReportVersion['snapshot']) => void;
}) {
  const [list, setList] = useState<ReportVersion[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchReportVersions(caseId)
      .then((r) => setList(r.list))
      .finally(() => setLoading(false));
  }, [caseId, open]);

  return (
    <Drawer title={<Space><HistoryOutlined />报告历史版本</Space>} placement="right" width={520} open={open} onClose={onClose}>
      {loading ? (
        <Text type="secondary">加载中…</Text>
      ) : list.length === 0 ? (
        <Text type="secondary">暂无历史版本(每次保存草稿/提交修改时会自动记录快照)。</Text>
      ) : (
        list.map((v, i) => (
          <Card
            key={v.id}
            size="small"
            title={
              <Space>
                <Text strong>#{list.length - i}</Text>
                <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                  {v.created_at} · {v.operator_name}
                </Text>
              </Space>
            }
            extra={
              <Button
                size="small"
                onClick={() => {
                  onRollback(v.snapshot);
                  onClose();
                }}
              >
                回滚到此版
              </Button>
            }
            style={{ marginBottom: 10 }}
          >
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: 'diagnosis',
                  label: '诊断',
                  children: (
                    <Space size={6} wrap>
                      {v.snapshot.diagnosis_category && <DiagnosisCategoryTag category={v.snapshot.diagnosis_category} />}
                      <Text strong style={{ whiteSpace: 'pre-wrap' }}>{v.snapshot.diagnosis || '(空)'}</Text>
                    </Space>
                  ),
                },
                { key: 'gross', label: '肉眼', children: <Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', fontSize: 12 }}>{v.snapshot.gross_description || '(空)'}</Paragraph> },
                { key: 'micro', label: '镜下', children: <Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', fontSize: 12 }}>{v.snapshot.microscopic_description || '(空)'}</Paragraph> },
                ...(v.snapshot.remarks ? [{ key: 'remarks', label: '备注', children: <Tag>{v.snapshot.remarks}</Tag> }] : []),
              ]}
            />
          </Card>
        ))
      )}
    </Drawer>
  );
}
