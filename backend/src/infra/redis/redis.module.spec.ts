import { redisOptionsFromUrl } from './redis.module';

describe('redisOptionsFromUrl', () => {
  it('reads host, port and database', () => {
    expect(redisOptionsFromUrl('redis://cache:6380/2')).toEqual({
      host: 'cache',
      port: 6380,
      db: 2,
      username: undefined,
      password: undefined,
    });
  });

  it('defaults the port and database', () => {
    expect(redisOptionsFromUrl('redis://localhost')).toMatchObject({
      port: 6379,
      db: 0,
    });
  });

  it('decodes credentials and enables TLS for rediss://', () => {
    expect(
      redisOptionsFromUrl('rediss://default:p%40ss%3Aword@redis.example.com'),
    ).toEqual({
      host: 'redis.example.com',
      port: 6379,
      db: 0,
      username: 'default',
      password: 'p@ss:word',
      tls: {},
    });
  });
});
