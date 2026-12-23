import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.ts';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Loopback-only by default; Docker sets HOST=0.0.0.0 and publishes the port on the host's loopback.
  await app.listen(process.env.PORT ?? 3000, process.env.HOST ?? '127.0.0.1');
}
await bootstrap();
