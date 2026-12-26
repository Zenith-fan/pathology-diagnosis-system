import { Alert, Button, Card, Checkbox, Descriptions, Input, Modal, Skeleton, Space, Tag, Timeline, Typography, Popconfirm } from 'antd';
import { ExperimentOutlined, PrinterOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fetchCaseDetail, saveReport, transition, deleteCase } from '../../api/cases';
import ReportForm, { type ReportFormValue } from '../../components/ReportForm';
import AiImageDiagnosisPanel from '../../components/AiImageDiagnosisPanel';
import ReportDeliveryPanel from '../../components/ReportDeliveryPanel';
import CaseExtrasPanel from '../../components/CaseExtrasPanel';
import ReportVersionsDrawer from '../../components/ReportVersionsDrawer';
import PatientHistoryCard from '../../components/PatientHistoryCard';
import StatusTag from '../../components/StatusTag';
import { toast } from '../../components/MessageBridge';
import { useAuth } from '../../stores/auth';
import { ACTION_DANGER, ACTION_LABEL, EVENT_COLOR, EVENT_LABEL, ageText, allowedActions, canEditReport } from '../../constants';
import type { CaseDetail } from '../../types';

const { Text } = Typography;

function reportToForm(detail: CaseDetail): ReportFormValue {
  const r = detail.report;
  return {
    grossDescription: r.gross_description,
    microscopicDescription: r.microscopic_description,
    diagnosis: r.diagnosis,
    remarks: r.remarks,
    diagnosisCategory: r.diagnosis_category,
    grossImages: r.gross_images ?? [],
    microImages: r.micro_images ?? [],
  };
}

