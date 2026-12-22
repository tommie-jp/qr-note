// ノートのツールのまとまり (権限 notes。docs/138 §4-4)
import 'server-only'
import { NOTES_SCOPE } from '../../oauth/metadata'
import { bindContext, type McpToolset } from '../toolset'
import { noteRepo } from './noteRepo'
import { NOTE_SERVER_INSTRUCTIONS, NOTE_TOOLS } from './noteTools'

export const noteToolset: McpToolset = {
  scope: NOTES_SCOPE,
  instructions: NOTE_SERVER_INSTRUCTIONS,
  tools: (origin) => bindContext(NOTE_TOOLS, { repo: noteRepo, origin }),
}
