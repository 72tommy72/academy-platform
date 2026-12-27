import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import IORedis from 'ioredis';
import { Server, ServerOptions } from 'socket.io';
import { redisOptionsFromUrl } from 'src/infra/redis/redis.module';

/**
 * Socket.IO server setup: same CORS origins as the REST API, and — with
 * REDIS_URL — the Redis adapter, so an event emitted on one API instance
 * reaches clients connected to any instance.
 */
export class RealtimeAdapter extends IoAdapter {
  private readonly logger = new Logger(RealtimeAdapter.name);
  private clients: IORedis[] = [];

  constructor(
    app: INestApplicationContext,
    private readonly options: { corsOrigins: string; redisUrl?: string },
  ) {
    super(app);
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const origins = this.options.corsOrigins;
    const server = super.createIOServer(port, {
      ...options,
      cors: {
        origin:
          origins === '*' ? true : origins.split(',').map((o) => o.trim()),
        credentials: true,
      },
    }) as Server;

    if (this.options.redisUrl) {
      const options = redisOptionsFromUrl(this.options.redisUrl);
      // Publishing gives up after a few reconnect attempts while Redis is down
      // (events still reach clients connected to this instance); the
      // subscriber waits for Redis to come back and subscribes again.
      const pub = this.handled(
        new IORedis({ ...options, maxRetriesPerRequest: 3 }),
      );
      const sub = this.handled(
        new IORedis({ ...options, maxRetriesPerRequest: null }),
      );
      this.clients.push(pub, sub);
      server.adapter(createAdapter(pub, sub));
    }
    return server;
  }

  /**
   * The adapter never handles failed Redis commands (publish on every emit,
   * subscribe at start): each would be an unhandled rejection, which ends
   * the Node process. Every command's failure is logged instead; callers that
   * await a command still get the error.
   */
  private handled(client: IORedis) {
    client.on('error', (error: Error) =>
      this.warn(`Realtime Redis error: ${error.message}`),
    );
    const send = client.sendCommand.bind(client) as (
      ...args: unknown[]
    ) => unknown;
    (client as unknown as { sendCommand: typeof send }).sendCommand = (
      ...args
    ) => {
      const result = send(...args);
      const name = (args[0] as { name?: string } | undefined)?.name;
      (result as Promise<unknown> | undefined)?.catch?.((error: Error) => {
        // ioredis's own connection housekeeping (CLIENT SETINFO on Redis < 7.2,
        // the INFO ready check) fails harmlessly and is handled by ioredis.
        if (name === 'client' || name === 'info') return;
        this.warn(`Realtime Redis command failed: ${error.message}`);
      });
      return result;
    };
    return client;
  }

  /** At most one warning per message per minute (an outage would flood the logs). */
  private readonly warned = new Map<string, number>();
  private warn(message: string) {
    const now = Date.now();
    if ((this.warned.get(message) ?? 0) > now - 60_000) return;
    this.warned.set(message, now);
    this.logger.warn(message);
  }

  async close(server: Server) {
    await super.close(server);
    this.clients.forEach((c) => c.disconnect());
    this.clients = [];
  }
}
