const port = Number(process.env.PORT) || 3000;

export const config = {
  port,
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${port}`,
  sessionSecret: process.env.SESSION_SECRET || 'dev-secret',
  dbPath: process.env.DB_PATH || './voc.db',
  sccaAccountCount: Number(process.env.SCCA_ACCOUNT_COUNT) || 12,
  sccaAccountPassword: process.env.SCCA_ACCOUNT_PASSWORD || 'swire-voc-2026',
  seedReset: process.env.SEED_RESET === 'true',
  bodyMaxLen: 500,
  postRateLimitMs: Number(process.env.POST_RATE_LIMIT_MS) || 800,
};
