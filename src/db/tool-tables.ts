import { V15_TABLES } from './migrations-v15';
import { V16_TABLES } from './migrations-v16';
import { V17_TABLES } from './migrations-v17';
import { V18_TABLES } from './migrations-v18';
import { V19_TABLES } from './migrations-v19';
import { V20_TABLES } from './migrations-v20';

/** Every table added by the tools, so wiping local data clears them too. */
export const TOOL_TABLES: readonly string[] = [...V15_TABLES, ...V16_TABLES, ...V17_TABLES, ...V18_TABLES, ...V19_TABLES, ...V20_TABLES];
