import type { TreeNode } from './api.ts';

/** Every file in a tree, in order, without the folders. */
export const treeFiles = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap(n => n.type === 'file' ? [n] : treeFiles(n.children ?? []));
