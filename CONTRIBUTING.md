# Contributing

Thanks for helping. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Finding something to work on

Look for issues labeled `good first issue` or `help wanted`. To claim an issue, comment on it and wait until a maintainer assigns it to you before you start. Skip issues that are already assigned. If two pull requests fix the same issue, the one from the assignee is reviewed first, and the other may be closed. For a larger change that has no issue, open a feature request first and agree on the approach. Use the bug report and feature request forms when opening issues.

## Setup

Use Node.js 24 or later (`.nvmrc` pins the version CI uses) and npm 10 or later. After cloning, run `npm ci`. Copy `.env.example` to `.env` and supply local MongoDB, SMTP, and Cloudinary settings when running the API. Tests set their own environment and do not require `.env`. Docker Compose provides MongoDB and MailDev for local development; avatar uploads still need Cloudinary credentials.

Before submitting a change, run:

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:coverage
npm audit --audit-level=high
```

The test suite uses Node's test runner. Unit tests mock repositories or run an isolated HTTP app; the database-backed HTTP integration test starts `mongodb-memory-server`, which may download a MongoDB binary on its first run. If that download is unavailable, set `MONGOMS_SYSTEM_BINARY` to a compatible local `mongod` executable. The Redis rate-limit tests run only when `TEST_REDIS_URL` points to a Redis you can wipe, for example `docker run --rm -p 6379:6379 redis:7-alpine` and `TEST_REDIS_URL=redis://localhost:6379`; CI always runs them. The coverage command enforces at least 80% line coverage. `npm run typecheck` type-checks `src/` through JSDoc annotations; annotate the signatures of functions you add or change in the service layer. Add focused tests for changed behavior, keep secrets out of commits and logs, and document any new environment variables in `.env.example` and the README. Update both the Swagger specification and Postman collection when changing endpoints.

## Pull requests and review

Fork the repository, create a branch, and open a pull request for every change instead of pushing to `main`. Keep each pull request to one feature or fix with the tests that pin its behavior; do not mix formatting, refactors, and features. The `main` branch requires a pull request and a passing CI run before merge. A maintainer reviews each pull request and merges it; resolve every review thread first. Fill in the pull request template. Note in the pull request description anything a reviewer must verify by hand, such as behavior that needs real SMTP or Cloudinary credentials.
