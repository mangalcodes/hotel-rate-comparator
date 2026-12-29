import { NativeConnection, Worker } from '@temporalio/worker';
import { createActivities } from './activities';
import { address, namespace, supplierUrl, taskQueue } from './config';

async function run() {
  const connection = await NativeConnection.connect({ address });
  try {
    const worker = await Worker.create({
      connection, namespace, taskQueue,
      workflowsPath: require.resolve('./workflows'),
      activities: createActivities(supplierUrl),
      maxHeartbeatThrottleInterval: '200ms',
    });
    await worker.run();
  } finally {
    await connection.close();
  }
}

run().catch(err => {
  console.error('Could not run the Temporal worker.', err);
  process.exitCode = 1;
});
