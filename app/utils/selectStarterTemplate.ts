import ignore from 'ignore';
import { STARTER_TEMPLATES } from './constants';
import {
  buildStarterManifestSummary,
  getInstantStarterFiles,
  type StarterTemplateFile,
} from './instantStarterTemplates';
import { createCommandActionsString, detectProjectCommands } from './projectCommands';
import type { ProviderInfo } from '~/types/model';

const TEMPLATE_CACHE_TTL_MS = 10 * 60 * 1000;
const TEMPLATE_FETCH_TIMEOUT_MS = 4500;
const templateFilesCache = new Map<string, { files: StarterTemplateFile[]; expiresAt: number }>();

export function clearStarterTemplateCache() {
  templateFilesCache.clear();
}

function shouldUseTemplateCache(): boolean {
  return typeof window !== 'undefined' && process.env.NODE_ENV !== 'test';
}

export const selectStarterTemplate = async (options: { message: string; model?: string; provider?: ProviderInfo }) => {
  const { message } = options;

  // Information requests can use research tools in Build mode without initializing a project.
  const informationRequest =
    /^\s*(?:(?:please|can you|could you)\s+)*(?:find|search|look up|research|explain|tell me|what|where|when|why|how|which|who)\b/i.test(
      message,
    );

  const buildRequest = /\b(?:build|create|implement|develop|design|code|make|add)\b/i.test(message);

  if (informationRequest && !buildRequest) {
    return { template: 'blank', title: message.trim().slice(0, 100) };
  }

  const requestedFrameworks: [RegExp, string][] = [
    [/\bnext\.?js\b/i, /\bshadcn\b/i.test(message) ? 'NextJS Shadcn' : 'blank'],
    [/\bshadcn\b/i, 'Vite Shadcn'],
    [/\bastro\b/i, 'Basic Astro'],
    [/\bexpo\b/i, 'Expo App'],
    [/\bremix\b/i, 'Remix Typescript'],
    [/\bqwik\b/i, 'Qwik Typescript'],
    [/\bsvelte(?:kit)?\b/i, 'Sveltekit'],
    [/\bvue(?:\.js)?\b/i, 'Vue'],
    [/\bangular\b/i, 'Angular'],
    [/\bsolid(?:js)?\b/i, 'SolidJS'],
    [/\breact\b/i, 'Vite React'],
  ];

  const requestedTemplate = requestedFrameworks.find(([pattern]) => pattern.test(message));

  if (requestedTemplate) {
    return { template: requestedTemplate[1], title: message.trim().slice(0, 100) };
  }

  const simpleTask = /\b(script|snippet|one[- ]off|quick calculation|simple command)\b/i.test(message);

  return {
    template: simpleTask ? 'blank' : 'Vite React',
    title: message.trim().slice(0, 100) || 'Untitled Project',
  };
};

