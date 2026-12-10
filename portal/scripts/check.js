// `npm run check`: builds exactly like Vercel does (CI=true turns ESLint warnings into errors).
// Run this before every push; if it fails, Vercel's build would fail too.
process.env.CI = 'true';
const { execSync } = require('child_process');
try {
  execSync('npx react-scripts build', { stdio: 'inherit', cwd: __dirname + '/..' });
} catch {
  console.error('\nCHECK FAILED: fix the errors above before pushing.');
  process.exit(1);
}
