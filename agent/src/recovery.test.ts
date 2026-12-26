import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForPersistence } from './recovery';

test('persistence failures and timeouts do not count as a successful flush', async () => {
  assert.equal(await waitForPersistence(Promise.resolve(), 50), true);
  assert.equal(await waitForPersistence(Promise.reject(new Error('db')), 50), false);
  assert.equal(await waitForPersistence(new Promise(() => {}), 5), false);
});

test('checkpoint persistence failure persists until a successful save', async () => {
  const { checkpointPersistenceFailed } = await import('./recovery');
  assert.equal(checkpointPersistenceFailed(false, 'failed'), true);
  assert.equal(checkpointPersistenceFailed(true, 'busy'), true);
  assert.equal(checkpointPersistenceFailed(true, 'saved'), false);
});

test('an unconfirmed finalization does not promise the attempt is free', async () => {
  const { finalizationMessage } = await import('./recovery');
  assert.match(finalizationMessage(false), /not yet confirmed/i);
  assert.doesNotMatch(finalizationMessage(false), /doesn.t count/i);
});
