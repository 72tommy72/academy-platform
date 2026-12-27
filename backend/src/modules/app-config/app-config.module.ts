import { Module } from '@nestjs/common';
import { AppConfigController } from './app-config.controller';

/** Settings the apps read at start (GET /app/config). */
@Module({ controllers: [AppConfigController] })
export class AppConfigModule {}
