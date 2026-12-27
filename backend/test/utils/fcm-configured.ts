/**
 * Imported first by suites that push notifications: the config is read when
 * AppModule is imported. FCM itself is faked with a spy on axios; the key
 * pair is real so the OAuth assertion signature can be checked.
 */
import { generateKeyPairSync } from 'crypto';

export const fcmKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

process.env.FCM_PROJECT_ID = 'lms-test';
process.env.FCM_CLIENT_EMAIL = 'push@lms-test.iam.gserviceaccount.com';
// One line, as it would be in a .env file
process.env.FCM_PRIVATE_KEY = fcmKeys.privateKey.replace(/\n/g, '\\n');
