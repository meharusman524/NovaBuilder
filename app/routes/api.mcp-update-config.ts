import type { ActionFunctionArgs } from 'react-router';
import { withSecurity } from '~/lib/security';
import { MCPService, type MCPConfig } from '~/lib/services/mcpService';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.mcp-update-config');

async function mcpUpdateConfigAction({ request }: ActionFunctionArgs) {
  try {
    const mcpConfig = (await request.json()) as Partial<MCPConfig>;

    if (
      !mcpConfig ||
      typeof mcpConfig !== 'object' ||
      !mcpConfig.mcpServers ||
      typeof mcpConfig.mcpServers !== 'object' ||
      Array.isArray(mcpConfig.mcpServers)
    ) {
      return Response.json({ error: 'Invalid MCP servers configuration' }, { status: 400 });
    }

    const mcpService = MCPService.getInstance();
    const serverTools = await mcpService.updateConfig(mcpConfig as MCPConfig);

    return Response.json(serverTools);
  } catch (error) {
    logger.error('Error updating MCP config:', error);
    return Response.json({ error: 'Failed to update MCP config' }, { status: 500 });
  }
}

export const action = withSecurity(mcpUpdateConfigAction, {
  rateLimit: true,
  allowedMethods: ['POST'],
});
