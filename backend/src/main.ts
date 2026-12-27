// Must stay the first import (error tracking instruments what loads after it)
import './instrument';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = configureApp(
    // rawBody: webhook signatures (Stripe) are computed on the exact bytes
    await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true }),
  );
  const config = app.get(ConfigService);
  const logger = app.get(Logger);

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);

  const base = `http://localhost:${port}`;
  logger.log(
    `API:  ${base}/${config.get('API_PREFIX', 'api/v1')}`,
    'Bootstrap',
  );
  if (config.get<boolean>('SWAGGER_ENABLED', true)) {
    logger.log(`Docs: ${base}/docs`, 'Bootstrap');
  }
}
void bootstrap();
