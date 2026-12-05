import type { BizTemplate } from '../config/businesses';
import type { Channel } from '../engine/types';

export function tickChannels(T: BizTemplate): Channel[] {
  return Object.keys(T.cac) as Channel[];
}
