import type { UIMessage } from 'ai';
import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '~/components/ui/Button';
import { logStore } from '~/lib/stores/logs'; // Assuming logStore is imported from this location
import { classNames } from '~/utils/classNames';
import { MAX_FILES, partitionImportFiles, shouldIncludeFile } from '~/utils/fileUtils';
import { createChatFromFolder } from '~/utils/folderImport';

interface ImportFolderButtonProps {
  className?: string;
  importChat?: (description: string, messages: UIMessage[]) => Promise<void>;
}

export const ImportFolderButton: React.FC<ImportFolderButtonProps> = ({ className, importChat }) => {
  const [isLoading, setIsLoading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const allFiles = Array.from(e.target.files || []);

    const filteredFiles = allFiles.filter((file) => {
      const path = file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name;
      return shouldIncludeFile(path);
    });

    if (filteredFiles.length === 0) {
      const error = new Error('No valid files found');
      logStore.logError('File import failed - no valid files', error, { folderName: 'Unknown Folder' });
      toast.error('No files found in the selected folder');
      e.target.value = '';

      return;
    }

    const folderName = filteredFiles[0]?.webkitRelativePath?.split('/')[0] || 'Unknown Folder';
    const filesToProcess = filteredFiles.length > MAX_FILES ? filteredFiles.slice(0, MAX_FILES) : filteredFiles;

    if (filteredFiles.length > MAX_FILES) {
      toast.warning(
        `Large folder detected (${filteredFiles.length.toLocaleString()} files). Importing the first ${MAX_FILES.toLocaleString()} source files to keep the workspace responsive.`,
      );
    }

    setIsLoading(true);

    const loadingToast = toast.loading(`Importing ${folderName}...`);

    try {
      const { textFiles, binaryFilePaths, skippedOversizedPaths } = await partitionImportFiles(filesToProcess);

      if (textFiles.length === 0) {
        const error = new Error('No readable text files found');
        logStore.logError('File import failed - no text files', error, { folderName });
        toast.error('No readable text files found in the selected folder');

        return;
      }

      const skippedList = [...binaryFilePaths, ...skippedOversizedPaths];

      if (skippedList.length > 0) {
        logStore.logWarning('Skipping binary or oversized files during import', {
          folderName,
          binaryCount: binaryFilePaths.length,
          oversizedCount: skippedOversizedPaths.length,
        });
        toast.info(`Skipped ${skippedList.length} binary/large file${skippedList.length === 1 ? '' : 's'}`);
      }

      const messages = await createChatFromFolder(textFiles, skippedList, folderName);

      if (importChat) {
        await importChat(folderName, [...messages]);
      }

      logStore.logSystem('Folder imported successfully', {
        folderName,
        textFileCount: textFiles.length,
        binaryFileCount: binaryFilePaths.length,
        oversizedFileCount: skippedOversizedPaths.length,
      });
      toast.success('Folder imported successfully');
    } catch (error) {
      logStore.logError('Failed to import folder', error, { folderName });
      console.error('Failed to import folder:', error);
      toast.error(error instanceof Error ? `Failed to import folder: ${error.message}` : 'Failed to import folder');
    } finally {
      setIsLoading(false);
      toast.dismiss(loadingToast);
      e.target.value = ''; // Reset file input
    }
  };

  return (
    <>
      <input
        type="file"
        id="folder-import"
        className="hidden"
        webkitdirectory=""
        directory=""
        onChange={handleFileChange}
        {...({} as any)}
      />
      <Button
        onClick={() => {
          const input = document.getElementById('folder-import');
          input?.click();
        }}
        title="Import Folder"
        variant="default"
        size="lg"
        className={classNames(
          'gap-2 bg-bolt-elements-background-depth-1',
          'text-bolt-elements-textPrimary',
          'hover:bg-bolt-elements-background-depth-2',
          'border border-bolt-elements-borderColor',
          'h-10 px-4 py-2 min-w-[120px] justify-center',
          'transition-all duration-200 ease-in-out',
          className,
        )}
        disabled={isLoading}
      >
        <span className="i-ph:upload-simple w-4 h-4" />
        {isLoading ? 'Importing...' : 'Import Folder'}
      </Button>
    </>
  );
};
