import "dotenv/config";

// Integration tests run against a separate database.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/eyeemr_test";
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret";
process.env.SEED_PASSWORD ??= "test";
process.env.REDIS_URL = "";
