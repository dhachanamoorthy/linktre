import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { applyTrustProxy } from './common/trust-proxy';

/** CORS_ORIGINS: comma-separated list. Unset allows any origin (local development only). */
function corsOrigins(raw: string | undefined): string[] | boolean {
  const list = (raw ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length ? list : true;
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Client IP for rate limiting and analytics: TRUST_PROXY proxy hops (default 1), see common/trust-proxy.ts.
  const hops = applyTrustProxy(app);
  app.enableCors({ origin: corsOrigins(process.env.CORS_ORIGINS) });

  const config = new DocumentBuilder()
    .setTitle('Linkpost API')
    .setDescription('Trees of links, public pages and analytics')
    .setVersion('2.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'Firebase ID token' })
    .build();
  SwaggerModule.setup('api', app, () => SwaggerModule.createDocument(app, config));

  const port = Number(process.env.PORT ?? 8000);
  await app.listen(port);
  Logger.log(`Listening on http://localhost:${port} (Swagger at /api, trusting ${hops} proxy hop(s))`, 'Bootstrap');
}

void bootstrap();
