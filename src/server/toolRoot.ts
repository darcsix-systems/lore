import { fileURLToPath } from 'node:url';

/**
 * The tool's own folder. This file sits two levels below it (src/server), and the build
 * bundles it into dist/server, which is also two levels down, so the same path works for both.
 */
export const TOOL_ROOT = fileURLToPath(new URL('../../', import.meta.url));