const getGitHubRepoContent = async (repoName: string, signal?: AbortSignal): Promise<StarterTemplateFile[]> => {
  if (shouldUseTemplateCache()) {
    const cached = templateFilesCache.get(repoName);

    if (cached && cached.expiresAt > Date.now()) {
      return cached.files;
    }
  }

  const controller = new AbortController();

  const timeoutId = setTimeout(
    () => controller.abort(new Error('Starter template fetch timed out')),
    TEMPLATE_FETCH_TIMEOUT_MS,
  );

  const forwardAbort = () => controller.abort(signal?.reason);

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
    }

    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    // Instead of directly fetching from GitHub, use our own API endpoint as a proxy
    const response = await fetch(`/api/github-template?repo=${encodeURIComponent(repoName)}`, {
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // Our API will return the files in the format we need
    const files = (await response.json()) as StarterTemplateFile[];

    if (shouldUseTemplateCache() && Array.isArray(files) && files.length > 0) {
      templateFilesCache.set(repoName, { files, expiresAt: Date.now() + TEMPLATE_CACHE_TTL_MS });
    }

    return files;
  } catch (error) {
    console.error('Error fetching release contents:', error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', forwardAbort);
  }
};

export async function getTemplates(templateName: string, title?: string, signal?: AbortSignal) {
  const template = STARTER_TEMPLATES.find((t) => t.name == templateName);

  if (!template) {
    return null;
  }

  const githubRepo = template.githubRepo;

  let files: StarterTemplateFile[];

  try {
    files = await getGitHubRepoContent(githubRepo, signal);
  } catch (error) {
    const instantFallback = !signal?.aborted ? getInstantStarterFiles(template.name) : null;

    if (!instantFallback) {
      throw error;
    }

    console.warn(`Using instant built-in starter for "${template.name}" after remote fetch error:`, error);
    files = instantFallback;
  }

  if (!files.length) {
    const instantFallback = !signal?.aborted ? getInstantStarterFiles(template.name) : null;

    if (instantFallback) {
      files = instantFallback;
    } else {
      throw new Error('The starter template did not contain any files.');
    }
  }

  let filteredFiles = files;

  /*
   * ignoring common unwanted files
   * exclude    .git
   */
  filteredFiles = filteredFiles.filter((x) => x.path !== '.git' && !x.path.startsWith('.git/'));

  /*
   * exclude    lock files
   * WE NOW INCLUDE LOCK FILES FOR IMPROVED INSTALL TIMES
   */
  {
    /*
     *const comminLockFiles = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'];
     *filteredFiles = filteredFiles.filter((x) => comminLockFiles.includes(x.name) == false);
     */
  }

  // exclude    .bolt
  filteredFiles = filteredFiles.filter((x) => x.path.startsWith('.bolt') == false);

  // check for ignore file in .bolt folder
  const templateIgnoreFile = files.find((x) => x.path.startsWith('.bolt') && x.name == 'ignore');

  const filesToImport = {
    files: filteredFiles,
    ignoreFile: [] as typeof filteredFiles,
  };

  if (templateIgnoreFile) {
    // redacting files specified in ignore file
    const ignorepatterns = templateIgnoreFile.content.split('\n').map((x) => x.trim());
    const ig = ignore().add(ignorepatterns);

    // filteredFiles = filteredFiles.filter(x => !ig.ignores(x.path))
    const ignoredFiles = filteredFiles.filter((x) => ig.ignores(x.path));

    filesToImport.files = filteredFiles;
    filesToImport.ignoreFile = ignoredFiles;
  }

  const assistantMessage = `
NovaBuilder is initializing your project with the required files using the ${template.name} template.
<boltArtifact id="imported-files" title="${title || 'Create initial files'}" type="bundled">
${filesToImport.files
  .map(
    (file) =>
      `<boltAction type="file" filePath="${file.path}">
${file.content}
</boltAction>`,
  )
  .join('\n')}
</boltArtifact>
`;

  const commandActions = createCommandActionsString(await detectProjectCommands(filesToImport.files));

  const setupMessage = commandActions
    ? `<boltArtifact id="project-setup" title="Project Setup" type="bundled">${commandActions}\n</boltArtifact>`
    : '';

  let userMessage = ``;

  const templatePromptFile = files.filter((x) => x.path.startsWith('.bolt')).find((x) => x.name == 'prompt');

  if (templatePromptFile) {
    userMessage = `
TEMPLATE INSTRUCTIONS:
${templatePromptFile.content}

---
`;
  }

  if (filesToImport.ignoreFile.length > 0) {
    userMessage =
      userMessage +
      `
STRICT FILE ACCESS RULES - READ CAREFULLY:

The following files are READ-ONLY and must never be modified:
${filesToImport.ignoreFile.map((file) => `- ${file.path}`).join('\n')}

Permitted actions:
✓ Import these files as dependencies
✓ Read from these files
✓ Reference these files

Strictly forbidden actions:
❌ Modify any content within these files
❌ Delete these files
❌ Rename these files
❌ Move these files
❌ Create new versions of these files
❌ Suggest changes to these files

Any attempt to modify these protected files will result in immediate termination of the operation.

If you need to make changes to functionality, create new files instead of modifying the protected ones listed above.
---
`;
  }

  const manifestSummary = buildStarterManifestSummary(filesToImport.files);

  userMessage += `
---
${manifestSummary}
Use project_read_file (numbered: true) only for files you need to patch with project_replace_lines, and use project_write_file to write complete files directly.
---
Now that the Template is imported please continue with my original request

The user's original prompt is authorization to complete the requested work. Record a brief plan with observable completion criteria, then implement it now. Do not stop after a plan, ask whether to proceed, or wait for another user message. Implement clean, responsive, production-ready UI with real interactive state, inspect or install dependencies if needed, start the app, and run relevant checks. Repair failures and continue until the requested app is implemented, verified, and running.
`;

  return {
    assistantMessage,
    setupMessage,
    userMessage,
    files: filesToImport.files,
  };
}
