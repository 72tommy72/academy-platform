import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { Role } from '../../common/enums/role.enum';
import { User } from '../../modules/users/entities/user.entity';
import dataSource from '../data-source';

/**
 * Creates (or promotes) the first admin account.
 * Usage: set ADMIN_EMAIL / ADMIN_PASSWORD (/ ADMIN_NAME) in .env, then `npm run seed:admin`.
 */
async function run() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) must be set');
  }

  await dataSource.initialize();
  const users = dataSource.getRepository(User);
  const hash = await bcrypt.hash(
    password,
    Number(process.env.BCRYPT_SALT_ROUNDS ?? 10),
  );

  const existing = await users.findOne({ where: { email } });
  if (existing) {
    await users.update(existing.id, {
      role: Role.ADMIN,
      isConfirmed: true,
      password: hash,
    });
    console.log(
      `Promoted existing user ${email} to admin (password reset from ADMIN_PASSWORD).`,
    );
  } else {
    await users.save(
      users.create({
        email,
        userName: process.env.ADMIN_NAME || 'Admin',
        password: hash,
        role: Role.ADMIN,
        isConfirmed: true,
      }),
    );
    console.log(`Created admin ${email}.`);
  }
  await dataSource.destroy();
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
