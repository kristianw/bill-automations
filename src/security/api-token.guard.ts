import { type CanActivate, type ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';

// Google redirects the browser here without our token; it's protected by the OAuth state cookie instead.
const PUBLIC_PATHS = new Set(['/auth/google/callback']);
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function tokensMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Global guard for every HTTP route. With API_TOKEN set, requests must send
 * `Authorization: Bearer <token>` (or `?token=<token>`, so /auth/google can be
 * opened in a browser). Without API_TOKEN it fails closed to loopback-only
 * requests, so an exposed port 3000 can't be used to trigger reprocessing or
 * link someone else's Gmail account.
 */
@Injectable()
export class ApiTokenGuard implements CanActivate {
  private readonly logger = new Logger(ApiTokenGuard.name);

  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (PUBLIC_PATHS.has(req.path)) return true;

    const expected = this.config.get<string>('API_TOKEN');
    if (!expected) {
      if (LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '')) return true;
      this.logger.warn(`Rejected non-loopback request to ${req.path} - set API_TOKEN to allow remote access`);
      throw new UnauthorizedException();
    }

    const header = req.headers.authorization;
    const provided = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : req.query['token'];
    if (typeof provided === 'string' && tokensMatch(expected, provided)) return true;
    throw new UnauthorizedException();
  }
}
