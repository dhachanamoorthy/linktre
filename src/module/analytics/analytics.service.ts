import { Injectable } from '@nestjs/common';
import { lastDays } from '../../common/time';
import { LinkDaoService } from '../link/link.dao.service';
import { TreeService } from '../tree/tree.service';
import { AnalyticsDaoService } from './analytics.dao.service';

export interface TreeAnalytics {
  range: { from: string; to: string; days: number };
  /** All-time counters. */
  totals: { views: number; clicks: number };
  /** Sums over the range. */
  period: { views: number; clicks: number };
  /** One entry per day in the range, oldest first, zero-filled. */
  daily: { date: string; views: number; clicks: number }[];
  /** All-time clicks per current link, most clicked first. */
  links: { id: string; title: string; enabled: boolean; clicks: number }[];
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly trees: TreeService,
    private readonly links: LinkDaoService,
    private readonly dao: AnalyticsDaoService,
  ) {}

  async forTree(uid: string, treeId: string, days: number): Promise<TreeAnalytics> {
    const tree = await this.trees.getOwned(uid, treeId);
    const keys = lastDays(days);
    const [buckets, links] = await Promise.all([
      this.dao.dailySince(treeId, keys[0]),
      this.links.list(treeId),
    ]);

    const daily = keys.map((date) => {
      const b = buckets.get(date);
      return { date, views: b?.views ?? 0, clicks: b?.totalClicks ?? 0 };
    });

    return {
      range: { from: keys[0], to: keys[keys.length - 1], days },
      totals: { views: tree.views, clicks: tree.clicks },
      period: {
        views: daily.reduce((sum, d) => sum + d.views, 0),
        clicks: daily.reduce((sum, d) => sum + d.clicks, 0),
      },
      daily,
      links: links
        .map(({ id, title, enabled, clicks }) => ({ id, title, enabled, clicks }))
        .sort((a, b) => b.clicks - a.clicks),
    };
  }
}
