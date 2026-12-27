/**
 * The Socket.IO Redis adapter: events emitted on one API instance reach
 * clients connected to another, room changes and disconnects apply across
 * instances, and a Redis outage never crashes the process.
 * The fan-out part runs when TEST_REDIS_URL is set.
 */
import { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io, Socket } from 'socket.io-client';
import { RealtimeAdapter } from '../../src/modules/realtime/realtime.adapter';

const url = process.env.TEST_REDIS_URL;

interface Instance {
  adapter: RealtimeAdapter;
  server: Server;
  port: number;
}

function startInstance(redisUrl: string): Instance {
  const adapter = new RealtimeAdapter(undefined as never, {
    corsOrigins: '*',
    redisUrl,
  });
  const server = adapter.createIOServer(0);
  const port = (server.httpServer.address() as AddressInfo).port;
  return { adapter, server, port };
}

const next = <T>(socket: Socket, event: string, timeoutMs = 3000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No "${event}" within ${timeoutMs}ms`)),
      timeoutMs,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const nothing = (socket: Socket, event: string, ms = 500) =>
  new Promise<void>((resolve, reject) => {
    const onEvent = () => reject(new Error(`Unexpected "${event}"`));
    socket.once(event, onEvent);
    setTimeout(() => {
      socket.off(event, onEvent);
      resolve();
    }, ms);
  });

const pubClientOf = (adapter: RealtimeAdapter) =>
  (adapter as unknown as { clients: { publish(...a: unknown[]): unknown }[] })
    .clients[0];

describe('Realtime Redis adapter (integration)', () => {
  it('survives a Redis outage: publishing fails quietly, local clients still get events', async () => {
    // Nothing listens on this port.
    const instance = startInstance('redis://127.0.0.1:6390/0');
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    const namespace = instance.server.of('/realtime');
    namespace.on('connection', (socket) => void socket.join('user:1'));
    const client = io(`http://127.0.0.1:${instance.port}/realtime`, {
      transports: ['websocket'],
      reconnection: false,
    });
    try {
      await next(client, 'connect');
      // Awaited commands still fail (to their caller)...
      await expect(
        pubClientOf(instance.adapter).publish('c', 'm'),
      ).rejects.toThrow();

      const received = next<{ n: number }>(client, 'ping:test');
      namespace.to('user:1').emit('ping:test', { n: 1 });
      expect(await received).toEqual({ n: 1 });

      namespace.in('user:1').socketsLeave('course:1');
      namespace.in('user:1').disconnectSockets(true);
      // ...but the adapter's own publishes and subscribes never crash the
      // process, not even when the app shuts down during the outage.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      client.disconnect();
      await instance.adapter.close(instance.server);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
      client.disconnect();
    }
  });

  (url ? describe : describe.skip)('two instances sharing Redis', () => {
    let a: Instance;
    let b: Instance;
    let client: Socket;

    beforeAll(async () => {
      a = startInstance(url!);
      b = startInstance(url!);
      for (const instance of [a, b]) {
        instance.server
          .of('/realtime')
          .on('connection', (socket) => void socket.join('user:42'));
      }
      // Subscriptions are asynchronous: wait until both see each other.
      for (let i = 0; i < 50; i++) {
        const count = await a.server
          .of('/realtime')
          .adapter.serverCount()
          .catch(() => 0);
        if (count >= 2) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      client = io(`http://127.0.0.1:${b.port}/realtime`, {
        transports: ['websocket'],
        reconnection: false,
      });
      await next(client, 'connect');
    });

    afterAll(async () => {
      client?.disconnect();
      await a?.adapter.close(a.server);
      await b?.adapter.close(b.server);
    });

    it('delivers an event emitted on another instance', async () => {
      const received = next<{ from: string }>(client, 'hello');
      a.server.of('/realtime').to('user:42').emit('hello', { from: 'a' });
      expect(await received).toEqual({ from: 'a' });
    });

    it('applies room changes made on another instance', async () => {
      a.server.of('/realtime').in('user:42').socketsJoin('course:7');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const inRoom = next(client, 'lesson:new');
      a.server.of('/realtime').to('course:7').emit('lesson:new', {});
      await inRoom;

      a.server.of('/realtime').in('user:42').socketsLeave('course:7');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const silence = nothing(client, 'lesson:new');
      a.server.of('/realtime').to('course:7').emit('lesson:new', {});
      await silence;
    });

    it('disconnects a user from another instance', async () => {
      const gone = next<string>(client, 'disconnect');
      a.server.of('/realtime').in('user:42').disconnectSockets(true);
      expect(await gone).toBe('io server disconnect');
    });
  });
});
