import { Button, Card, Col, Row, Select, Space, Statistic, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { fetchDashboard } from '../../api/cases';
import { useECharts } from '../../components/useECharts';
import PageHero from '../../components/PageHero';
import { DIAGNOSIS_CATEGORIES, SPECIMEN_COLOR, SPECIMEN_TYPES, STATUSES } from '../../constants';
import type { DashboardData, NameValue } from '../../types';
import type { EChartsCoreOption } from 'echarts/core';

const { Text } = Typography;

/* 色板与图表规范见 dataviz 方法论：分类色固定映射（通过 validate_palette.js 校验），
   单系列图用单一 blue，恶性条用 critical 红强调并配直接标注（status 色不裸奔）。 */
const BLUE = '#2f7d5c';
const CRITICAL = '#b54a3a';
const GRID_LINE = '#e3efe5';
const AXIS_LABEL = '#8ea596';
const INK = '#153a2a';

const baseGrid = { left: 70, right: 64, top: 16, bottom: 28, containLabel: true };

function monthLabel(m: string): string {
  return `${Number(m.slice(5, 7))}月`;
}

export default function StatsPage() {
  const currentYear = dayjs().year();
  const [year, setYear] = useState(currentYear);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchDashboard(year)
      .then(setData)
      .finally(() => setLoading(false));
  }, [year]);

  const yearOptions = useMemo(
    () => Array.from({ length: 3 }, (_, i) => currentYear - 2 + i).map((y) => ({ label: `${y} 年`, value: y })),
    [currentYear],
  );

  /* ---- 图 1：月度工作量 × 标本类型（堆叠柱，分类色固定映射） ---- */
  const monthlyOption = useMemo<EChartsCoreOption | null>(() => {
    if (!data) return null;
    const months = data.monthly
      .filter((m) => !(year === currentYear && Number(String(m.month).slice(5, 7)) > dayjs().month() + 1))
      .map((m) => m);
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: '#52514e', fontSize: 12 } },
      grid: { left: 8, right: 8, top: 32, bottom: 0, containLabel: true },
      xAxis: {
        type: 'category',
        data: months.map((m) => monthLabel(String(m.month))),
        axisLabel: { color: AXIS_LABEL },
        axisLine: { lineStyle: { color: '#c3c2b7' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        name: '例',
        nameTextStyle: { color: AXIS_LABEL },
        axisLabel: { color: AXIS_LABEL },
        splitLine: { lineStyle: { color: GRID_LINE } },
      },
      series: SPECIMEN_TYPES.map((t, idx) => ({
        name: t,
        type: 'bar',
        stack: 'total',
        barWidth: '55%',
        itemStyle: {
          color: SPECIMEN_COLOR[t],
          borderColor: '#fff',
          borderWidth: 2, // 堆叠段间 2px 表面色间隔
          ...(idx === SPECIMEN_TYPES.length - 1 ? { borderRadius: [4, 4, 0, 0] } : {}),
        },
        data: months.map((m) => Number(m[t] ?? 0)),
        // relief 规则：aqua/yellow 对比度 <3:1，段内直接标注数值补偿
        label: {
          show: true,
          position: 'inside',
          fontSize: 10,
          color: '#fff',
          textBorderColor: 'rgba(0,0,0,0.25)',
          textBorderWidth: 2,
          formatter: (p: { value: number }) => (p.value > 0 ? String(p.value) : ''),
        },
        // 合计由 tooltip 承载
        emphasis: { focus: 'series' },
      })),
    };
  }, [data, year, currentYear]);

  /* ---- 图 2/4：状态分布、标本类型分布（单色水平条形） ---- */
  const hBarOption = (rows: NameValue[], order: readonly string[], colorBy?: (name: string) => string): EChartsCoreOption | null => {
    if (!rows) return null;
    const dataRows = order.map((name) => rows.find((r) => r.name === name) ?? { name, value: 0 });
    return {
      tooltip: { trigger: 'item' },
      grid: { ...baseGrid, top: 8 },
      xAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: AXIS_LABEL },
        splitLine: { lineStyle: { color: GRID_LINE } },
      },
      yAxis: {
        type: 'category',
        data: dataRows.map((r) => r.name).reverse(),
        axisLabel: { color: '#4d6b5b' },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      series: [
        {
          type: 'bar',
          barWidth: '52%',
          itemStyle: { color: (p: { name: string }) => colorBy?.(p.name) ?? BLUE, borderRadius: [0, 4, 4, 0] },
          data: dataRows.map((r) => r.value).reverse(),
          label: { show: true, position: 'right', color: INK, fontWeight: 600 },
        },
      ],
    };
  };

  const statusOption = useMemo(
    () => (data ? hBarOption(data.byStatus, STATUSES) : null),
    [data],
  );
  const specimenOption = useMemo(
    () => (data ? hBarOption(data.bySpecimenType, SPECIMEN_TYPES) : null),
    [data],
  );

  /* ---- 图 3：诊断分类（恶性 critical 红强调 + 占比标注） ---- */
  const categoryOption = useMemo<EChartsCoreOption | null>(() => {
    if (!data) return null;
    const rows = DIAGNOSIS_CATEGORIES.map((name) => data.byCategory.find((r) => r.name === name) ?? { name, value: 0 });
    const signedTotal = data.byCategory.reduce((s, r) => s + r.value, 0);
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: { name: string; value: number }) =>
          signedTotal > 0 ? `${p.name}：${p.value} 例（${((p.value / signedTotal) * 100).toFixed(0)}%）` : `${p.name}：${p.value} 例`,
      },
      grid: { ...baseGrid, top: 8 },
      xAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: AXIS_LABEL },
        splitLine: { lineStyle: { color: GRID_LINE } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => r.name).reverse(),
        axisLabel: { color: '#52514e' },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      series: [
        {
          type: 'bar',
          barWidth: '52%',
          itemStyle: { color: (p: { name: string }) => (p.name === '恶性' ? CRITICAL : BLUE), borderRadius: [0, 4, 4, 0] },
          data: rows.map((r) => r.value).reverse(),
          label: {
            show: true,
            position: 'right',
            color: INK,
            fontWeight: 600,
            formatter: (p: { name: string; value: number }) =>
              signedTotal > 0 && p.value > 0 ? `${p.value}（${((p.value / signedTotal) * 100).toFixed(0)}%）` : String(p.value),
          },
        },
      ],
    };
  }, [data]);

  const monthlyRef = useECharts(monthlyOption, loading);
  const statusRef = useECharts(statusOption, loading);
  const specimenRef = useECharts(specimenOption, loading);
  const categoryRef = useECharts(categoryOption, loading);

  const ov = data?.overview;

  return (
    <div>
      <PageHero
        eyebrow="INSIGHTS · 数据洞察"
        title="把工作量，看得更清楚。"
        desc="按年度查看登记、签发、状态与诊断分类的分布，支持导出 Excel 或打印为 PDF。"
      />
      <Row gutter={[12, 12]}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title={`${year} 年登记总数`} value={ov?.totalCases ?? 0} loading={loading} suffix="例" />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="已签发" value={ov?.signed ?? 0} loading={loading} suffix="例" />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title="恶性占比（已签发）"
              value={((ov?.malignantRatio ?? 0) * 100).toFixed(1)}
              loading={loading}
              suffix="%"
              valueStyle={{ color: CRITICAL }}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="本月登记" value={ov?.thisMonth ?? 0} loading={loading} suffix="例" />
          </Card>
        </Col>
      </Row>

      <Card
        size="small"
        style={{ marginTop: 12 }}
        styles={{ body: { paddingTop: 12 } }}
        title="年度统计明细"
        extra={
          <Space>
            <Text type="secondary">统计年度</Text>
            <Select value={year} options={yearOptions} onChange={setYear} style={{ width: 100 }} />
            <Button
              onClick={() => {
                if (!data) return;
                const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                const lines: string[] = [];
                lines.push(['月份', ...SPECIMEN_TYPES, '合计'].map(esc).join(','));
                for (const row of data.monthly) {
                  const total = SPECIMEN_TYPES.reduce((sum, t) => sum + Number(row[t] ?? 0), 0);
                  lines.push([row.month, ...SPECIMEN_TYPES.map((t) => row[t] ?? 0), total].map(esc).join(','));
                }
                lines.push('', ['状态分布', '例数'].map(esc).join(','));
                data.byStatus.forEach((r) => lines.push([r.name, r.value].map(esc).join(',')));
                lines.push('', ['诊断分类', '例数'].map(esc).join(','));
                data.byCategory.forEach((r) => lines.push([r.name, r.value].map(esc).join(',')));
                const blob = new Blob([JSON.parse('"\ufeff"') + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `统计报表-${year}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              导出 Excel
            </Button>
            <Button type="primary" onClick={() => window.print()}>
              导出 PDF / 打印
            </Button>
          </Space>
        }
      >
        <Row gutter={[12, 12]}>
          <Col xs={24} xl={24}>
            <Card type="inner" size="small" title="月度工作量（按标本类型）">
              <div ref={monthlyRef} style={{ width: '100%', height: 260 }} />
            </Card>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Card type="inner" size="small" title="病例状态分布">
              <div ref={statusRef} style={{ width: '100%', height: 230 }} />
            </Card>
          </Col>
          <Col xs={24} md={12} xl={8}>
            <Card type="inner" size="small" title="诊断分类（已签发病例）">
              <div ref={categoryRef} style={{ width: '100%', height: 230 }} />
            </Card>
          </Col>
          <Col xs={24} xl={8}>
            <Card type="inner" size="small" title="标本类型分布">
              <div ref={specimenRef} style={{ width: '100%', height: 230 }} />
            </Card>
          </Col>
        </Row>
      </Card>
    </div>
  );
}
