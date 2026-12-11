import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { AuthGuard } from './common/auth.guard';
import { securityHeaders } from './common/security-headers';
import { UserThrottlerGuard } from './common/user-throttler.guard';
import { ResponseInterceptor } from './common/response.interceptor';
import { FirebaseModule } from './firebase/firebase.module';
import { AnalyticsModule } from './module/analytics/analytics.module';
import { HealthController } from './module/health/health.controller';
import { LinkModule } from './module/link/link.module';
import { PublicModule } from './module/public/public.module';
import { TreeModule } from './module/tree/tree.module';
import { UserModule } from './module/user/user.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Default limit for every route, per route and per user (signed in) or IP (public): see
    // UserThrottlerGuard. Public routes tighten it with @Throttle. RATE_LIMIT_DISABLED=true turns it
    // off; only the UI e2e suite sets it.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
      skipIf: () => process.env.RATE_LIMIT_DISABLED === 'true',
    }),
    FirebaseModule,
    UserModule,
    TreeModule,
    LinkModule,
    AnalyticsModule,
    PublicModule,
  ],
  controllers: [HealthController],
  providers: [
    // Registered here (not in main.ts) so e2e tests get the same behaviour.
    // Order matters: AuthGuard sets req.user, which the throttler counts by.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(securityHeaders).forRoutes('{*splat}');
  }
}
