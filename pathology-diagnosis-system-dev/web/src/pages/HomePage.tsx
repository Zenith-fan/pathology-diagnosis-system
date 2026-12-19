import { Button, Skeleton, Tag } from 'antd';
import {
  ArrowRightOutlined,
  ExperimentOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { fetchCases, fetchDashboard } from '../api/cases';
import { listRecentAiImageResults } from '../api/aiImage';
import { useECharts } from '../components/useECharts';
import StatusTag from '../components/StatusTag';
import { SPECIMEN_TYPES, STATUSES, ageText } from '../constants';
import type { CaseRow, DashboardData, RecentAiImageResult } from '../types';
import type { EChartsCoreOption } from 'echarts/core';

/** 首页演示样本（来自仓库内的程序生成 H&E 示意图，仅用于演示交互） */
const SAMPLES = [
  {
    key: 'breast',
    src: '/demo/hist-breast-idc.png',
    label: '乳腺组织 · H&E',
    en: 'BREAST',
    note: '浸润性导管癌区域 · 演示样本',
  },
  {
    key: 'colon',
    src: '/demo/hist-colon-adenoma.png',
    label: '结肠黏膜 · H&E',
    en: 'COLON',
    note: '管状腺瘤区域 · 演示样本',
  },
  {
    key: 'thyroid',
    src: '/demo/hist-thyroid-follicular.png',
    label: '甲状腺组织 · H&E',
    en: 'THYROID',
    note: '滤泡性病变区域 · 演示样本',
  },
] as const;

const SPECIMEN_EN: Record<string, string> = {
  常规石蜡: 'ROUTINE',
  冰冻切片: 'FROZEN',
  细胞学: 'CYTOLOGY',
  免疫组化: 'IHC',
};

const CATEGORY_HEX: Record<string, string> = {
  恶性: '#b54a3a',
  良性: '#2f7d5c',
  交界性: '#c9a227',
  炎症: '#5aa88a',
  其他: '#9bb7a4',
};

const WORKFLOW = [
  { n: '01', title: '登记与建档', desc: '登记送检标本，关联患者与取材部位，生成唯一病理号。' },
  { n: '02', title: 'AI 图像分析', desc: '上传 JPEG/PNG，模型返回良恶性概率、模型来源与置信度。' },
  { n: '03', title: '医师复核', desc: '结合镜下所见判断是否采纳，复核意见与操作人全程留痕。' },
  { n: '04', title: '签发与归档', desc: '提交初诊、审核签发，打印 A5 报告单并归档。' },
] as const;

export default function HomePage() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [recentCases, setRecentCases] = useState<CaseRow[]>([]);
  const [recentAi, setRecentAi] = useState<RecentAiImageResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [sampleIndex, setSampleIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchDashboard(dayjs().year()),
      fetchCases({ page: 1, pageSize: 6, status: '待取材,待制片,待初诊,待审核,已签发' }),
      listRecentAiImageResults(4).catch(() => ({ list: [] as RecentAiImageResult[] })),
    ])
      .then(([d, c, a]) => {
        if (!alive) return;
        setData(d);
        setRecentCases(c.list);
        setRecentAi(a.list);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const sample = SAMPLES[sampleIndex];
  const overview = data?.overview;
  const pendingTotal = Object.values(overview?.pending ?? {}).reduce((sum, n) => sum + n, 0);
  const specimenTotal = data?.bySpecimenType.reduce((sum, r) => sum + r.value, 0) ?? 0;
  const categoryTotal = data?.byCategory.reduce((sum, r) => sum + r.value, 0) ?? 0;

  const categoryOption = useMemo<EChartsCoreOption | null>(() => {
    const rows = data?.byCategory.filter((r) => r.value > 0) ?? [];
    if (rows.length === 0) return null;
    return {
      tooltip: { trigger: 'item', formatter: '{b}：{c} 例（{d}%）' },
      color: rows.map((r) => CATEGORY_HEX[r.name] ?? '#9bb7a4'),
      series: [
        {
          type: 'pie',
          radius: ['62%', '82%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: '#fbfdf9', borderWidth: 3, borderRadius: 4 },
          label: { show: false },
          labelLine: { show: false },
          emphasis: { scale: true, scaleSize: 4 },
          data: rows.map((r) => ({ name: r.name, value: r.value })),
        },
      ],
    };
  }, [data]);

  const donutRef = useECharts(categoryOption, loading);

  return (
    <div>
      {/* ---------------- Hero ---------------- */}
      <section className="home-hero" id="introduction">
        <div className="hero-copy">
          <div className="eyebrow">PATHO VISION · 病理图像智能诊断</div>
          <h1 className="display hero-title">
            让每一张切片，
            <br />
            <em>都有 AI 的第二视角。</em>
          </h1>
          <p className="hero-desc">
            从病例建档、图像推理到医师复核与报告签发，把分散的病理工作收进一个清晰的工作台。
            模型给出概率，医师做出判断，每一步都有据可查。
          </p>
          <div className="hero-actions">
            <Button type="primary" size="large" icon={<ExperimentOutlined />} onClick={() => navigate('/diagnosis')}>
              开始智能诊断
              <ArrowRightOutlined />
            </Button>
            <Button size="large" onClick={() => navigate('/cases')}>
              浏览病例档案
            </Button>
          </div>
          <div className="hero-foot">
            <span>乳腺 H&E 良恶性二分类</span>
            <span>JPEG / PNG 单图推理</span>
            <span>结果强制医师复核</span>
          </div>
        </div>

        <div className="hero-visual">
          <div className="scan-frame">
            <img src="/demo/hist-breast-idc.png" alt="病理切片演示样本" />
            <span className="scan-line" />
            <span className="scan-corner tl" />
            <span className="scan-corner tr" />
            <span className="scan-corner bl" />
            <span className="scan-corner br" />
            <span className="scan-hud top">H&E · BREAST · SAMPLE</span>
            <span className="scan-hud bottom">AI READY · PATHOLOGY MODEL</span>
            <div className="float-chip chip-a">
              <span>MODEL OUTPUT</span>
              <strong>良恶性 · 双标签概率</strong>
            </div>
            <div className="float-chip chip-b">
              <span>REVIEW</span>
              <strong>医师复核 · 全程留痕</strong>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- 统计带 ---------------- */}
      <section className="stat-band">
        <div className="stat-item">
          <div className="stat-label">年度病例</div>
          <div className="stat-value">
            {overview?.totalCases ?? '—'}
            <small>例</small>
          </div>
        </div>
        <div className="stat-item">
          <div className="stat-label">本月登记</div>
          <div className="stat-value">
            {overview?.thisMonth ?? '—'}
            <small>例</small>
          </div>
        </div>
        <div className="stat-item">
          <div className="stat-label">已签发报告</div>
          <div className="stat-value">
            {overview?.signed ?? '—'}
            <small>份</small>
          </div>
        </div>
        <div className="stat-item">
          <div className="stat-label">在办病例</div>
          <div className="stat-value">
            {data ? pendingTotal : '—'}
            <small>例</small>
          </div>
        </div>
      </section>

      {/* ---------------- 数据基础 ---------------- */}
      <section className="section" id="data">
        <div className="section-head">
          <div>
            <div className="eyebrow">01 · 数据基础</div>
            <h2 className="section-title">看见覆盖，也看见积累。</h2>
            <p className="section-sub">
              从标本类型到诊断分类，先看清科室正在处理什么，再决定把注意力放在哪里。
            </p>
          </div>
          <Button onClick={() => navigate('/stats')}>查看完整数据</Button>
        </div>

        <div className="data-grid">
          <div className="organ-grid">
            {SPECIMEN_TYPES.map((type) => {
              const value = data?.bySpecimenType.find((r) => r.name === type)?.value ?? 0;
              const percent = specimenTotal > 0 ? (value / specimenTotal) * 100 : 0;
              return (
                <Link key={type} to={`/cases?specimenType=${encodeURIComponent(type)}`} className="organ-card">
                  <div className="organ-top">
                    <span className="organ-name">
                      <i className="organ-dot" />
                      {type}
                    </span>
                    <span className="organ-en">{SPECIMEN_EN[type]}</span>
                  </div>
                  <div className="organ-count">
                    {loading ? '—' : value}
                    <small>例</small>
                  </div>
                  <div className="organ-bar">
                    <span style={{ width: `${percent.toFixed(1)}%` }} />
                  </div>
                </Link>
              );
            })}
            <div className="organ-card organ-status-card">
              <div className="organ-top">
                <span className="organ-name">
                  <i className="organ-dot" />
                  病例状态
                </span>
                <span className="organ-en">WORKFLOW</span>
              </div>
              <div className="status-rows">
                {STATUSES.map((s) => {
                  const value = data?.byStatus.find((r) => r.name === s)?.value ?? 0;
                  const percent = overview?.totalCases ? (value / overview.totalCases) * 100 : 0;
                  return (
                    <div className="status-row" key={s}>
                      <span>{s}</span>
                      <span className="status-track">
                        <i style={{ width: `${percent.toFixed(1)}%` }} />
                      </span>
                      <b>{value}</b>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="donut-card">
            <div className="donut-head">
              <div>
                <div className="donut-title">诊断分类分布</div>
                <div className="donut-sub">SIGNED CASES · {dayjs().year()}</div>
              </div>
              <Tag color="green" style={{ marginInlineEnd: 0 }}>
                已签发
              </Tag>
            </div>
            <div className="donut-wrap">
              <div ref={donutRef} style={{ opacity: !loading && categoryOption ? 1 : 0, transition: 'opacity 0.25s ease' }} />
              {loading ? (
                <div style={{ padding: '42px 24px 0' }}>
                  <Skeleton active paragraph={{ rows: 3 }} />
                </div>
              ) : categoryOption ? (
                <div className="donut-center">
                  <b>{categoryTotal}</b>
                  <span>已分类病例</span>
                </div>
              ) : (
                <div style={{ paddingTop: 54, textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                  暂无已签发的诊断分类数据
                </div>
              )}
            </div>
            <div className="legend-list">
              {(data?.byCategory ?? []).map((r) => (
                <div className="legend-row" key={r.name}>
                  <i style={{ background: CATEGORY_HEX[r.name] ?? '#9bb7a4' }} />
                  <span>{r.name}</span>
                  <b>{r.value} 例</b>
                </div>
              ))}
              {data && data.byCategory.length === 0 && <span className="muted">暂无分类数据</span>}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- 智能诊断演示 ---------------- */}
      <section className="section" id="insight">
        <div className="section-head">
          <div>
            <div className="eyebrow">02 · 智能诊断</div>
            <h2 className="section-title">同一张切片，多重洞察。</h2>
            <p className="section-sub">
              选择一张演示样本，进入 AI 图像诊断工作台；上传真实病例图像后，模型会返回良恶性概率与完整模型信息。
            </p>
          </div>
          <Button type="primary" onClick={() => navigate('/diagnosis')}>
            进入诊断工作台
          </Button>
        </div>

        <div className="insight-grid">
          <div className="sample-stage">
            <img src={sample.src} alt={sample.label} />
            <span className="stage-tag">{sample.en} · DEMO</span>
            <div className="stage-caption">
              <b>{sample.label}</b>
              <span>{sample.note}</span>
            </div>
            <div className="sample-strip">
              {SAMPLES.map((s, idx) => (
                <button
                  type="button"
                  key={s.key}
                  className={`sample-thumb${idx === sampleIndex ? ' active' : ''}`}
                  onClick={() => setSampleIndex(idx)}
                >
                  <img src={s.src} alt="" />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="insight-panel">
            <div className="insight-status">
              <i className="model-dot" />
              AI MODEL · 良恶性二分类
            </div>
            <h3>把模型结果，放回切片语境。</h3>
            <ul className="cap-list">
              <li>
                <b>01</b>
                <div>
                  <strong>图像质控</strong>
                  <small>仅接受 JPEG / PNG，校验格式、尺寸与文件完整性。</small>
                </div>
              </li>
              <li>
                <b>02</b>
                <div>
                  <strong>双标签概率</strong>
                  <small>良性 / 恶性两项概率之和为 1，主标签取最高概率项。</small>
                </div>
              </li>
              <li>
                <b>03</b>
                <div>
                  <strong>模型透明</strong>
                  <small>展示模型名、版本、推理后端与耗时，不隐藏 Mock / Baseline 身份。</small>
                </div>
              </li>
              <li>
                <b>04</b>
                <div>
                  <strong>复核留痕</strong>
                  <small>医师可采纳或不采纳，意见、操作人与时间随结果一同入库。</small>
                </div>
              </li>
            </ul>
            <Button type="primary" block icon={<SafetyCertificateOutlined />} onClick={() => navigate('/diagnosis')}>
              上传图像，开始分析
            </Button>
            <p className="fine-print">
              AI 结果仅供辅助，必须由病理医师复核；演示样本为程序生成的 H&E 风格示意图，非真实病例。
            </p>
          </div>
        </div>

        {recentAi.length > 0 && (
          <>
            <div className="section-head" style={{ marginTop: 26, marginBottom: 10 }}>
              <div className="eyebrow" style={{ margin: 0 }}>
                最近 AI 分析
              </div>
              <Link to="/diagnosis" style={{ fontSize: 12 }}>
                查看工作台 →
              </Link>
            </div>
            <div className="ai-strip">
              {recentAi.map((r) => (
                <Link key={r.id} to={`/cases/${r.case_id}`} className="ai-mini">
                  <img src={r.image_path} alt="AI 分析图像" />
                  <div className="ai-mini-body">
                    <b>
                      <Tag color={r.primary_label === 'malignant' ? 'red' : 'green'} style={{ marginInlineEnd: 0 }}>
                        {r.primary_display}
                      </Tag>
                      {(r.confidence * 100).toFixed(1)}%
                    </b>
                    <small>
                      {r.pathology_no} · {r.patient_name} · {r.created_at.slice(5, 16)}
                    </small>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      {/* ---------------- 工作流 ---------------- */}
      <section className="section" id="workflow">
        <div className="section-head">
          <div>
            <div className="eyebrow">03 · 工作流</div>
            <h2 className="section-title">从一张图像，到一份可复核的报告。</h2>
            <p className="section-sub">AI 不替代医师，它把证据整理好，把判断留给人。</p>
          </div>
        </div>
        <div className="workflow-steps">
          {WORKFLOW.map((s) => (
            <div className="step-card" key={s.n}>
              <div className="step-num">{s.n}</div>
              <h4>{s.title}</h4>
              <p>{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- 报告归档 ---------------- */}
      <section className="section" id="report">
        <div className="report-studio">
          <div>
            <div className="eyebrow">04 · 报告归档</div>
            <h2 className="section-title">把洞察，整理成报告。</h2>
            <p className="section-sub">
              汇集病例信息、AI 辅助结果与医师判断，生成可复核、可追溯、可打印的病理报告。
              AI 结论与人工诊断分开留存，避免把模型输出直接当成最终诊断。
            </p>
            <ul className="report-points">
              <li>AI 结果、模型版本与医师复核意见分别入库</li>
              <li>初诊 / 审核双签，报告修改自动快照</li>
              <li>A5 报告单打印，支持浏览器导出 PDF</li>
            </ul>
            <div className="hero-actions" style={{ marginTop: 24 }}>
              <Button type="primary" onClick={() => navigate('/cases')}>
                查看病例档案
              </Button>
              <Button onClick={() => navigate('/stats')}>查看签发统计</Button>
            </div>
          </div>
          <div className="report-panel">
            <div className="report-panel-tag">REPORT PREVIEW · 示例</div>
            <div className="report-paper">
              <div className="paper-hospital">××医院病理科</div>
              <div className="paper-title">病理检查报告</div>
              <div className="paper-meta">
                <span>病理号 2026-00023</span>
                <span>标本：乳腺 · 常规石蜡</span>
              </div>
              <div className="paper-row">
                <span>肉眼所见</span>
                <p>灰黄灰红色组织一块，切面见灰白色结节，边界欠清，质硬，全部取材。</p>
              </div>
              <div className="paper-row">
                <span>镜下所见</span>
                <p>肿瘤细胞呈巢团状浸润性生长，细胞异型明显，可见核分裂象，间质纤维增生。</p>
              </div>
              <div className="paper-row">
                <span>病理诊断</span>
                <p>（示例）乳腺浸润性导管癌，II 级；AI 辅助结果已由病理医师复核。</p>
              </div>
              <div className="paper-foot">
                <span>初检医师：陈初检</span>
                <span>审核医师：林审核</span>
                <span className="paper-stamp">已复核</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- 最近病例 ---------------- */}
      <section className="section">
        <div className="section-head">
          <div>
            <div className="eyebrow">05 · 病例档案</div>
            <h2 className="section-title">最近流转的病例。</h2>
          </div>
          <Button onClick={() => navigate('/cases')}>查看全部病例</Button>
        </div>

        {loading ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : recentCases.length === 0 ? (
          <div className="diagnosis-empty">暂无病例，先登记一例送检标本。</div>
        ) : (
          <div className="case-grid">
            {recentCases.map((c) => (
              <Link to={`/cases/${c.id}`} className="case-card" key={c.id}>
                <div className="case-card-top">
                  <span className="case-no">{c.pathology_no}</span>
                  <StatusTag status={c.status} />
                </div>
                <h4>
                  {c.patient_name} · {c.body_site}
                </h4>
                <div className="case-card-meta">
                  {c.patient_gender} {ageText(c.patient_age, c.patient_age_unit)} · {c.specimen_type}
                  <br />
                  {c.received_at}
                </div>
                <span className="case-card-arrow">→</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
