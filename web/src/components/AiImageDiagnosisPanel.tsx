import {
  Alert,
  Button,
  Card,
  Descriptions,
  Image,
  Input,
  List,
  Modal,
  Progress,
  Radio,
  Space,
  Spin,
  Tag,
  Typography,
  Upload,
} from 'antd';
import { ExperimentOutlined, InboxOutlined, ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import {
  getAiImageStatus,
  listAiImageResults,
  reviewAiImageResult,
  runAiImageInference,
} from '../api/aiImage';
import { toast } from './MessageBridge';
import { AI_IMAGE_MODEL_SCOPE, isBreastHistologyCase } from '../constants';
import { useAuth } from '../stores/auth';
import { compressImage } from '../utils/image';
import type { AiImageResult, AiImageReviewStatus, AiImageStatus, Status } from '../types';

const { Text } = Typography;

const REVIEW_META: Record<AiImageReviewStatus, { color: string; text: string }> = {
  pending: { color: 'gold', text: '待复核' },
  accepted: { color: 'green', text: '已采纳' },
  rejected: { color: 'red', text: '未采纳' },
};

const labelColor = (label: AiImageResult['primary_label']): string => (label === 'malignant' ? 'red' : 'green');

/** 单条 AI 结果的完整展示（最新结果与历史详情弹窗共用） */
function ResultBody({ r }: { r: AiImageResult }) {
  return (
    <div>
      <Space align="center" size={12} wrap style={{ marginBottom: 12 }}>
        <Tag color={labelColor(r.primary_label)} style={{ fontSize: 16, padding: '2px 12px', margin: 0 }}>
          {r.primary_display}
        </Tag>
        <span style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.1 }}>{(r.confidence * 100).toFixed(1)}%</span>
        <Text type="secondary">模型置信度</Text>
        <Tag color={REVIEW_META[r.review_status].color}>{REVIEW_META[r.review_status].text}</Tag>
      </Space>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
        {r.scores.map((s) => (
          <div key={s.label}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
              <Text>
                {s.display}（{s.label}）
              </Text>
              <Text strong>{(s.probability * 100).toFixed(1)}%</Text>
            </div>
            <Progress
              percent={Number((s.probability * 100).toFixed(1))}
              showInfo={false}
              strokeColor={s.label === 'malignant' ? '#ff4d4f' : '#52c41a'}
              size="small"
            />
          </div>
        ))}
      </div>

      <Descriptions
        size="small"
        bordered
        column={{ xs: 1, sm: 1, md: 2 }}
        items={[
          { key: 'model', label: '模型', children: `${r.model.name} · ${r.model.version}` },
          { key: 'backend', label: '推理后端', children: <Tag color={r.model.backend === 'mock' ? 'orange' : 'blue'}>{r.model.backend}</Tag> },
          { key: 'latency', label: '推理耗时', children: r.latency_ms != null ? `${r.latency_ms} ms` : '-' },
          { key: 'time', label: '分析时间', children: r.created_at },
          { key: 'operator', label: '操作人', children: r.operator_name },
          {
            key: 'review',
            label: '复核',
            children: r.reviewed_by_name ? `${r.reviewed_by_name} · ${r.reviewed_at}` : '未复核',
          },
          {
            key: 'request',
            label: 'request_id',
            children: (
              <Text code copyable={{ text: r.request_id }} style={{ fontSize: 12 }}>
                {r.request_id}
              </Text>
            ),
          },
          {
            key: 'inference',
            label: 'inference_id',
            children: (
              <Text code copyable={{ text: r.inference_id }} style={{ fontSize: 12 }}>
                {r.inference_id}
              </Text>
            ),
          },
          ...(r.review_remark
            ? [{ key: 'reviewRemark', label: '复核意见', children: r.review_remark, span: 2 }]
            : []),
        ]}
      />

      {r.warnings.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 12 }}
          message="模型提示"
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {r.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          }
        />
      )}
      <div style={{ marginTop: 8 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {r.disclaimer}
        </Text>
      </div>
    </div>
  );
}

interface Props {
  caseId: number;
  caseStatus: Status;
  bodySite: string;
  specimenType: string;
}

