import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import { reserveLoginAttempt } from '../lib/loginLockout';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);

describe('PIN sign-in lockout', () => {
  let app: ReturnType<typeof createApp>;
  let env: Env;
  let now = T0;

  beforeEach(async () => {
    now = T0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    app = createApp();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: 'x',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };
    await post('/api/auth/register', { username: 'maya', displayName: 'Maya', password: '1234' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function post(path: string, body: unknown) {
    const res = await app.fetch(
      new Request(`http://127.0.0.1:8787${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env
    );
    return { status: res.status, headers: res.headers, json: (await res.json()) as Record<string, unknown> };
  }

  const login = (password: string, username = 'maya') =>
    post('/api/auth/login', { username, password });

  async function fail(times: number) {
    let last;
    for (let i = 0; i < times; i++) last = await login('0000');
    return last!;
  }

  it('counts down remaining attempts, then locks for 1 hour on the 5th failure', async () => {
    const first = await login('0000');
    expect(first.status).toBe(401);
    expect(first.json.attemptsRemaining).toBe(4);

    const fourth = await fail(3);
    expect(fourth.json.attemptsRemaining).toBe(1);

    const fifth = await login('0000');
    expect(fifth.status).toBe(429);
    expect(fifth.json.error).toMatch(/1 hour/);
    expect(fifth.json.lockedUntil).toBe(new Date(T0 + HOUR).toISOString());
    expect(fifth.headers.get('Retry-After')).toBe('3600');

    // Even the right PIN is refused while locked.
    expect((await login('1234')).status).toBe(429);

    now = T0 + HOUR + 1;
    expect((await login('1234')).status).toBe(200);
  });

  it('escalates to a 24 hour lockout after 5 more failures', async () => {
    await fail(5);
    now = T0 + HOUR + 1;
    const sixth = await login('0000');
    expect(sixth.status).toBe(401);
    expect(sixth.json.attemptsRemaining).toBe(4);

    const tenth = await fail(4);
    expect(tenth.status).toBe(429);
    expect(tenth.json.error).toMatch(/24 hours/);

    now += 23 * HOUR;
    expect((await login('1234')).status).toBe(429);
    now += HOUR + 1;
    expect((await login('1234')).status).toBe(200);
  });

  it('keeps 24 hour lockouts for further failures until a success resets the counter', async () => {
    await fail(5);
    now += HOUR + 1;
    await fail(5);
    now += 24 * HOUR + 1;
    const fifteenth = await fail(5);
    expect(fifteenth.status).toBe(429);
    expect(fifteenth.json.error).toMatch(/24 hours/);

    now += 24 * HOUR + 1;
    expect((await login('1234')).status).toBe(200);
    expect((await login('0000')).json.attemptsRemaining).toBe(4);
  });

  it('a successful sign-in resets the counter', async () => {
    await fail(4);
    expect((await login('1234')).status).toBe(200);
    expect((await login('0000')).json.attemptsRemaining).toBe(4);
  });

  it('forgives old failures after a quiet day', async () => {
    await fail(4);
    now += 24 * HOUR + 1;
    expect((await login('0000')).json.attemptsRemaining).toBe(4);
  });

  it('locks unknown usernames the same way, so lockouts do not reveal accounts', async () => {
    const last = await (async () => {
      let r;
      for (let i = 0; i < 5; i++) r = await login('0000', 'ghost');
      return r!;
    })();
    expect(last.status).toBe(429);
    // Other accounts are unaffected.
    expect((await login('1234')).status).toBe(200);
  });

  it('a burst of parallel guesses cannot exceed 5 checked attempts', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => login('0000')));
    expect(results.filter((r) => r.status === 401)).toHaveLength(4);
    expect(results.filter((r) => r.status === 429)).toHaveLength(16);
  });

  it('reservation is atomic at the threshold', async () => {
    const reservations = [];
    for (let i = 0; i < 7; i++) reservations.push(await reserveLoginAttempt(env.DB, 'maya', now));
    expect(reservations.filter((r) => r.allowed)).toHaveLength(5);
  });
});
