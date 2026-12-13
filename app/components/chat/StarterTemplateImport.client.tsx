import type { UIMessage } from 'ai';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { LoadingOverlay } from '~/components/ui/LoadingOverlay';
import { db, openDatabase } from '~/lib/persistence';
import { createChatFromMessages, getMessagesByUrlIdRaw, setSnapshot } from '~/lib/persistence/db';
import { createMessage } from '~/lib/persistence/messageMigration';
import type { FileMap } from '~/lib/stores/files';
import { STARTER_TEMPLATES, WORK_DIR } from '~/utils/constants';
import { getTemplates } from '~/utils/selectStarterTemplate';

export function StarterTemplateImport() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const templateName = searchParams.get('template');
  const blueprintId = searchParams.get('blueprint');
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);

    let cancelled = false;
    setError(undefined);

    void (async () => {
      try {
        const database = db ?? (await openDatabase());

        if (!database) {
          throw new Error('Project storage is unavailable. Enable chat persistence and try again.');
        }

        let chatTitle = '';
        let userPromptText = '';
        let assistantText = '';
        let setupText = '';
        let projectFiles: { path: string; content: string }[] = [];

        if (blueprintId) {
          const { buildBlueprintStarterPayload } = await import('~/components/templates/blueprintFiles');
          const payload = await buildBlueprintStarterPayload(blueprintId);

          if (!payload) {
            throw new Error('Choose a starter template from the homepage.');
          }

          chatTitle = `${payload.spec.title} demo`;
          userPromptText = `Launch the ${payload.spec.title} live demo.`;
          assistantText = payload.assistantMessage;
          setupText = payload.setupMessage;
          projectFiles = payload.files;
        } else {
          const template = STARTER_TEMPLATES.find((item) => item.name === templateName);

          if (!template) {
            throw new Error('Choose a starter template from the homepage.');
          }

          const result = await getTemplates(template.name, `${template.label} starter`, controller.signal);

          if (cancelled) {
            return;
          }

          if (controller.signal.aborted) {
            throw new Error('Loading the starter template timed out. Please try again.');
          }

          if (!result) {
            throw new Error('The starter template could not be loaded.');
          }

          chatTitle = `${template.label} starter`;
          userPromptText = `Start a blank ${template.label} app.`;
          assistantText = result.assistantMessage;
          setupText = result.setupMessage;
          projectFiles = result.files;
        }

        if (cancelled) {
          return;
        }

        /*
         * Persist the files and setup actions before navigating; the chat replays
         * them to initialize the project without needing an AI response.
         */

        const userMessage = createMessage({ role: 'user', text: userPromptText });
        const assistantMessage = createMessage({ role: 'assistant', text: assistantText });

        const setupMessage = setupText ? createMessage({ role: 'assistant', text: setupText }) : undefined;

        const starterMessages = [userMessage, assistantMessage, ...(setupMessage ? [setupMessage] : [])];

        const urlId = await createChatFromMessages(database, chatTitle, starterMessages as UIMessage[]);

        const chat = await getMessagesByUrlIdRaw(database, urlId);

        if (!chat) {
          throw new Error('The starter project was created but could not be loaded. Please try again.');
        }

        /*
         * Starter files are the initial state of this project. Persisting them
         * as a snapshot ensures they are restored after chat navigation resets
         * the WebContainer, even if the parser's initial file events race its
         * lifecycle.
         */
        const snapshotFiles: FileMap = {};

        for (const file of projectFiles) {
          const filePath = `${WORK_DIR}/${file.path}`;
          const pathParts = filePath.split('/');

          for (let index = 2; index < pathParts.length - 1; index++) {
            const folderPath = pathParts.slice(0, index + 1).join('/');
            snapshotFiles[folderPath] = { type: 'folder' };
          }

          snapshotFiles[filePath] = { type: 'file', content: file.content, isBinary: false };
        }

        await setSnapshot(database, chat.id, {
          chatIndex: assistantMessage.id!,
          files: snapshotFiles,
          preserveMessagesOnRestore: true,
        });

        if (!cancelled) {
          navigate(`/chat/${urlId}`, { replace: true });
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            controller.signal.aborted
              ? 'Loading the starter template timed out. Please try again.'
              : cause instanceof Error
                ? cause.message
                : 'The starter project could not be created.',
          );
        }
      } finally {
        clearTimeout(timeout);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [templateName, blueprintId, attempt, navigate]);

  if (!error) {
    return <LoadingOverlay message="Loading starter template..." />;
  }

  return (
    <div className="relative m-auto max-w-lg rounded-2xl border border-purple-500/35 bg-[#130f28] p-6 text-white shadow-2xl">
      <h1 className="mb-2 text-lg font-semibold">Unable to start the app</h1>
      <p role="alert" className="mb-4 text-sm text-gray-300">
        {error}
      </p>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
          style={{ backgroundColor: '#6d28d9', color: '#ffffff' }}
          className="rounded-xl px-4 py-2 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
        >
          Try again
        </button>
        <a href="/" className="text-sm text-purple-300 hover:text-white transition-colors">
          Back to homepage
        </a>
      </div>
    </div>
  );
}
