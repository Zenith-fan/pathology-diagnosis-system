import { Tag } from 'antd';
import type { Status } from '../types';
import { STATUS_COLOR } from '../constants';

export default function StatusTag({ status }: { status: Status | string }) {
  return <Tag color={STATUS_COLOR[status as Status] ?? 'default'}>{status}</Tag>;
}
