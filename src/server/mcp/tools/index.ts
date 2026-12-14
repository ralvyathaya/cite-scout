import { fixTools } from './fix';
import { readTools } from './read-tools';
import type { McpTool } from './types';
import { verifyTools } from './verify';

/**
 * The tool registry. To add a tool: create it with defineTool() in a file under tools/ and add
 * it to this array. Nothing else needs to change; tools/list, validation, auditing and the
 * response cap work off this list. Use kind: 'write' for tools that change data (always audited).
 */
export const MCP_TOOLS: readonly McpTool[] = [...readTools, ...fixTools, ...verifyTools];

export type { McpTool, ToolContext } from './types';
