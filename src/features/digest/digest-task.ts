/**
 * Background refresh of the daily digest. TaskManager tasks must be defined
 * when the JS bundle loads (no components mount during a background launch),
 * so this module is imported for its side effect from the root layout's
 * import graph.
 */
import * as BackgroundTask from 'expo-background-task';
import { openDatabaseAsync } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { DATABASE_NAME } from '@/db/migrations';

import { DIGEST_TASK_NAME, rescheduleDailyDigest } from './daily-digest';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(DIGEST_TASK_NAME)) {
  TaskManager.defineTask(DIGEST_TASK_NAME, async () => {
    try {
      const db = await openDatabaseAsync(DATABASE_NAME);
      try {
        await rescheduleDailyDigest(db);
      } finally {
        await db.closeAsync().catch(() => {});
      }
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (e) {
      console.warn('Daily digest refresh failed', e);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}
