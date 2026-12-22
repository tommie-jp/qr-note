// 予定のツールのまとまり (権限 calendar。docs/138 §4-3)
import 'server-only'
import { bindContext, type McpToolset } from '@/lib/mcp/toolset'
import { CALENDAR_SCOPE } from '@/lib/oauth/metadata'
import { calendarRepo } from './repo'
import { CALENDAR_SERVER_INSTRUCTIONS, CALENDAR_TOOLS } from './tools'

export const calendarToolset: McpToolset = {
  scope: CALENDAR_SCOPE,
  instructions: CALENDAR_SERVER_INSTRUCTIONS,
  tools: (origin) => bindContext(CALENDAR_TOOLS, { repo: calendarRepo, now: () => new Date(), origin }),
}
