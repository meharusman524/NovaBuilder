import { generateId, type UIMessage } from 'ai';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'react-toastify';
import { ClientOnly } from 'remix-utils/client-only';
import { BaseChat } from '~/components/chat/BaseChat';
import { Chat } from '~/components/chat/Chat.client';
import { LoadingOverlay } from '~/components/ui/LoadingOverlay';
import { useGit } from '~/lib/hooks/useGit';
import { useChatHistory } from '~/lib/persistence';
import { createMessage } from '~/lib/persistence/messageMigration';
import {
  MAX_FILES,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_TOTAL_BYTES,
  isLikelyBinaryPath,
  shouldIncludeFile,
  yieldToMain,
} from '~/utils/fileUtils';
import { createCommandsMessage, detectProjectCommands, escapeBoltTags } from '~/utils/projectCommands';

export function GitUrlImport() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { ready: historyReady, importChat } = useChatHistory();
  const { ready: gitReady, gitClone } = useGit();
  const [imported, setImported] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);

  const importRepo = async (repoUrl?: string) => {
    if (!gitReady || !historyReady || !repoUrl) {
      return;
    }

    setImportError(null);
    setLoading(true);

    try {
      const { workdir, data } = await gitClone(repoUrl);

      if (importChat) {
        const filePaths = Object.keys(data).filter(
          (filePath) => shouldIncludeFile(filePath) && !isLikelyBinaryPath(filePath),
        );

        const textDecoder = new TextDecoder('utf-8', { fatal: false });
        const fileContents: Array<{ path: string; content: string }> = [];

        let totalBytes = 0;

        for (let index = 0; index < filePaths.length; index++) {
          if (fileContents.length >= MAX_FILES) {
            break;
          }

          const filePath = filePaths[index];
          const { data: content, encoding } = data[filePath];

          const decoded =
            encoding === 'utf8' ? content : content instanceof Uint8Array ? textDecoder.decode(content) : '';

          if (!decoded || decoded.length > MAX_IMPORT_FILE_BYTES) {
            continue;
          }

          if (totalBytes + decoded.length > MAX_IMPORT_TOTAL_BYTES) {
            break;
          }

          totalBytes += decoded.length;
          fileContents.push({ path: filePath, content: decoded });

          if ((index + 1) % 24 === 0) {
            await yieldToMain();
          }
        }

        const commands = await detectProjectCommands(fileContents);
        const commandsMessage = createCommandsMessage(commands);

        const filesMessage = createMessage({
          role: 'assistant',
          id: generateId(),
          text: `Cloning the repo ${repoUrl} into ${workdir}
<boltArtifact id="imported-files" title="Git Cloned Files"  type="bundled">
${fileContents
  .map(
    (file) =>
      `<boltAction type="file" filePath="${file.path}">
${escapeBoltTags(file.content)}
</boltAction>`,
  )
  .join('\n')}
</boltArtifact>`,
        }) as UIMessage;

        const messages: UIMessage[] = [filesMessage];

        if (commandsMessage) {
          messages.push(
            createMessage({
              role: 'user',
              id: generateId(),
              text: 'Setup the codebase and Start the application',
            }) as UIMessage,
          );
          messages.push(commandsMessage);
        }

        await importChat(`Git Project:${repoUrl.split('/').slice(-1)[0]}`, messages, { gitUrl: repoUrl });
        setLoading(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to import repository';
      console.error('Error during import:', error);
      toast.error(message);
      setImportError(message);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!historyReady || !gitReady || imported) {
      return;
    }

    const url = searchParams.get('url');

    if (!url) {
      navigate('/', { replace: true });
      return;
    }

    setImported(true);
    void importRepo(url);
  }, [searchParams, historyReady, gitReady, imported, navigate]);

  return (
    <ClientOnly fallback={<BaseChat />}>
      {() => (
        <>
          <Chat />
          {loading && <LoadingOverlay message="Please wait while we clone the repository..." />}
          {importError && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
              <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-[#120e24] p-6 text-white shadow-2xl space-y-4">
                <h2 className="text-base font-semibold text-red-300">Repository Import Failed</h2>
                <p className="text-sm text-gray-300 break-words">{importError}</p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => navigate('/', { replace: true })}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-gray-100 cursor-pointer"
                  >
                    Go Home
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = searchParams.get('url') || undefined;
                      void importRepo(url);
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
                  >
                    Retry Import
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </ClientOnly>
  );
}
