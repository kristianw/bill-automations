import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { EmailPollerModule } from './email-poller/email-poller-module.ts';
import { GmailModule } from './gmail/gmail.module.ts';
import { GoogleAuthModule } from './google-auth/google-auth.module.ts';
import { ApiTokenGuard } from './security/api-token.guard.ts';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    GoogleAuthModule,
    GmailModule,
    EmailPollerModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ApiTokenGuard }],
})
export class AppModule {}
