import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public, ResponseMessage } from '../../common/decorators';

@ApiTags('Health')
@Public()
@Controller()
export class HealthController {
  @Get(['', 'health'])
  @ResponseMessage('HEALTHY', 'OK')
  health() {
    return { status: 'ok' };
  }
}
