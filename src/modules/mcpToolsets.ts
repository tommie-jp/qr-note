// モジュールが MCP の口に足すツール (docs/126 §1-7)。core はこのファイルと
// registry・derivedColumns・listScope だけを import する (eslint で他は禁止)。
// registry.tsx と分けてあるのは、あちらが画面の部品を束ねるため
import type { McpToolset } from '@/lib/mcp/toolset'
import { calendarToolset } from './calendar/mcp/toolset'

export const MODULE_MCP_TOOLSETS: readonly McpToolset[] = [calendarToolset]
