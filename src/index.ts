import app from './app';
import { config } from './config';
import { getDb } from './database/connection';
import { startTimeoutChecker } from './services/disbursement.service';

async function main() {
  // Initialize database
  await getDb();
  console.log('Database initialized');

  // Start the disbursement timeout checker
  startTimeoutChecker();
  console.log(`Timeout checker started (interval: ${config.disbursement.timeoutCheckIntervalMs}ms)`);

  app.listen(config.port, () => {
    console.log(`Loan Application Processor running on port ${config.port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