export default function CaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [formValue, setFormValue] = useState<ReportFormValue | null>(null);
  const [acting, setActing] = useState(false);
  const [remarkModal, setRemarkModal] = useState<{ action: 'reject' | 'void'; title: string } | null>(null);
  const [remark, setRemark] = useState('');
  // 删除病例(仅管理员):输入病理号确认,防误触的高危二次校验
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmNo, setDeleteConfirmNo] = useState('');
  const [deleteRemark, setDeleteRemark] = useState('');
  const [deleting, setDeleting] = useState(false);
  // AI 诊断草稿追踪:填入时高亮警示;人工修改后自动解除;提交初诊必须勾选核实
  const [aiDiagText, setAiDiagText] = useState<string | null>(null);
  const [diagVerified, setDiagVerified] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    fetchCaseDetail(id).then((d) => {
      setDetail(d);
      setFormValue(reportToForm(d));
    });
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!detail || !formValue || !user) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 8 }} />
      </Card>
    );
  }

  const c = detail.caseRow;
  const editable = canEditReport(c.status, user.role);
  const actions = allowedActions(c.status, user.role);
  const reportPayload = () => ({
    grossDescription: formValue.grossDescription,
    microscopicDescription: formValue.microscopicDescription,
    diagnosis: formValue.diagnosis,
    remarks: formValue.remarks,
    diagnosisCategory: formValue.diagnosisCategory,
    grossImages: formValue.grossImages,
    microImages: formValue.microImages,
  });

  const apply = (next: CaseDetail) => {
    setDetail(next);
    setFormValue(reportToForm(next));
    setAiDiagText(null); // 服务端返回(保存/流转)后以人工确认内容为准
    setDiagVerified(false);
  };

  const updateFormValue = (v: ReportFormValue) => {
    const diagnosisChanged = v.diagnosis !== formValue.diagnosis;
    setFormValue(v);
    if (diagnosisChanged) {
      setDiagVerified(false);
      if (aiDiagText != null && v.diagnosis !== aiDiagText) setAiDiagText(null); // 人工修改诊断 → 解除 AI 标记
    }
  };

  const doAction = async (action: string, options: { remark?: string } = {}, withReport = false) => {
    setActing(true);
    try {
      const next = await transition(c.id, action, {
        ...options,
        ...(withReport ? { report: reportPayload() } : {}),
      });
      apply(next);
      toast().success(`${ACTION_LABEL[action as keyof typeof ACTION_LABEL]}成功，当前状态：${next.caseRow.status}`);
      return true;
    } catch {
      return false;
    } finally {
      setActing(false);
    }
  };

  const handleSubmitDiagnosis = async () => {
    if (!formValue.diagnosis.trim()) {
      toast().error('提交初诊前必须填写病理诊断');
      return;
    }
    if (!formValue.diagnosisCategory) {
      toast().error('提交初诊前必须选择诊断分类');
      return;
    }
    if (!diagVerified) {
      toast().warning('请先勾选"我已核实诊断内容"再提交初诊');
      return;
    }
    await doAction('submit-diagnosis', {}, true);
  };

  const handleSaveDraft = async () => {
    setActing(true);
    try {
      const next = await saveReport(c.id, reportPayload());
      apply(next);
      toast().success('报告草稿已保存');
    } catch {
      // 统一错误提示
    } finally {
      setActing(false);
    }
  };

  const actionButtons: React.ReactNode[] = [];
  if (editable) {
    actionButtons.push(
      <Button key="draft" className="act-btn-lg" onClick={handleSaveDraft} loading={acting}>
        保存草稿
      </Button>,
    );
  }
  const sampleAction = actions.find((a) => a.action === 'sample');
  if (sampleAction) {
    actionButtons.push(
      <Popconfirm key="sample" title="确认完成取材？" onConfirm={() => doAction('sample')}>
        <Button type="primary" className="act-btn-lg" loading={acting}>
          {ACTION_LABEL.sample}
        </Button>
      </Popconfirm>,
    );
  }
  const prepareAction = actions.find((a) => a.action === 'prepare');
  if (prepareAction) {
    actionButtons.push(
      <Popconfirm key="prepare" title="确认完成制片？" onConfirm={() => doAction('prepare')}>
        <Button type="primary" className="act-btn-lg" loading={acting}>
          {ACTION_LABEL.prepare}
        </Button>
      </Popconfirm>,
    );
  }
  const submitAction = actions.find((a) => a.action === 'submit-diagnosis');
  if (submitAction) {
    actionButtons.push(
      <Button key="submit" type="primary" loading={acting} onClick={handleSubmitDiagnosis} className="act-btn-lg">
        {ACTION_LABEL['submit-diagnosis']}
      </Button>,
    );
  }
  const approveAction = actions.find((a) => a.action === 'approve');
  if (approveAction) {
    actionButtons.push(
      <Popconfirm key="approve" title="确认审核签发？签发后报告即可打印。" onConfirm={() => doAction('approve', {}, true)}>
        <Button type="primary" className="act-btn-lg" loading={acting}>
          {ACTION_LABEL.approve}
        </Button>
      </Popconfirm>,
    );
  }
  const rejectAction = actions.find((a) => a.action === 'reject');
  if (rejectAction) {
    actionButtons.push(
      <Button key="reject" danger className="act-btn-lg" loading={acting} onClick={() => { setRemarkModal({ action: 'reject', title: '退回初检' }); setRemark(''); }}>
        {ACTION_LABEL.reject}
      </Button>,
    );
  }
  const voidAction = actions.find((a) => a.action === 'void');
  if (voidAction) {
    actionButtons.push(
      <Button key="void" danger className="act-btn-lg" loading={acting} onClick={() => { setRemarkModal({ action: 'void', title: '作废' }); setRemark(''); }}>
        {ACTION_LABEL.void}
      </Button>,
    );
  }
  if (c.status === '已签发') {
    actionButtons.push(
      <Button key="print" type="primary" className="act-btn-lg" icon={<PrinterOutlined />} onClick={() => navigate(`/print/${c.id}`)}>
        打印报告单
      </Button>,
    );
  }
  // 管理员可在任意状态物理删除病例(高危,弹窗要求输入病理号确认)
  if (user.role === '管理员') {
    actionButtons.push(
      <Button
        key="delete"
        danger
        className="act-btn-lg"
        onClick={() => {
          setDeleteConfirmNo('');
          setDeleteRemark('');
          setDeleteOpen(true);
        }}
      >
        删除病例
      </Button>,
    );
  }

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteCase(c.id, deleteRemark.trim() || undefined);
      toast().success(`病例 ${c.pathology_no} 已删除`);
      navigate('/cases');
    } catch {
      // 统一错误提示
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <div className="detail-crumb">
        <Link to="/cases">病例档案</Link>
        <span>/</span>
        <span>{c.pathology_no}</span>
      </div>
      <Card
        title={
          <Space size={12}>
            <span style={{ fontFamily: 'Consolas, monospace' }}>{c.pathology_no}</span>
            <StatusTag status={c.status} />
            <Text type="secondary" style={{ fontWeight: 400 }}>
              {c.patient_name} · {c.specimen_type}
            </Text>
          </Space>
        }
        extra={
          <Space>
            <Button icon={<ExperimentOutlined />} onClick={() => navigate(`/diagnosis?caseId=${c.id}`)}>
              AI 图像诊断
            </Button>
            <Button onClick={() => setVersionsOpen(true)}>历史版本</Button>
            <Button
              onClick={() => {
                // 返回标本管理时恢复上次的分页/筛选
                const q = sessionStorage.getItem('casesLastQuery');
                navigate(`/cases${q || ''}`);
              }}
            >
              返回列表
            </Button>
          </Space>
        }
        styles={{ body: { paddingTop: 12 } }}
      >
        <Descriptions
          size="small"
          bordered
          column={{ xs: 1, sm: 2, md: 3 }}
          items={[
            { key: 'name', label: '姓名', children: <Link to="/patients">{c.patient_name}</Link> },
            { key: 'gender', label: '性别', children: c.patient_gender },
            { key: 'age', label: '年龄', children: ageText(c.patient_age, c.patient_age_unit) },
            { key: 'visit', label: '就诊类型', children: `${c.visit_type} · ${c.visit_no}` },
            { key: 'dept', label: '送检科室', children: c.department },
            { key: 'doctor', label: '送检医生', children: c.submitting_doctor },
            { key: 'type', label: '标本类型', children: <Tag>{c.specimen_type}</Tag> },
            { key: 'site', label: '取材部位', children: c.body_site },
            { key: 'count', label: '标本数量', children: `${c.specimen_count} 份` },
            { key: 'clinical', label: '临床诊断', children: c.clinical_diagnosis || '-' },
            { key: 'received', label: '接收时间', children: c.received_at },
            { key: 'updated', label: '最近更新', children: c.updated_at },
          ]}
        />
      </Card>

      <Card
        title="病理报告"
        style={{ marginTop: 12 }}
        styles={{ body: { paddingTop: 12 } }}
        extra={
          c.status === '已签发' ? (
            <Space size={4} style={{ fontSize: 12 }}>
              <Text type="secondary">初检：</Text>
              <Text>{detail.report.preliminary_by_name || '-'}</Text>
              <Text type="secondary">审核：</Text>
              <Text>{detail.report.reviewed_by_name || '-'}</Text>
              <Text type="secondary">签发时间：</Text>
              <Text>{detail.report.issued_at || '-'}</Text>
            </Space>
          ) : editable ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              可编辑
            </Text>
          ) : null
        }
      >
        {aiDiagText != null && (
          <Alert
            type="warning"
            showIcon
            message="AI 草稿,请核实"
            description="病理诊断当前为 AI 生成内容,仅作参考——请医师逐字核实与修改后再提交。人工修改后此提示自动消失。"
            style={{ marginBottom: 12 }}
          />
        )}
        <ReportForm
          value={formValue}
          onChange={updateFormValue}
          readOnly={!editable}
          caseId={c.id}
          onAiDiagnosisApplied={(text) => {
            setAiDiagText(text);
            setDiagVerified(false); // 新的 AI 草稿需重新核实
          }}
          onAutoDraftApplied={(source, diagnosis) => {
            setDiagVerified(false);
            setAiDiagText(source === 'ai' ? diagnosis : null);
          }}
        />
        <div style={{ marginTop: 12, borderTop: '1px solid #f0f0f0', paddingTop: 12 }}>
          {actionButtons.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {submitAction && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Checkbox
                    checked={diagVerified}
                    onChange={(e) => setDiagVerified(e.target.checked)}
                    style={{ fontWeight: diagVerified ? 400 : 600 }}
                  >
                    我已核实诊断内容{aiDiagText != null ? '（含 AI 生成部分）' : ''}
                  </Checkbox>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                {actionButtons}
              </div>
            </div>
          ) : (
            <Text type="secondary">
              {c.status === '已作废'
                ? '该病例已作废，不可操作。'
                : c.status === '已签发'
                  ? '报告已签发。'
                  : `当前状态（${c.status}）下您（${user.role}）暂无可执行操作。`}
            </Text>
          )}
        </div>
      </Card>

      <div style={{ marginTop: 12 }}>
        <ReportDeliveryPanel
          caseId={c.id}
          caseStatus={c.status}
          reportIssuedAt={detail.report.issued_at}
        />
      </div>

      <div style={{ marginTop: 12 }}>
        <AiImageDiagnosisPanel
          caseId={c.id}
          caseStatus={c.status}
          bodySite={c.body_site}
          specimenType={c.specimen_type}
        />
      </div>

      <div style={{ marginTop: 12 }}>
        <CaseExtrasPanel caseId={c.id} editable={user.role === '技师' || user.role === '管理员'} showIhc={c.specimen_type === '免疫组化'} />
      </div>

      <ReportVersionsDrawer
        caseId={c.id}
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        onRollback={(snapshot) => {
          if (!editable) {
            toast().warning('当前状态无编辑权限,无法回滚');
            return;
          }
          setFormValue({
            ...formValue,
            grossDescription: snapshot.gross_description,
            microscopicDescription: snapshot.microscopic_description,
            diagnosis: snapshot.diagnosis,
            remarks: snapshot.remarks,
            diagnosisCategory: snapshot.diagnosis_category,
          });
          setAiDiagText(null);
          setDiagVerified(false);
          toast().success('已回填历史版本内容,确认后请点击「保存草稿」生效');
        }}
      />

      <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)', gap: 12, alignItems: 'start' }}>
        <div>
          <Card title="流转记录" styles={{ body: { paddingTop: 12 } }}>
            <Timeline
              mode="left"
              items={detail.events.map((e) => ({
                key: e.id,
                label: <Text type="secondary" style={{ fontSize: 12 }}>{e.created_at}</Text>,
                color: EVENT_COLOR[e.action] ?? 'blue',
                children: (
                  <>
                    <Text strong>{EVENT_LABEL[e.action] ?? e.action}</Text>
                    <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                      {e.operator_name}（{e.operator_role}）
                      {e.from_status ? ` · ${e.from_status} → ${e.to_status}` : ''}
                    </Text>
                    {e.remark && (
                      <div style={{ fontSize: 12, color: ACTION_DANGER.includes(e.action as never) ? '#cf1322' : '#666' }}>
                        原因：{e.remark}
                      </div>
                    )}
                  </>
                ),
              }))}
            />
          </Card>
        </div>
        <PatientHistoryCard patientId={c.patient_id} currentCaseId={c.id} />
      </div>

      <Modal
        title={`${remarkModal?.title ?? ''} · ${c.pathology_no}`}
        open={!!remarkModal}
        onOk={async () => {
          if (!remarkModal) return;
          if (!remark.trim()) {
            toast().warning(remarkModal.action === 'void' ? '作废必须填写原因' : '退回必须填写原因');
            return;
          }
          const okDone = await doAction(remarkModal.action, { remark: remark.trim() });
          if (okDone) setRemarkModal(null);
        }}
        onCancel={() => setRemarkModal(null)}
        okText="确认"
        okButtonProps={{ danger: true }}
        destroyOnHidden
      >
        <div style={{ marginBottom: 8, color: '#888', fontSize: 12 }}>
          {remarkModal?.action === 'reject' ? '退回后将回到"待初诊"，请填写退回原因（初检医师可见）：' : '作废后不可恢复，请填写作废原因：'}
        </div>
        <Input.TextArea rows={3} value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={200} showCount />
      </Modal>

      <Modal
        title={`删除病例 · ${c.pathology_no}`}
        open={deleteOpen}
        onOk={handleDelete}
        onCancel={() => setDeleteOpen(false)}
        okText="永久删除"
        cancelText="取消"
        okButtonProps={{ danger: true, disabled: deleteConfirmNo.trim() !== c.pathology_no, loading: deleting }}
        destroyOnHidden
      >
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message="此操作不可恢复"
          description="将永久删除该病例的报告、流转记录、标本/免疫组化数据、历史版本与全部报告图片；患者档案保留。请改用「作废」保留可追溯记录，仅在确需清除数据时使用删除。"
        />
        <div style={{ marginBottom: 8, color: '#888', fontSize: 12 }}>
          请输入完整病理号 <Text code style={{ fontSize: 13 }}>{c.pathology_no}</Text> 以确认：
        </div>
        <Input
          value={deleteConfirmNo}
          onChange={(e) => setDeleteConfirmNo(e.target.value)}
          placeholder={c.pathology_no}
          style={{ marginBottom: 12 }}
        />
        <div style={{ marginBottom: 8, color: '#888', fontSize: 12 }}>删除原因（可选，将记入系统日志）：</div>
        <Input.TextArea rows={2} value={deleteRemark} onChange={(e) => setDeleteRemark(e.target.value)} maxLength={200} showCount />
      </Modal>
    </div>
  );
}
