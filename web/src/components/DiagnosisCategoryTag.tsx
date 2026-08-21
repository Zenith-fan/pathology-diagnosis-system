import { Tag } from 'antd';
import type { DiagnosisCategory } from '../types';
import { CATEGORY_COLOR } from '../constants';

export default function DiagnosisCategoryTag({ category }: { category: DiagnosisCategory | string | null }) {
  if (!category) return <Tag>未分类</Tag>;
  return <Tag color={CATEGORY_COLOR[category as DiagnosisCategory] ?? 'default'}>{category}</Tag>;
}
