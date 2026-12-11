import { ForbiddenException } from '@nestjs/common';
import { lastDays } from '../../common/time';
import { LinkDaoService } from '../link/link.dao.service';
import { TreeService } from '../tree/tree.service';
import { AnalyticsDaoService, DailyDoc } from './analytics.dao.service';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  it('zero-fills days, sums the period and sorts links by clicks, with clicks in the period', async () => {
    const [d1, , d3] = lastDays(3);
    const trees = { getOwned: jest.fn().mockResolvedValue({ views: 50, clicks: 20 }) };
    const links = {
      list: jest.fn().mockResolvedValue([
        { id: 'h', type: 'header', title: 'Heading', enabled: true, clicks: 0 },
        { id: 'a', type: 'link', title: 'A', enabled: true, clicks: 2 },
        { id: 'b', type: 'link', title: 'B', enabled: false, clicks: 7 },
      ]),
    };
    const dao = {
      dailySince: jest.fn().mockResolvedValue(
        new Map<string, DailyDoc>([
          // An older doc, from before visitors and breakdowns were stored.
          [d1, { date: d1, views: 4, totalClicks: 1, clicks: { a: 1 } }],
          [
            d3,
            {
              date: d3,
              views: 2,
              visitors: 1,
              totalClicks: 2,
              clicks: { a: 1, b: 1 },
              referrers: { direct: 1, 'google.com': 1 },
              devices: { mobile: 2 },
              countries: { IN: 2 },
            },
          ],
        ]),
      ),
    };
    const service = new AnalyticsService(
      trees as unknown as TreeService,
      links as unknown as LinkDaoService,
      dao as unknown as AnalyticsDaoService,
    );

    const res = await service.forTree('alice', 't1', 3);

    expect(dao.dailySince).toHaveBeenCalledWith('t1', d1);
    expect(res.range).toEqual({ from: d1, to: d3, days: 3 });
    expect(res.daily.map((d) => [d.views, d.visitors, d.clicks])).toEqual([
      [4, 0, 1],
      [0, 0, 0],
      [2, 1, 2],
    ]);
    expect(res.period).toEqual({ views: 6, visitors: 1, clicks: 3 });
    expect(res.breakdowns).toEqual({
      referrers: [
        { key: 'direct', count: 1 },
        { key: 'google.com', count: 1 },
      ],
      devices: [{ key: 'mobile', count: 2 }],
      countries: [{ key: 'IN', count: 2 }],
    });
    expect(res.totals).toEqual({ views: 50, clicks: 20 });
    // Headers and dividers are left out; periodClicks sums the range per link.
    expect(res.links).toEqual([
      { id: 'b', title: 'B', enabled: false, clicks: 7, periodClicks: 1 },
      { id: 'a', title: 'A', enabled: true, clicks: 2, periodClicks: 2 },
    ]);
  });

  it('checks ownership first', async () => {
    const trees = { getOwned: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const dao = { dailySince: jest.fn() };
    const service = new AnalyticsService(
      trees as unknown as TreeService,
      {} as LinkDaoService,
      dao as unknown as AnalyticsDaoService,
    );
    await expect(service.forTree('bob', 't1', 7)).rejects.toBeInstanceOf(ForbiddenException);
    expect(dao.dailySince).not.toHaveBeenCalled();
  });
});
