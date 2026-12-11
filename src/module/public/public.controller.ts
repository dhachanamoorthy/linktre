import {
  Body,
  Controller,
  createParamDecorator,
  ExecutionContext,
  Get,
  HttpCode,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public, ResponseMessage } from '../../common/decorators';
import type { VisitRequest } from '../analytics/visit';
import { RecordViewDto } from './public.dto';
import { PublicService } from './public.service';

/**
 * The request details analytics derive a visit from. `req.ip` honours `trust proxy` (main.ts). The
 * country is read only from the header named by ANALYTICS_COUNTRY_HEADER (e.g. `cf-ipcountry`), which
 * must be one the edge in front of the API sets and overwrites; anyone can send such a header, so
 * none is trusted by default.
 */
const Visitor = createParamDecorator((_data: unknown, ctx: ExecutionContext): VisitRequest => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const countryHeader = process.env.ANALYTICS_COUNTRY_HEADER?.trim();
  return {
    ip: req.ip ?? '',
    userAgent: req.get('user-agent') ?? '',
    referer: req.get('referer') ?? '',
    country: (countryHeader && req.get(countryHeader)) || '',
  };
});

/** Routes used by the public page and its visitors. No token, rate-limited per IP. */
@ApiTags('Public')
@Public()
@UseGuards(ThrottlerGuard)
@Controller()
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('public/trees/:name')
  @ApiOperation({ summary: 'Profile, theme and enabled links of a tree, by name' })
  @ResponseMessage('PUBLIC_TREE_FETCHED', 'Page fetched')
  getTree(@Param('name') name: string) {
    return this.publicService.getTree(name);
  }

  @Get('public/sitemap')
  @ApiOperation({ summary: 'Names of public pages that may be indexed (for sitemap.xml)' })
  @ResponseMessage('SITEMAP_FETCHED', 'Sitemap fetched')
  sitemap() {
    return this.publicService.sitemap();
  }

  @Post('public/trees/:name/view')
  @HttpCode(202)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Count a page view (not for bots, nor repeats by a visitor within 30 minutes)' })
  @ResponseMessage('VIEW_RECORDED', 'View recorded')
  async recordView(@Param('name') name: string, @Visitor() visitor: VisitRequest, @Body() body: RecordViewDto) {
    await this.publicService.recordView(name, visitor, body.referrer);
    return null;
  }

  @Get('r/:treeId/:linkId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Count a click (not for bots, nor repeats within 30 minutes) and redirect (302)' })
  async redirect(
    @Param('treeId') treeId: string,
    @Param('linkId') linkId: string,
    @Visitor() visitor: VisitRequest,
    @Res() res: Response,
  ) {
    const url = await this.publicService.resolveClick(treeId, linkId, visitor);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
  }
}
