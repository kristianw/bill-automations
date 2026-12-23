import { Controller, Get, Logger, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { GoogleAuthService } from './google-auth.service.ts';

const STATE_COOKIE = 'oauth_state';
const STATE_MAX_AGE_MS = 10 * 60_000;

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function statesMatch(expected: string | undefined, actual: string | undefined): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

@Controller('auth/google')
export class GoogleAuthController {
  private readonly logger = new Logger(GoogleAuthController.name);

  constructor(private readonly googleAuth: GoogleAuthService) {}

  @Get()
  startAuth(@Res() res: Response) {
    this.redirectToConsent(res);
  }

  @Get('callback')
  async callback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    res.type('text/plain'); // never render query-derived content as HTML
    if (error) {
      this.logger.warn(`Google returned an OAuth error: ${JSON.stringify(error)}`);
      res.status(400).send('Google returned an error during authorization. Check the server logs.');
      return;
    }
    if (!code) {
      // Callback opened directly (bookmark, autocomplete) rather than via Google - restart the flow.
      this.redirectToConsent(res);
      return;
    }
    // The state cookie binds this callback to a flow started from this browser via /auth/google,
    // so an attacker can't get their own auth code redeemed here (login CSRF). The cookie isn't
    // cleared on success: a duplicate browser request (see handleCallback) carries the same
    // cookie and must still pass this check to reach the handledCodes no-op.
    if (!statesMatch(readCookie(req, STATE_COOKIE), state)) {
      this.logger.warn('OAuth callback rejected: missing or mismatched state');
      res.status(400).send('Invalid or expired authorization state. Start again at /auth/google.');
      return;
    }

    await this.googleAuth.handleCallback(code);
    res.send('Gmail authorization complete. You can close this tab and return to the terminal.');
  }

  private redirectToConsent(res: Response) {
    const state = randomBytes(32).toString('base64url');
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax', // sent on Google's top-level redirect back to the callback
      secure: process.env.NODE_ENV === 'production',
      maxAge: STATE_MAX_AGE_MS,
      path: '/auth/google',
    });
    res.redirect(this.googleAuth.generateAuthUrl(state));
  }
}