/**
 * 病例详情页的「AI 图像辅助诊断」：
 * 上传单张 JPEG/PNG → 后端调用 model-service /api/v1/inference → 展示良恶性概率、
 * 模型来源、警告与免责声明，并将结果入库、由医师复核留痕。
 */
export default function AiImageDiagnosisPanel({ caseId, caseStatus, bodySite, specimenType }: Props) {
  const { user } = useAuth();
  const [status, setStatus] = useState<AiImageStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [results, setResults] = useState<AiImageResult[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [image, setImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [running, setRunning] = useState(false);
  const [latest, setLatest] = useState<AiImageResult | null>(null);
  const [detail, setDetail] = useState<AiImageResult | null>(null);
  const [reviewTarget, setReviewTarget] = useState<AiImageResult | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'accepted' | 'rejected'>('accepted');
  const [reviewRemark, setReviewRemark] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const inScope = isBreastHistologyCase(bodySite, specimenType);
  const canUse =
    !!user && ['初检医师', '审核医师', '管理员'].includes(user.role) && !['已作废', '已签发'].includes(caseStatus);
  const canRun = canUse && inScope;

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      setStatus(await getAiImageStatus());
    } catch {
      setStatus(null);
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadResults = useCallback(async () => {
    setListLoading(true);
    try {
      const { list } = await listAiImageResults(caseId);
      setResults(list);
    } catch {
      setResults([]);
    } finally {
      setListLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void loadStatus();
    void loadResults();
  }, [loadStatus, loadResults]);

  useEffect(() => {
    // 切换病例或适用范围变化时清空本地选图与本次结果
    setImage(null);
    setFileName('');
    setLatest(null);
    setDetail(null);
  }, [caseId, inScope]);

  const handleFile = async (file: File): Promise<boolean> => {
    if (!inScope) {
      toast().warning(`当前模型仅适用于${AI_IMAGE_MODEL_SCOPE}，该病例不在适用范围内`);
      return false;
    }
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      toast().error('仅支持 JPEG / PNG 图像');
      return false;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast().error('原图不能超过 20 MB');
      return false;
    }
    try {
      const dataUrl = await compressImage(file, 1280, 0.86);
      if (dataUrl.length > 700_000) {
        toast().error('图片压缩后仍超过限制，请选择更小的图片');
        return false;
      }
      setImage(dataUrl);
      setFileName(file.name);
      setLatest(null);
    } catch {
      toast().error('图片读取失败，请重试');
    }
    return false; // 不进入 Upload 自带上传队列
  };

  const run = async () => {
    if (!image || running || !canRun) return;
    setRunning(true);
    try {
      const r = await runAiImageInference(caseId, image);
      setLatest(r);
      setResults((prev) => [r, ...prev]);
      setImage(null);
      setFileName('');
      toast().success('AI 图像分析完成，结果仅供医师参考');
      void loadStatus();
    } catch {
      void loadStatus();
    } finally {
      setRunning(false);
    }
  };

  const openReview = (r: AiImageResult) => {
    setReviewTarget(r);
    setReviewStatus(r.review_status === 'rejected' ? 'rejected' : 'accepted');
    setReviewRemark(r.review_remark ?? '');
  };

  const submitReview = async () => {
    if (!reviewTarget) return;
    if (reviewStatus === 'rejected' && reviewRemark.trim().length < 2) {
      toast().warning('标记为不采纳时请填写原因');
      return;
    }
    setReviewing(true);
    try {
      const updated = await reviewAiImageResult(reviewTarget.id, reviewStatus, reviewRemark.trim());
      setResults((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (latest?.id === updated.id) setLatest(updated);
      if (detail?.id === updated.id) setDetail(updated);
      setReviewTarget(null);
      toast().success('复核意见已保存');
    } catch {
      // 统一错误提示
    } finally {
      setReviewing(false);
    }
  };

  const statusTag = statusLoading ? (
    <Tag icon={<Spin size="small" />}>检测中</Tag>
  ) : !status ? (
    <Tag color="default">状态未知</Tag>
  ) : status.ready ? (
    <Tag color="green">服务就绪 · {status.backend}</Tag>
  ) : status.reachable ? (
    <Tag color="orange">服务未就绪</Tag>
  ) : (
    <Tag color="red">服务不可达</Tag>
  );

  return (
    <Card
      title={
        <Space size={8} wrap>
          <ExperimentOutlined />
          <span>AI 图像辅助诊断</span>
          <Tag color="green">{AI_IMAGE_MODEL_SCOPE}</Tag>
        </Space>
      }
      extra={
        <Space size={8}>
          {statusTag}
          <Button size="small" icon={<ReloadOutlined />} loading={statusLoading} onClick={() => void loadStatus()}>
            刷新状态
          </Button>
        </Space>
      }
      styles={{ body: { paddingTop: 12 } }}
    >
      <Alert
        type="warning"
        showIcon
        message="AI 结果仅供辅助，必须由病理医师复核"
        description={
          <span>
            {status?.model
              ? `当前模型：${status.model.name}（${status.model.version}，后端 ${status.model.backend}）。`
              : ''}
            结果不构成诊断结论，不能替代病理医师判断；采纳与否需在报告中由医师确认。
          </span>
        }
        style={{ marginBottom: 12 }}
      />

      {!statusLoading && status && !status.ready && (
        <Alert
          type={status.reachable ? 'info' : 'error'}
          showIcon
          style={{ marginBottom: 12 }}
          message={status.reachable ? 'AI 图像服务未就绪' : 'AI 图像服务不可达'}
          description={
            status.reason === 'MODEL_TASK_MISMATCH'
              ? '模型服务返回的任务类型与当前适用范围不匹配，请联系管理员部署 breast_histology_binary 模型。'
              : status.reachable
                ? `当前状态：${status.reason ?? '未知'}。请等待模型加载完成后刷新状态。`
                : '请先启动 model-service（mock 模式即可联调），并检查服务端 MODEL_SERVICE_BASE_URL / MODEL_SERVICE_API_KEY 配置。'
          }
        />
      )}

      {!inScope && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="当前病例不在 AI 模型适用范围内"
          description={`本模型仅适用于${AI_IMAGE_MODEL_SCOPE}（乳腺 + 常规石蜡/冰冻切片）。细胞学、免疫组化及结肠、甲状腺等病例不可发起分析，历史结果仍可查看。`}
        />
      )}

      {!canUse && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={
            caseStatus === '已作废'
              ? '已作废病例不可发起 AI 图像分析'
              : caseStatus === '已签发'
                ? '报告已签发的病例不可再发起 AI 图像分析'
                : '当前角色不可发起 AI 图像分析'
          }
          description="仅初检医师、审核医师与管理员可对未签发、未作废的病例发起分析；历史结果仍可查看。"
        />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(260px, 32%)', gap: 16, alignItems: 'start' }}>
        <Upload.Dragger
          accept="image/png,image/jpeg"
          maxCount={1}
          showUploadList={false}
          multiple={false}
          disabled={!canRun || running}
          beforeUpload={handleFile}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">点击或拖拽病理图像到此区域</p>
          <p className="ant-upload-hint">
            仅支持乳腺 H&E 切片图像（JPEG / PNG），建议使用高倍镜下的代表性视野；文字截图、照片等非病理图片会被自动拦截。上传前自动压缩至最长边 1280px。请勿上传含患者身份信息的图片。
          </p>
        </Upload.Dragger>

        <div>
          {image ? (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
              <Image src={image} width={120} height={90} style={{ objectFit: 'cover', borderRadius: 6 }} />
              <div style={{ minWidth: 0 }}>
                <Text ellipsis style={{ maxWidth: 180, display: 'block' }} title={fileName}>
                  {fileName}
                </Text>
                <Button size="small" style={{ marginTop: 6 }} disabled={running} onClick={() => { setImage(null); setFileName(''); }}>
                  移除
                </Button>
              </div>
            </div>
          ) : (
            <div
              style={{
                height: 90,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#999',
                border: '1px dashed #d9d9d9',
                borderRadius: 6,
                marginBottom: 12,
                fontSize: 12,
              }}
            >
              尚未选择图像
            </div>
          )}
          <Button
            type="primary"
            block
            icon={<ExperimentOutlined />}
            loading={running}
            disabled={!image || !canRun || !status?.ready}
            onClick={() => void run()}
          >
            开始 AI 分析
          </Button>
          <div style={{ marginTop: 8, fontSize: 12, color: '#999' }}>
            {status?.input
              ? `输入限制：${status.input.content_types.join(' / ')}，单边 ≥ ${status.input.min_dimension}px`
              : '分析结果由模型服务返回并自动入库'}
          </div>
        </div>
      </div>

      {latest && (
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #f0f0f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text strong>本次分析结果</Text>
            {canUse && (
              <Button size="small" onClick={() => openReview(latest)}>
                复核
              </Button>
            )}
          </div>
          <ResultBody r={latest} />
        </div>
      )}

      <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #f0f0f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <Text strong>历史分析记录</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            共 {results.length} 条
          </Text>
        </div>
        <List
          loading={listLoading}
          dataSource={results}
          locale={{ emptyText: '暂无 AI 分析记录' }}
          pagination={results.length > 5 ? { pageSize: 5, size: 'small' } : false}
          renderItem={(r) => (
            <List.Item
              actions={[
                <Button key="view" type="link" size="small" onClick={() => setDetail(r)}>
                  查看
                </Button>,
                ...(canUse
                  ? [
                      <Button key="review" type="link" size="small" onClick={() => openReview(r)}>
                        复核
                      </Button>,
                    ]
                  : []),
              ]}
            >
              <List.Item.Meta
                avatar={
                  <Image
                    src={r.image_path}
                    width={56}
                    height={56}
                    preview={false}
                    style={{ objectFit: 'cover', borderRadius: 4 }}
                  />
                }
                title={
                  <Space size={8} wrap>
                    <Tag color={labelColor(r.primary_label)}>{r.primary_display}</Tag>
                    <Text strong>{(r.confidence * 100).toFixed(1)}%</Text>
                    <Tag color={REVIEW_META[r.review_status].color}>{REVIEW_META[r.review_status].text}</Tag>
                  </Space>
                }
                description={
                  <Space size={8} wrap style={{ fontSize: 12 }}>
                    <Text type="secondary">{r.created_at}</Text>
                    <Text type="secondary">· {r.operator_name}</Text>
                    <Text type="secondary">· {r.model.backend}</Text>
                    {r.reviewed_by_name && <Text type="secondary">· 复核：{r.reviewed_by_name}</Text>}
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      </div>

      <Modal
        open={!!detail}
        title="AI 分析结果详情"
        footer={null}
        width={720}
        onCancel={() => setDetail(null)}
        destroyOnHidden
      >
        {detail && (
          <>
            <Image src={detail.image_path} style={{ maxHeight: 220, objectFit: 'contain', marginBottom: 12 }} />
            <ResultBody r={detail} />
          </>
        )}
      </Modal>

      <Modal
        open={!!reviewTarget}
        title="复核 AI 分析结果"
        onOk={() => void submitReview()}
        onCancel={() => setReviewTarget(null)}
        okText="保存复核意见"
        cancelText="取消"
        confirmLoading={reviewing}
        destroyOnHidden
      >
        <div style={{ marginBottom: 12, color: '#888', fontSize: 12 }}>
          {reviewTarget
            ? `模型结果：${reviewTarget.primary_display}（置信度 ${(reviewTarget.confidence * 100).toFixed(1)}%）`
            : ''}
        </div>
        <Radio.Group
          value={reviewStatus}
          onChange={(e) => setReviewStatus(e.target.value as 'accepted' | 'rejected')}
          style={{ marginBottom: 12 }}
        >
          <Radio.Button value="accepted">采纳为参考</Radio.Button>
          <Radio.Button value="rejected">不采纳</Radio.Button>
        </Radio.Group>
        <Input.TextArea
          rows={3}
          value={reviewRemark}
          onChange={(e) => setReviewRemark(e.target.value)}
          maxLength={200}
          showCount
          placeholder={reviewStatus === 'rejected' ? '请填写不采纳原因（必填）' : '复核意见（选填）'}
        />
      </Modal>
    </Card>
  );
}
