import { Button, Select, Space, Tag } from 'antd';
import { ArrowRightOutlined, FolderOpenOutlined, PlusOutlined } from '@ant-design/icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchCases } from '../api/cases';
import AiImageDiagnosisPanel from '../components/AiImageDiagnosisPanel';
import PageHero from '../components/PageHero';
import StatusTag from '../components/StatusTag';
import { AI_IMAGE_MODEL_SCOPE, ageText, isBreastHistologyCase } from '../constants';
import type { CaseRow } from '../types';

const ACTIVE_STATUS = '待取材,待制片,待初诊,待审核,已签发';

/** AI 图像诊断工作台：选病例 → 上传图像 → 查看概率/模型信息 → 医师复核 */
export default function DiagnosisPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [caseId, setCaseId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchCases({ page: 1, pageSize: 100, status: ACTIVE_STATUS })
      .then((r) => {
        if (!alive) return;
        setCases(r.list);
        const wanted = Number(searchParams.get('caseId'));
        const pick =
          r.list.find((c) => c.id === wanted) ??
          r.list.find((c) => isBreastHistologyCase(c.body_site, c.specimen_type)) ??
          r.list[0];
        if (pick) setCaseId(pick.id);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // 只在首次进入时按 URL / 首个病例初始化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(() => cases.find((c) => c.id === caseId) ?? null, [cases, caseId]);

  const pickCase = (id: number) => {
    setCaseId(id);
    const p = new URLSearchParams(searchParams);
    p.set('caseId', String(id));
    setSearchParams(p, { replace: true });
  };

  const options = cases.map((c) => ({
    value: c.id,
    label: `${c.pathology_no} · ${c.patient_name} · ${c.body_site}${
      isBreastHistologyCase(c.body_site, c.specimen_type) ? '' : '（AI 不适用）'
    }`,
  }));

  return (
    <div>
      <PageHero
        eyebrow="AI DIAGNOSIS · 图像推理"
        title="病理图像智能诊断工作台"
        desc="选择一例在办病例，上传 JPEG / PNG 图像，由模型服务返回良恶性概率、模型来源与免责声明；复核意见会随结果一并留痕。"
        extra={
          <>
            <Tag color="green" style={{ marginInlineEnd: 0 }}>
              {AI_IMAGE_MODEL_SCOPE}
            </Tag>
            <Button icon={<PlusOutlined />} onClick={() => window.open('/cases/new', '_self')}>
              登记新病例
            </Button>
          </>
        }
      />

      <div className="diagnosis-picker">
        <div>
          <div className="diagnosis-picker-label">SELECT CASE · 选择病例</div>
          <Select
            showSearch
            value={caseId ?? undefined}
            options={options}
            loading={loading}
            placeholder="搜索病理号 / 患者姓名"
            optionFilterProp="label"
            style={{ width: '100%' }}
            onChange={(v: number) => pickCase(v)}
            notFoundContent={loading ? '加载中…' : '暂无在办病例'}
          />
          {selected && (
            <div className="selected-case" style={{ marginTop: 12 }}>
              <b>{selected.pathology_no}</b>
              <StatusTag status={selected.status} />
              <span>
                {selected.patient_name} · {selected.patient_gender} {ageText(selected.patient_age, selected.patient_age_unit)} ·{' '}
                {selected.specimen_type} · {selected.body_site}
              </span>
            </div>
          )}
        </div>
        <Space wrap>
          {selected && (
            <Button icon={<FolderOpenOutlined />} onClick={() => window.open(`/cases/${selected.id}`, '_self')}>
              打开病例
              <ArrowRightOutlined />
            </Button>
          )}
          {cases.length === 0 && !loading && (
            <Button type="primary" onClick={() => window.open('/cases/new', '_self')}>
              去登记病例
            </Button>
          )}
        </Space>
      </div>

      {selected ? (
        <AiImageDiagnosisPanel
          caseId={selected.id}
          caseStatus={selected.status}
          bodySite={selected.body_site}
          specimenType={selected.specimen_type}
        />
      ) : (
        <div className="diagnosis-empty">
          <div className="eyebrow" style={{ justifyContent: 'center' }}>
            暂无可用病例
          </div>
          <h3 style={{ marginTop: 12 }}>先建立一份病例档案，再开始图像分析。</h3>
          <p className="muted" style={{ fontSize: 13 }}>
            新登记的送检标本会自动进入工作流，可在「病例档案」中继续取材、制片与报告。
          </p>
          <Link to="/cases/new">
            <Button type="primary" style={{ marginTop: 10 }}>
              登记送检
            </Button>
          </Link>
        </div>
      )}
    </div>
  );
}
