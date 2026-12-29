import { TestWorkflowEnvironment } from '@temporalio/testing';
import { concurrently } from 'concurrently';
import { namespace } from '../src/config';

async function run() {
  let temporal: TestWorkflowEnvironment | undefined;
  if (process.argv.includes('--local-temporal')) {
    const cli = process.env.TEMPORAL_CLI_PATH;
    console.log('Starting local Temporal. The first run may download the CLI.');
    temporal = await TestWorkflowEnvironment.createLocal({
      server: {
        ip: '127.0.0.1', port: 7233, ui: true, uiPort: 8233, namespace,
        startupTimeout: '30s',
        executable: cli ? { type: 'existing-path', path: cli } : undefined,
      },
    });
    process.env.TEMPORAL_ADDRESS = temporal.address;
    console.log('Temporal UI at http://127.0.0.1:8233');
  }

  try {
    const processes = concurrently([
      { name: 'api', command: 'npm run backend' },
      { name: 'worker', command: 'npm run worker' },
      { name: 'web', command: 'npm run frontend' },
    ], { killOthersOn: ['failure', 'success'] });
    await processes.result;
  } finally {
    await temporal?.teardown();
  }
}

run().catch(err => {
  console.error('Could not run Staywise.', err);
  process.exitCode = 1;
});
