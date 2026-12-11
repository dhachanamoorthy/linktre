import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public, ResponseMessage } from '../../common/decorators';

@ApiTags('Health')
@Public()
@SkipThrottle() // uptime checks and health probes poll it
@Controller()
export class HealthController {
  @Get(['', 'health'])
  @ResponseMessage('HEALTHY', 'OK')
  health() {
    return { status: 'ok' };
  }
}
