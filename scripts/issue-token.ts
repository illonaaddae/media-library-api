// scripts/issue-token.ts — mint an API token (HS256 JWT signed with JWT_SECRET).
// Usage: npm run token -- <subject> [expiresIn]   e.g. npm run token -- alice 30d
import jwt from 'jsonwebtoken';
import config from '../src/config/env';

const [subject, expiresIn = '30d'] = process.argv.slice(2);

if (!subject) {
  process.stderr.write('Usage: npm run token -- <subject> [expiresIn]\n');
  process.exit(1);
}
if (!config.jwtSecret) {
  process.stderr.write('JWT_SECRET is not set for this NODE_ENV\n');
  process.exit(1);
}

const token = jwt.sign({}, config.jwtSecret, {
  algorithm: 'HS256',
  subject,
  expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
});
process.stdout.write(`${token}\n`);
