// Unit tests mock persistence. Keep Prisma's adapter construction local and
// non-routable unless an integration test explicitly supplies its own DB URL.
process.env.DATABASE_URL ??= "mysql://test:test@127.0.0.1:1/forseti_test";
