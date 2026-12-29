import { randomUUID } from 'node:crypto';
import { WorkflowFailedError, type Client } from '@temporalio/client';
import { CancelledFailure, TimeoutFailure } from '@temporalio/common';
import express, { type ErrorRequestHandler } from 'express';
import { supplierRoutes } from './suppliers';
import { search } from './validation';
import type { searchHotels } from './workflows';

export function createApp(client: Client, taskQueue: string) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8kb' }));
  app.use(supplierRoutes());

  app.post('/api/search-hotels', async (req, res) => {
    const input = search.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: 'Enter a valid city and dates. Check-out must be after check-in.' });
      return;
    }

    const workflowId = 'hotel-' + randomUUID();
    res.set('X-Workflow-Id', workflowId);
    try {
      const handle = await client.workflow.start<typeof searchHotels>('searchHotels', {
        taskQueue, workflowId, args: [input.data], workflowExecutionTimeout: '15 seconds',
      });
      const cancel = () => {
        if (!res.writableEnded) {
          void handle.cancel().catch(err => console.warn('Cancellation failed', workflowId, err));
        }
      };
      // The connection may already have closed while Temporal was accepting the start.
      if (res.destroyed) return cancel();
      res.once('close', cancel);
      const result = await handle.result();
      if (res.destroyed) return;

      if ('best' in result) {
        res.json(result);
      } else {
        res.status(result.error === 'No hotels found' ? 404 : 502).json(result);
      }
    } catch (err) {
      if (res.destroyed) return;
      if (err instanceof WorkflowFailedError && err.cause instanceof CancelledFailure) {
        res.status(409).json({ error: 'Search cancelled.' });
      } else if (err instanceof WorkflowFailedError && err.cause instanceof TimeoutFailure) {
        res.status(504).json({ error: 'Search timed out. Please try again.' });
      } else {
        console.error('Search failed', workflowId, err);
        res.status(503).json({ error: 'Search is temporarily unavailable. Please try again.' });
      }
    }
  });

  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      res.status(err.status).json({ error: 'Send a valid JSON request under 8 KB.' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error.' });
  };
  app.use(handleError);
  return app;
}
