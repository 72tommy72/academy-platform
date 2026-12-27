/**
 * Imported first by suites that use the Zoom provider: the config is read
 * when AppModule is imported. The API itself is faked with a spy on axios.
 */
process.env.ZOOM_ACCOUNT_ID = 'test_account';
process.env.ZOOM_CLIENT_ID = 'test_client';
process.env.ZOOM_CLIENT_SECRET = 'test_secret';
