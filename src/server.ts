import { Client, Connection } from '@temporalio/client';
import { createApp } from './app';
import { address, namespace, port, taskQueue } from './config';

async function main() {
  const connection = await Connection.connect({ address });
  const client = new Client({ connection, namespace });
  const server = createApp(client, taskQueue).listen(port, '127.0.0.1', () => {
    console.log('Hotel API listening on http://127.0.0.1:' + port);
  });
  const shutdown = () => server.close(() => void connection.close());
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

main().catch(err => {
  console.error('Could not start the API. Check Temporal at ' + address, err);
  process.exitCode = 1;
});
