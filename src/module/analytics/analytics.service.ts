import { Injectable } from '@nestjs/common';
import { lastDays } from '../../common/time';
import { LinkDaoService } from '../link/link.dao.service';
import { TreeService } from '../tree/tree.service';
import { AnalyticsDaoService } from './analytics.dao.service';
import { BreakdownEntry, topEntries } from './visit';

export interface TreeAnalytics {
  range: { from: string; to: string; days: number };
  /** All-time counters. */
  totals: { views: number; clicks: number };
  /**
   * Sums over the range. `visitors` adds up each day's unique visitors (visitor ids rotate daily, so
   * someone who comes back on another day counts again). Days stored before it existed add 0.
   */
  period: { views: number; visitors: number; clicks: number };
  /** One entry per day in the range, oldest first, zero-filled. */
  daily: { date: string; views: number; visitors: number; clicks: number }[];
  /**
   * Counted views over the range by referrer host (`direct`, `other`), device (`mobile`, `tablet`,
   * `desktop`) and country (ISO code, `unknown`, `other`): the 10 biggest, most first, the rest in `other`.
   */
  breakdowns: { referrers: BreakdownEntry[]; devices: BreakdownEntry[]; countries: BreakdownEntry[] };
  /**
   * Current links of type 'link' (headers and dividers are left out), most clicked first. `clicks` is
   * all-time; `periodClicks` sums the range, for a click-through rate of `periodClicks / period.views`.
   */
  links: { id: string; title: string; enabled: boolean; clicks: number; periodClicks: number }[];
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
      return { date, views: b?.views ?? 0, visitors: b?.visitors ?? 0, clicks: b?.totalClicks ?? 0 };
    });
    const sum = (field: 'views' | 'visitors' | 'clicks') => daily.reduce((total, d) => total + d[field], 0);

    // Per-link clicks and breakdowns in the range, from the same daily buckets (no extra reads).
    const docs = [...buckets.values()];
    const periodClicks = new Map<string, number>();
    for (const b of docs) {
      for (const [id, n] of Object.entries(b.clicks ?? {})) periodClicks.set(id, (periodClicks.get(id) ?? 0) + n);
    }

    return {
      range: { from: keys[0], to: keys[keys.length - 1], days },
      totals: { views: tree.views, clicks: tree.clicks },
      period: { views: sum('views'), visitors: sum('visitors'), clicks: sum('clicks') },
      daily,
      breakdowns: {
        referrers: topEntries(docs.map((b) => b.referrers)),
        devices: topEntries(docs.map((b) => b.devices)),
        countries: topEntries(docs.map((b) => b.countries)),
      },
      links: links
        .filter((l) => l.type === 'link')
        .map(({ id, title, enabled, clicks }) => ({
          id,
          title,
          enabled,
          clicks,
          periodClicks: periodClicks.get(id) ?? 0,
        }))
        .sort((a, b) => b.clicks - a.clicks),
    };
  }
}
