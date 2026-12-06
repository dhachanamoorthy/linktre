import { ForbiddenException } from '@nestjs/common';
import { lastDays } from '../../common/time';
import { LinkDaoService } from '../link/link.dao.service';
import { TreeService } from '../tree/tree.service';
import { AnalyticsDaoService, DailyDoc } from './analytics.dao.service';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  it('zero-fills days, sums the period and sorts links by clicks', async () => {
    const [d1, , d3] = lastDays(3);
    const trees = { getOwned: jest.fn().mockResolvedValue({ views: 50, clicks: 20 }) };
    const links = {
      list: jest.fn().mockResolvedValue([
        { id: 'a', title: 'A', enabled: true, clicks: 2 },
        { id: 'b', title: 'B', enabled: false, clicks: 7 },
      ]),
    };
    const dao = {
      dailySince: jest.fn().mockResolvedValue(
        new Map<string, DailyDoc>([
          [d1, { date: d1, views: 4, totalClicks: 1 }],
          [d3, { date: d3, views: 2 }],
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
    expect(res.daily.map((d) => [d.views, d.clicks])).toEqual([
      [4, 1],
      [0, 0],
      [2, 0],
    ]);
    expect(res.period).toEqual({ views: 6, clicks: 1 });
    expect(res.totals).toEqual({ views: 50, clicks: 20 });
    expect(res.links.map((l) => l.id)).toEqual(['b', 'a']);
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
