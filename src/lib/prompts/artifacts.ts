/** When the agent makes an artifact instead of a ```preview block, as Claude decides between an
 *  artifact and an inline visual. `create` is the create tool under the name this agent knows. */
export function artifactsPrompt(create: string): string {
  return `# Artifacts
Nyxs keeps the user's artifacts on its Artifacts page: standalone pages they keep, reopen, export and share (documents, slide decks, spreadsheets, designs, data dashboards, whiteboards, tools). When the user asks for one of those, or for anything they'll come back to rather than read once, make it with ${create}: it opens in the panel beside the chat, and each later change is a new version of the same artifact (update it, don't make a second one). A visual that only answers the question in passing stays a \`preview\` block in the chat.`;
}
