// scripts/issue-token.ts — mint an API token (HS256 JWT signed with JWT_SECRET).
// Usage: npm run token -- <subject> [expiresIn]   e.g. npm run token -- alice 30d
// Reads JWT_SECRET directly so minting works without the server's full config.
import { config as loadEnvFiles } from 'dotenv-flow';
import jwt from 'jsonwebtoken';

loadEnvFiles({ default_node_env: 'development', silent: true });
const secret = process.env.JWT_SECRET;

const [subject, expiresIn = '30d'] = process.argv.slice(2);

if (!subject) {
  process.stderr.write('Usage: npm run token -- <subject> [expiresIn]\n');
  process.exit(1);
}
if (!secret) {
  process.stderr.write('JWT_SECRET is not set for this NODE_ENV\n');
  process.exit(1);
}

const token = jwt.sign({}, secret, {
  algorithm: 'HS256',
  subject,
  expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
});
process.stdout.write(`${token}\n`);
