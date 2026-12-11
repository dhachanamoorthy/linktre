import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, ResponseMessage } from '../../common/decorators';
import { coded } from '../../common/errors';
import { TreeIdPipe } from '../../common/ids';
import { AnalyticsService } from './analytics.service';

/**
 * `days` query: whole number, clamped to 1-90, default 30. Parsed by hand: with the global
 * transforming ValidationPipe, ParseIntPipe would receive NaN for "abc" and accept it.
 */
export function parseDays(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 30;
  if (!/^-?\d+$/.test(raw)) {
    throw new BadRequestException(coded('VALIDATION_FAILED', 'days must be a whole number'));
  }
  return Math.min(Math.max(Number(raw), 1), 90);
}

@ApiTags('Analytics')
@ApiBearerAuth()
@Controller('trees/:treeId/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  @ApiOperation({ summary: 'Views and clicks: totals, daily series and per-link clicks' })
  @ApiQuery({ name: 'days', required: false, description: '1-90, default 30' })
  @ResponseMessage('ANALYTICS_FETCHED', 'Analytics fetched')
  get(@CurrentUser() user: AuthUser, @Param('treeId', TreeIdPipe) treeId: string, @Query('days') days?: string) {
    return this.analytics.forTree(user.uid, treeId, parseDays(days));
  }
}
