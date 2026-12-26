import { Button, Result, Skeleton, Space, Spin } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, PrinterOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchCaseDetail } from '../../api/cases';
import { ageText } from '../../constants';
import type { CaseDetail } from '../../types';
import './print.css';

export default function PrintPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<CaseDetail | null>(null);

  useEffect(() => {
    if (!id) return;
    fetchCaseDetail(id).then(setDetail);
  }, [id]);

  if (!detail) {
    return (
      <div className="print-page">
        <Spin>
          <div style={{ width: 400, padding: 60 }}>
            <Skeleton active paragraph={{ rows: 8 }} />
          </div>
        </Spin>
      </div>
    );
  }

  const c = detail.caseRow;
  const r = detail.report;
  const signed = c.status === '已签发';
  const issuedDate = r.issued_at ? r.issued_at.slice(0, 10) : '';

  return (
    <div className="print-page">
      <div>
        <div className="print-toolbar no-print">
          <Space>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => {
                // 按来路返回:从列表/详情/AI 助手进来就回哪里;直接打开(无历史)则去病例详情
                const idx = (window.history.state as { idx?: number } | null)?.idx;
                if (typeof idx === 'number' && idx > 0) navigate(-1);
                else if (id) navigate(`/cases/${id}`);
              }}
            >
              返回
            </Button>
            <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
              打印
            </Button>
            <Button type="primary" icon={<DownloadOutlined />} onClick={() => window.print()}>
              导出 PDF
            </Button>
          </Space>
        </div>
        <div className="no-print" style={{ maxWidth: 900, margin: '8px auto 12px', padding: '0 12px', fontSize: 12, color: '#666' }}>
          导出 PDF：点击“导出 PDF”后，在浏览器打印对话框的“目标打印机”中选择“另存为 PDF”，再点击“保存”。
        </div>

        {c.status === '已作废' ? (
          <Result status="error" title="该病例已作废" subTitle={`${c.pathology_no} 已作废，无法打印报告单`} />
        ) : (
          <div className="report-sheet">
            {!signed && <div className="no-print-banner">预览模式：报告尚未签发，医师签名与日期不显示</div>}

            <div className="report-header">
              <div className="hospital">××医院</div>
              <div className="title">病理诊断报告单</div>
              <div className="no">病理号：{c.pathology_no}</div>
            </div>

            <table className="report-info">
              <tbody>
                <tr>
                  <td className="label">姓名</td>
                  <td>{c.patient_name}</td>
                  <td className="label">性别</td>
                  <td>{c.patient_gender}</td>
                  <td className="label">年龄</td>
                  <td>{ageText(c.patient_age, c.patient_age_unit)}</td>
                </tr>
                <tr>
                  <td className="label">{c.visit_type}号</td>
                  <td>{c.visit_no}</td>
                  <td className="label">送检科室</td>
                  <td>{c.department}</td>
                  <td className="label">送检医生</td>
                  <td>{c.submitting_doctor}</td>
                </tr>
                <tr>
                  <td className="label">标本类型</td>
                  <td>{c.specimen_type}</td>
                  <td className="label">取材部位</td>
                  <td>{c.body_site}</td>
                  <td className="label">标本数量</td>
                  <td>{c.specimen_count} 份</td>
                </tr>
                <tr>
                  <td className="label">接收日期</td>
                  <td>{c.received_at.slice(0, 10)}</td>
                  <td className="label">临床诊断</td>
                  <td colSpan={3}>{c.clinical_diagnosis || ''}</td>
                </tr>
              </tbody>
            </table>

            <div className="report-section">
              <div className="section-title">肉眼所见</div>
              <div className="section-body">{r.gross_description || '（未见记录）'}</div>
              {r.gross_images && r.gross_images.length > 0 && (
                <div className="report-images">
                  {r.gross_images.map((src, i) => (
                    <img key={i} src={src} alt={`肉眼所见图${i + 1}`} />
                  ))}
                </div>
              )}
            </div>

            <div className="report-section">
              <div className="section-title">镜下所见</div>
              <div className="section-body">{r.microscopic_description || '（未见记录）'}</div>
              {r.micro_images && r.micro_images.length > 0 && (
                <div className="report-images">
                  {r.micro_images.map((src, i) => (
                    <img key={i} src={src} alt={`镜下所见图${i + 1}`} />
                  ))}
                </div>
              )}
            </div>

            <div className="report-section diagnosis">
              <div className="section-title">病理诊断</div>
              <div className="section-body">{r.diagnosis || '（未填写）'}</div>
            </div>

            {r.remarks && (
              <div className="report-section">
                <div className="section-title">备注</div>
                <div className="section-body">{r.remarks}</div>
              </div>
            )}

            <div className="report-signatures">
              <div className="sig">
                初检医师：
                <span className="name">{signed ? r.preliminary_by_name : ''}</span>
              </div>
              <div className="sig">
                审核医师：
                <span className="name">{signed ? r.reviewed_by_name : ''}</span>
              </div>
              <div className="sig">报告日期：{signed ? issuedDate : ''}</div>
            </div>

            <div className="report-footer">
              本报告仅对所送检标本负责 · 如对报告有疑问请与病理科联系 · 报告单请妥善保存
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
