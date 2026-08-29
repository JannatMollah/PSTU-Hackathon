import 'dotenv/config';
import { createApp } from './app.js';
import { getEnvVarAsNumber, getEnvVar } from '@repo/config';

const PORT = getEnvVarAsNumber('PORT', 4000);
const NODE_ENV = getEnvVar('NODE_ENV', 'development');

const app = createApp();

app.listen(PORT, () => {
  console.log(`\n🚀 API server running in ${NODE_ENV} mode`);
  console.log(`   Local:  http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/api/v1/health\n`);
});
