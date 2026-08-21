import { get } from './client';
import type { MyActivities } from '../types';

export function fetchMyActivities(): Promise<MyActivities> {
  return get('/users/me/activities');
}
