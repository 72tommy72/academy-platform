/**
 * Imported first by suites that test 2FA enforcement: the config is read when
 * AppModule is imported, before any beforeAll runs.
 */
process.env.TWO_FACTOR_REQUIRED_ROLES = 'admin';
