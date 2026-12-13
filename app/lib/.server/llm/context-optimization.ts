/** Native agents and local Ollama models should not incur 2 extra summary/context-selection LLM calls per turn. */
export function shouldOptimizeRequestContext({
  enabled,
  agentLoopEnabled,
  isInitialTemplateRequest,
  hasFiles,
  provider,
}: {
  enabled: boolean | undefined;
  agentLoopEnabled: boolean;
  isInitialTemplateRequest: boolean;
  hasFiles: boolean;
  provider?: string;
}): boolean {
  if (provider === 'Ollama') {
    return false;
  }

  return Boolean(enabled && hasFiles && !agentLoopEnabled && !isInitialTemplateRequest);
}

export function getRecentChatStart(messages: ReadonlyArray<{ role: string }>) {
  const recentStart = Math.max(0, messages.length - 3);
  const lastUser = messages.findLastIndex((message) => message.role === 'user');

  // Keep the active user request together with its tool calls and results.
  return lastUser === -1 ? recentStart : Math.min(recentStart, lastUser);
}
