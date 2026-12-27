/**
 * Changing the account's email: proof of ownership, a code sent to the new
 * address, the old address warned, other sessions ended; and the admin
 * route for people who lost access to their old address.
 */
import { Role } from '../src/common/enums/role.enum';
import { totp } from '../src/modules/auth/two-factor/totp';
import { User } from '../src/modules/users/entities/user.entity';
import {
  API,
  createTestApp,
  PASSWORD,
  SECRET_FIELDS,
  TestContext,
} from './utils/test-app';

describe('Email change (e2e)', () => {
  let ctx: TestContext;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const change = (who: string, body: object) =>
    http().post(`${API}/auth/change-email`).set(as(who)).send(body);
  const confirm = (who: string, code: string) =>
    http().post(`${API}/auth/change-email/confirm`).set(as(who)).send({ code });
  const loginWith = (email: string, password = PASSWORD) =>
    http().post(`${API}/auth/login`).send({ email, password });

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('mona');
    await ctx.signUp('taken');
    await ctx.signUp('guarded', Role.INSTRUCTOR);
    await ctx.signUp('social');
    await ctx.signUp('lost');
    await ctx.createAdmin('admin');
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('checks who is asking before sending a code', async () => {
    await change('mona', {
      newEmail: 'mona.new@test.com',
      password: 'wrong-password',
    }).expect(403);
    await change('mona', {
      newEmail: 'MONA@test.com',
      password: PASSWORD,
    }).expect(400);
    const taken = await change('mona', {
      newEmail: 'taken@test.com',
      password: PASSWORD,
    }).expect(409);
    expect(taken.body.message).toBe('Email already registered');
    await change('mona', {
      newEmail: 'not-an-email',
      password: PASSWORD,
    }).expect(400);
    expect(ctx.mail.emailChangeCodes.size).toBe(0);
  });

  it('sends a code to the new address and shows the pending change', async () => {
    const res = await change('mona', {
      newEmail: 'Mona.New@Test.com',
      password: PASSWORD,
    }).expect(200);
    expect(res.body).toMatchObject({
      pendingEmail: 'mona.new@test.com',
      expiresAt: expect.any(String),
    });
    const [mail] = await ctx.mailsTo('mona.new@test.com');
    expect(mail.subject).toBe('Confirm your new email address');
    expect(mail.html).toContain(
      ctx.mail.emailChangeCodes.get('mona.new@test.com'),
    );

    const status = await http()
      .get(`${API}/auth/change-email`)
      .set(as('mona'))
      .expect(200);
    expect(status.body.pendingEmail).toBe('mona.new@test.com');
    expect(JSON.stringify(status.body)).not.toMatch(SECRET_FIELDS);

    // Nothing changed yet
    await loginWith('mona@test.com').expect(200);
  });

  it('confirms with the code: new login, old address warned, other devices out', async () => {
    const otherDevice = await loginWith('mona@test.com').expect(200);
    await confirm('mona', '000000').expect(400);

    const code = ctx.mail.emailChangeCodes.get('mona.new@test.com')!;
    const res = await confirm('mona', code).expect(200);
    expect(res.body).toMatchObject({
      message: 'Your email was changed',
      email: 'mona.new@test.com',
      accessToken: expect.any(String),
      user: { email: 'mona.new@test.com' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_FIELDS);

    // This client carries on with its new tokens; the other device is out
    await http()
      .get(`${API}/users/me`)
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);
    await http()
      .get(`${API}/users/me`)
      .set('Authorization', `Bearer ${otherDevice.body.accessToken}`)
      .expect(401);

    await loginWith('mona@test.com').expect(401);
    await loginWith('mona.new@test.com').expect(200);

    const warning = (await ctx.mailsTo('mona@test.com')).at(-1)!;
    expect(warning.subject).toBe("Your account's email was changed");
    expect(warning.html).toContain('m***@test.com');
    expect(warning.html).not.toContain('mona.new@test.com');

    // The code worked once
    ctx.sessions.mona = {
      ...res.body,
      id: res.body.user.id,
    };
    await confirm('mona', code).expect(400);
  });

  it('burns the code after 5 wrong tries', async () => {
    await change('taken', {
      newEmail: 'taken2@test.com',
      password: PASSWORD,
    }).expect(200);
    for (let i = 0; i < 5; i++) await confirm('taken', '111111').expect(400);
    const code = ctx.mail.emailChangeCodes.get('taken2@test.com')!;
    await confirm('taken', code).expect(400);
    const status = await http()
      .get(`${API}/auth/change-email`)
      .set(as('taken'))
      .expect(200);
    expect(status.body).toEqual({ pendingEmail: null, expiresAt: null });
  });

  it('can be cancelled, and refuses an address taken in the meantime', async () => {
    await change('taken', {
      newEmail: 'late@test.com',
      password: PASSWORD,
    }).expect(200);
    await http()
      .delete(`${API}/auth/change-email`)
      .set(as('taken'))
      .expect(200);
    await confirm(
      'taken',
      ctx.mail.emailChangeCodes.get('late@test.com')!,
    ).expect(400);

    await change('taken', {
      newEmail: 'late@test.com',
      password: PASSWORD,
    }).expect(200);
    await ctx.signUp('late'); // someone else registers it first
    await confirm(
      'taken',
      ctx.mail.emailChangeCodes.get('late@test.com')!,
    ).expect(409);
  });

  it('needs the 2FA code when two-factor authentication is on', async () => {
    const setup = await http()
      .post(`${API}/auth/2fa/setup`)
      .set(as('guarded'))
      .send({ password: PASSWORD })
      .expect(201);
    const enabled = await http()
      .post(`${API}/auth/2fa/enable`)
      .set(as('guarded'))
      .send({ code: totp(setup.body.secret as string), password: PASSWORD })
      .expect(200);
    ctx.sessions.guarded = {
      ...enabled.body,
      id: ctx.sessions.guarded.id,
    };

    const missing = await change('guarded', {
      newEmail: 'guarded2@test.com',
      password: PASSWORD,
    }).expect(400);
    expect(missing.body.message).toBe(
      'Send the code from your authenticator app',
    );
    await change('guarded', {
      newEmail: 'guarded2@test.com',
      password: PASSWORD,
      recoveryCode: enabled.body.recoveryCodes[0],
    }).expect(200);
  });

  it('asks accounts without a password to set one first', async () => {
    await ctx.db
      .getRepository(User)
      .update({ email: 'social@test.com' }, { password: null });
    const res = await change('social', {
      newEmail: 'social2@test.com',
      password: 'anything-at-all',
    }).expect(403);
    expect(res.body.message).toBe(
      'Set a password first (POST /auth/forgot-password), then change your email',
    );

    // ...and only through the emailed code: a session alone can't add a password
    const set = await http()
      .patch(`${API}/auth/change-password`)
      .set(as('social'))
      .send({ newPassword: 'N3wPassword!', confirmPassword: 'N3wPassword!' })
      .expect(403);
    expect(set.body.message).toBe(
      'Set your first password with POST /auth/forgot-password: the emailed code proves the account is yours',
    );
  });

  it('stops a reset code sent to the old address from working', async () => {
    await ctx.signUp('resetter');
    await http()
      .post(`${API}/auth/forgot-password`)
      .send({ email: 'resetter@test.com' })
      .expect(200);
    const resetCode = ctx.mail.resetCodes.get('resetter@test.com')!;
    await change('resetter', {
      newEmail: 'resetter2@test.com',
      password: PASSWORD,
    }).expect(200);
    await confirm(
      'resetter',
      ctx.mail.emailChangeCodes.get('resetter2@test.com')!,
    ).expect(200);
    await http()
      .patch(`${API}/auth/reset-password`)
      .send({
        email: 'resetter2@test.com',
        code: resetCode,
        newPassword: 'N3wPassword!',
        confirmPassword: 'N3wPassword!',
      })
      .expect(400);
  });

  it('lets an admin change it for someone who lost their old address', async () => {
    const body = { email: 'lost.found@test.com', reason: 'Ticket #812' };
    await http()
      .patch(`${API}/users/${ctx.sessions.lost.id}/email`)
      .set(as('mona'))
      .send(body)
      .expect(403);
    await http()
      .patch(`${API}/users/${ctx.sessions.admin.id}/email`)
      .set(as('admin'))
      .send(body)
      .expect(400);
    await ctx.createAdmin('admin2');
    const otherAdmin = await http()
      .patch(`${API}/users/${ctx.sessions.admin2.id}/email`)
      .set(as('admin'))
      .send(body)
      .expect(400);
    expect(otherAdmin.body.message).toBe(
      'Admins change their own email from their account',
    );
    await http()
      .patch(`${API}/users/${ctx.sessions.lost.id}/email`)
      .set(as('admin'))
      .send({ email: 'taken@test.com', reason: 'Ticket #812' })
      .expect(409);

    const res = await http()
      .patch(`${API}/users/${ctx.sessions.lost.id}/email`)
      .set(as('admin'))
      .send(body)
      .expect(200);
    expect(res.body.email).toBe('lost.found@test.com');

    // Sessions end; both addresses are told; the new one logs in
    await http().get(`${API}/users/me`).set(as('lost')).expect(401);
    expect((await ctx.mailsTo('lost@test.com')).at(-1)!.subject).toBe(
      "Your account's email was changed",
    );
    const toNew = (await ctx.mailsTo('lost.found@test.com')).at(-1)!;
    expect(toNew.html).toContain('lost.found@test.com');
    await loginWith('lost.found@test.com').expect(200);

    const log = await http()
      .get(`${API}/admin/audit-logs?action=user.email_changed_by_admin`)
      .set(as('admin'))
      .expect(200);
    expect(log.body.data[0]).toMatchObject({
      targetId: ctx.sessions.lost.id,
      metadata: { email: 'lost.found@test.com', reason: 'Ticket #812' },
    });
    const own = await http()
      .get(`${API}/admin/audit-logs?action=user.email_changed`)
      .set(as('admin'))
      .expect(200);
    expect(
      (own.body.data as { targetId: string }[]).map((l) => l.targetId),
    ).toContain(ctx.sessions.mona.id);
  });
});
