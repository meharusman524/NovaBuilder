import { APP_BLUEPRINT_DEMOS } from './appBlueprintDemos';
import type { BlueprintFileEntry, BlueprintProjectSpec } from './blueprintShared';
import { WEBSITE_BLUEPRINT_DEMOS } from './websiteBlueprintDemos';
import { createCommandActionsString, detectProjectCommands } from '~/utils/projectCommands';

export const BLUEPRINT_PROJECT_DEMOS: Record<string, BlueprintProjectSpec> = {
  ...APP_BLUEPRINT_DEMOS,
  ...WEBSITE_BLUEPRINT_DEMOS,
};

export function getBlueprintProject(blueprintId: string): BlueprintProjectSpec | undefined {
  return BLUEPRINT_PROJECT_DEMOS[blueprintId];
}

export async function buildBlueprintStarterPayload(blueprintId: string): Promise<{
  spec: BlueprintProjectSpec;
  assistantMessage: string;
  setupMessage: string;
  files: BlueprintFileEntry[];
} | null> {
  const spec = getBlueprintProject(blueprintId);

  if (!spec) {
    return null;
  }

  const assistantMessage = `
NovaBuilder is initializing your project with the live demo files for the ${spec.title} template.
<boltArtifact id="imported-files" title="${spec.title} demo" type="bundled">
${spec.files
  .map(
    (file) =>
      `<boltAction type="file" filePath="${file.path}">
${file.content}
</boltAction>`,
  )
  .join('\n')}
</boltArtifact>
`;

  const commandActions = createCommandActionsString(await detectProjectCommands(spec.files));

  const setupMessage = commandActions
    ? `<boltArtifact id="project-setup" title="Project Setup" type="bundled">${commandActions}\n</boltArtifact>`
    : '';

  return {
    spec,
    assistantMessage,
    setupMessage,
    files: spec.files,
  };
}
