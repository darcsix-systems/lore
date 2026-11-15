import { afterAll } from 'vitest';
import { removeScratchDirs } from './tmp.ts';

afterAll(removeScratchDirs);
