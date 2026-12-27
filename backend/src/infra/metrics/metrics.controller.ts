import {
  Controller,
  Get,
  Headers,
  NotFoundException,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { Public } from 'src/common/decorators/auth.decorators';
import { MetricsService } from './metrics.service';

/**
 * Prometheus scrape endpoint. Protect it with METRICS_TOKEN (Prometheus sends
 * `Authorization: Bearer <token>`), and/or keep it off the public internet
 * (the Nginx config does).
 */
@ApiExcludeController()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  async scrape(
    @Headers('authorization') authorization: string | undefined,
    @Res() res: Response,
  ) {
    if (!this.config.get<boolean>('METRICS_ENABLED', true)) {
      throw new NotFoundException();
    }
    const token = this.config.get<string>('METRICS_TOKEN', '');
    if (token && !safeEqual(authorization ?? '', `Bearer ${token}`)) {
      throw new UnauthorizedException();
    }
    res.setHeader('Content-Type', this.metrics.registry.contentType);
    res.send(await this.metrics.registry.metrics());
  }
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
