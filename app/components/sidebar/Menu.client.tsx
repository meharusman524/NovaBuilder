import { useStore } from '@nanostores/react';
import { motion, type Variants } from 'framer-motion';
import {
  BookOpenText,
  CheckSquare,
  Clock,
  Cpu,
  Folder,
  Folders,
  Home,
  Info,
  LayoutGrid,
  PanelLeftClose,
  PlusCircle,
  Search,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import { Activity, memo, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'react-toastify';
import { HistoryItem } from './HistoryItem';
import { binDates } from './date-binning';
import { ControlPanel } from '~/components/@settings/core/ControlPanel';
import type { TabType } from '~/components/@settings/core/types';
import { BlogStudioModal } from '~/components/blog/BlogStudioModal';
import { loadTranscript, transcriptModule } from '~/components/chat/load-transcript';
import { ModelsModal } from '~/components/models/ModelsModal';
import { TemplatesModal, type TemplateFilter } from '~/components/templates/TemplatesModal';
import { Button } from '~/components/ui/Button';
import { Dialog, DialogButton, DialogDescription, DialogRoot, DialogTitle } from '~/components/ui/Dialog';
import { SettingsButton } from '~/components/ui/SettingsButton';
import { ThemeSwitch } from '~/components/ui/ThemeSwitch';
import { useSearchFilter } from '~/lib/hooks/useSearchFilter';
import { prefetchComponent } from '~/lib/performance/prefetch';
import {
  db,
  deleteById,
  getAllChatRecords,
  chatId,
  getChatHistoryTitle,
  invalidateChatCache,
  migrateChatMessages,
  openDatabase,
  type ChatHistoryEntry,
  useChatHistory,
} from '~/lib/persistence';
import {
  backupChatRecordsMetadata,
  clearActiveCrashRecovery,
  loadActiveCrashRecovery,
  loadBackupChatRecordsMetadata,
  markCrashRecoveryCommitted,
} from '~/lib/persistence/crashRecovery';
import { chatStore } from '~/lib/stores/chat';
import { DEFAULT_AVATAR, profileStore } from '~/lib/stores/profile';
import { requestCloseProject } from '~/lib/stores/projectExitGuard';
import { setSidebarOpen, sidebarOpenStore } from '~/lib/stores/sidebar';
import { workbenchStore } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';
import { cubicEasingFn } from '~/utils/easings';

const menuVariants = {
  closed: {
    opacity: 0,
    visibility: 'hidden',
    x: '-110%',
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
  open: {
    opacity: 1,
    visibility: 'initial',
    x: 0,
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
} satisfies Variants;

const chatSearchFields = ['description'] satisfies (keyof ChatHistoryEntry)[];

type DialogContent =
  { type: 'delete'; item: ChatHistoryEntry } | { type: 'bulkDelete'; items: ChatHistoryEntry[] } | null;

function CurrentDateTime() {
  const [dateTime, setDateTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setDateTime(new Date());
    }, 60000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-2 px-4 py-2 text-xs text-gray-400 border-b border-white/[0.08] bg-[#100c22]">
      <Clock size={13} className="text-purple-300/80 shrink-0" />
      <div className="flex gap-2">
        <span>{dateTime.toLocaleDateString()}</span>
        <span>{dateTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}

interface ChatHistoryListProps {
  items: ChatHistoryEntry[];
  activeChatId: string | undefined;
  selectionMode: boolean;
  selectedItems: string[];
  onToggleSelection: (id: string) => void;
  onDelete: (content: DialogContent) => void;
  onHistoryChange: () => void;
  onOpen: () => void;
}

const ChatHistoryList = memo(
  ({
    items,
    activeChatId,
    selectionMode,
    selectedItems,
    onToggleSelection,
    onDelete,
    onHistoryChange,
    onOpen,
  }: ChatHistoryListProps) => {
    const { duplicateCurrentChat, exportChat } = useChatHistory({ loadHistory: false });

    return binDates(items).map(({ category, items }) => (
      <div key={category} className="mt-2 first:mt-0 space-y-1">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-bolt-elements-textTertiary sticky top-0 z-1 bg-bolt-elements-background-depth-1/95 backdrop-blur-sm px-3 py-1">
          {category}
        </div>
        <div className="space-y-0.5 pr-1">
          {items.map((item) => (
            <HistoryItem
              key={item.id}
              item={item}
              activeChatId={activeChatId}
              exportChat={exportChat}
              onDelete={() => onDelete({ type: 'delete', item })}
              onOpen={onOpen}
              onDuplicate={async () => {
                await duplicateCurrentChat(item.id);
                onHistoryChange();
              }}
              selectionMode={selectionMode}
              isSelected={selectedItems.includes(item.id)}
              onToggleSelection={onToggleSelection}
            />
          ))}
        </div>
      </div>
    ));
  },
);

export const Menu = () => {
  const navigate = useNavigate();
  const activeChatId = useStore(chatId);
  const chat = useStore(chatStore);
  const workbenchFiles = useStore(workbenchStore.files);
  const isSidebarRailOpen = useStore(sidebarOpenStore);
  const menuRef = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<ChatHistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [dialogContent, setDialogContent] = useState<DialogContent>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [templatesInitialFilter, setTemplatesInitialFilter] = useState<TemplateFilter>('all');
  const [isModelsOpen, setIsModelsOpen] = useState(false);
  const [modelsInitialSection, setModelsInitialSection] = useState<'local' | 'cloud'>('local');
  const [isBlogStudioOpen, setIsBlogStudioOpen] = useState(false);
  const [blogStudioInitialTopic, setBlogStudioInitialTopic] = useState<string | undefined>(undefined);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<TabType>();
  const profile = useStore(profileStore);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const closeSidebar = useCallback(() => setOpen(false), []);

  const hasActiveProject = chat.started || Object.keys(workbenchFiles).length > 0;

  const { filteredItems: filteredList, handleSearchChange } = useSearchFilter({
    items: list,
    searchFields: chatSearchFields,
  });

  const loadEntries = useCallback(async () => {
    try {
      const database = db ?? (await openDatabase());

      if (!database) {
        const backupEntries = loadBackupChatRecordsMetadata().map((item) => ({
          id: item.id,
          urlId: item.urlId || item.id,
          timestamp: item.timestamp,
          description: item.description,
        }));

        if (backupEntries.length > 0) {
          setList(backupEntries);
        }

        return;
      }

      const records = await getAllChatRecords(database);
      backupChatRecordsMetadata(records);

      const publicIds = new Set(records.map((item) => item.urlId));

      const entries: ChatHistoryEntry[] = records
        .filter((item) => item.messages?.length > 0)
        .map((item) => ({
          id: item.id,
          urlId: item.urlId || item.id,
          useRecordId: !item.urlId && publicIds.has(item.id),
          timestamp: item.timestamp,
          description: item.description?.trim() ? item.description : getChatHistoryTitle(migrateChatMessages(item)),
        }));

      const seenIds = new Set(entries.map((entry) => entry.id));

      for (const backup of loadBackupChatRecordsMetadata()) {
        if (!seenIds.has(backup.id) && backup.messages && backup.messages.length > 0) {
          entries.push({
            id: backup.id,
            urlId: backup.urlId || backup.id,
            timestamp: backup.timestamp,
            description: backup.description,
          });
        }
      }

      setList(entries);
    } catch (error) {
      const backupEntries = loadBackupChatRecordsMetadata().map((item) => ({
        id: item.id,
        urlId: item.urlId || item.id,
        timestamp: item.timestamp,
        description: item.description,
      }));

      if (backupEntries.length > 0) {
        setList(backupEntries);
        toast.warning('Loaded cached project list after database read issue.');
      } else {
        toast.error(error instanceof Error ? error.message : 'Unable to load saved projects');
      }
    }
  }, []);

  const deleteChat = useCallback(async (id: string): Promise<void> => {
    const database = db ?? (await openDatabase());

    if (!database) {
      throw new Error('Database not available');
    }

    try {
      const snapshotKey = `snapshot:${id}`;
      localStorage.removeItem(snapshotKey);

      const activeRecovery = loadActiveCrashRecovery();

      if (activeRecovery?.chatId === id) {
        clearActiveCrashRecovery();
      }
    } catch (snapshotError) {
      console.error(`Error deleting snapshot for chat ${id}:`, snapshotError);
    }

    await deleteById(database, id);
    invalidateChatCache();
    console.log('Successfully deleted chat:', id);
  }, []);

  const deleteItem = useCallback(
    (event: React.UIEvent, item: ChatHistoryEntry) => {
      event.preventDefault();
      event.stopPropagation();

      console.log('Attempting to delete chat:', { id: item.id, description: item.description });

      deleteChat(item.id)
        .then(() => {
          toast.success('Chat deleted successfully', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          loadEntries();

          if (chatId.get() === item.id) {
            console.log('Navigating away from deleted chat');
            window.location.pathname = '/';
          }
        })
        .catch((error) => {
          console.error('Failed to delete chat:', error);
          toast.error('Failed to delete conversation', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          loadEntries();
        });
    },
    [loadEntries, deleteChat],
  );

  const deleteSelectedItems = useCallback(
    async (itemsToDeleteIds: string[]) => {
      if (itemsToDeleteIds.length === 0) {
        console.log('Bulk delete skipped: No items to delete.');
        return;
      }

      console.log(`Starting bulk delete for ${itemsToDeleteIds.length} chats`, itemsToDeleteIds);

      let deletedCount = 0;

      const errors: string[] = [];
      const currentChatId = chatId.get();

      let shouldNavigate = false;

      for (const id of itemsToDeleteIds) {
        try {
          await deleteChat(id);
          deletedCount++;

          if (id === currentChatId) {
            shouldNavigate = true;
          }
        } catch (error) {
          console.error(`Error deleting chat ${id}:`, error);
          errors.push(id);
        }
      }

      if (errors.length === 0) {
        toast.success(`${deletedCount} chat${deletedCount === 1 ? '' : 's'} deleted successfully`);
      } else {
        toast.warning(`Deleted ${deletedCount} of ${itemsToDeleteIds.length} chats. ${errors.length} failed.`, {
          autoClose: 5000,
        });
      }

      await loadEntries();

      setSelectedItems([]);
      setSelectionMode(false);

      if (shouldNavigate) {
        console.log('Navigating away from deleted chat');
        window.location.pathname = '/';
      }
    },
    [deleteChat, loadEntries],
  );

  const closeDialog = () => {
    setDialogContent(null);
  };

  const toggleSelectionMode = () => {
    setSelectionMode(!selectionMode);

    if (selectionMode) {
      setSelectedItems([]);
    }
  };

  const toggleItemSelection = useCallback((id: string) => {
    setSelectedItems((prev) => {
      const newSelectedItems = prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id];
      console.log('Selected items updated:', newSelectedItems);

      return newSelectedItems;
    });
  }, []);

  const handleBulkDeleteClick = useCallback(() => {
    if (selectedItems.length === 0) {
      toast.info('Select at least one chat to delete');
      return;
    }

    const selectedChats = list.filter((item) => selectedItems.includes(item.id));

    if (selectedChats.length === 0) {
      toast.error('Could not find selected chats');
      return;
    }

    setDialogContent({ type: 'bulkDelete', items: selectedChats });
  }, [selectedItems, list]);

  const selectAll = useCallback(() => {
    const allFilteredIds = filteredList.map((item) => item.id);
    setSelectedItems((prev) => {
      const allFilteredAreSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => prev.includes(id));

      if (allFilteredAreSelected) {
        const newSelectedItems = prev.filter((id) => !allFilteredIds.includes(id));
        console.log('Deselecting all filtered items. New selection:', newSelectedItems);

        return newSelectedItems;
      } else {
        const newSelectedItems = [...new Set([...prev, ...allFilteredIds])];
        console.log('Selecting all filtered items. New selection:', newSelectedItems);

        return newSelectedItems;
      }
    });
  }, [filteredList]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries, activeChatId]);

  useEffect(() => {
    if (open) {
      void loadEntries();
    }
  }, [open, loadEntries, activeChatId]);

  useEffect(() => {
    if (open && list.length > 0 && !transcriptModule.get().component) {
      prefetchComponent(() => loadTranscript().catch(() => undefined));
    }
  }, [open, list.length]);

  useEffect(() => {
    if (!open && selectionMode) {
      console.log('Sidebar closed, preserving selection state');
    }
  }, [open, selectionMode]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#starter-templates') {
      setIsTemplatesOpen(true);
    }
  }, []);

  useEffect(() => {
    const handleOpenGitHubSettings = () => {
      setSettingsInitialTab('github');
      setIsSettingsOpen(true);
      setIsTemplatesOpen(false);
      setIsModelsOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(false);
    };

    const handleOpenProfileSettings = () => {
      setSettingsInitialTab('profile');
      setIsSettingsOpen(true);
      setIsTemplatesOpen(false);
      setIsModelsOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(false);
    };

    const handleOpenSettingsTab = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: TabType }>).detail;
      setSettingsInitialTab(detail?.tab);
      setIsSettingsOpen(true);
      setIsTemplatesOpen(false);
      setIsModelsOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(false);
    };

    const handleOpenTemplates = (event: Event) => {
      const detail = (event as CustomEvent<{ filter?: TemplateFilter }>).detail;
      setTemplatesInitialFilter(detail?.filter || 'all');
      setIsTemplatesOpen(true);
      setIsSettingsOpen(false);
      setIsModelsOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(false);
    };

    const handleOpenModels = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: 'local' | 'cloud' }>).detail;
      setModelsInitialSection(detail?.section || 'local');
      setIsModelsOpen(true);
      setIsSettingsOpen(false);
      setIsTemplatesOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(false);
    };

    const handleOpenBlogStudio = (event: Event) => {
      const detail = (event as CustomEvent<{ topic?: string }>).detail;
      setBlogStudioInitialTopic(detail?.topic?.trim() || undefined);
      setIsBlogStudioOpen(true);
      setIsSettingsOpen(false);
      setIsTemplatesOpen(false);
      setIsModelsOpen(false);
      setIsAboutOpen(false);
      setOpen(false);
    };

    const handleOpenProjects = () => {
      setIsSettingsOpen(false);
      setIsTemplatesOpen(false);
      setIsModelsOpen(false);
      setIsBlogStudioOpen(false);
      setOpen(true);
      void loadEntries();
    };

    const handleOpenAbout = () => {
      setIsBlogStudioOpen(false);
      setIsAboutOpen(true);
      setOpen(false);
    };

    document.addEventListener('open-github-settings', handleOpenGitHubSettings);
    document.addEventListener('open-profile-settings', handleOpenProfileSettings);
    document.addEventListener('open-settings-tab', handleOpenSettingsTab);
    document.addEventListener('open-templates', handleOpenTemplates);
    document.addEventListener('open-models', handleOpenModels);
    document.addEventListener('open-blog-studio', handleOpenBlogStudio);
    document.addEventListener('open-projects', handleOpenProjects);
    document.addEventListener('open-about', handleOpenAbout);

    return () => {
      document.removeEventListener('open-github-settings', handleOpenGitHubSettings);
      document.removeEventListener('open-profile-settings', handleOpenProfileSettings);
      document.removeEventListener('open-settings-tab', handleOpenSettingsTab);
      document.removeEventListener('open-templates', handleOpenTemplates);
      document.removeEventListener('open-models', handleOpenModels);
      document.removeEventListener('open-blog-studio', handleOpenBlogStudio);
      document.removeEventListener('open-projects', handleOpenProjects);
      document.removeEventListener('open-about', handleOpenAbout);
    };
  }, [loadEntries]);

  const handleSettingsClick = (tab?: TabType) => {
    setSettingsInitialTab(tab);
    setIsSettingsOpen(true);
    setIsTemplatesOpen(false);
    setIsModelsOpen(false);
    setIsBlogStudioOpen(false);
    setOpen(false);
  };

  const handleSettingsClose = () => {
    setIsSettingsOpen(false);
    setSettingsInitialTab(undefined);
  };

  const handleTemplatesClick = () => {
    setOpen(false);
    setIsSettingsOpen(false);
    setIsModelsOpen(false);
    setIsBlogStudioOpen(false);
    setTemplatesInitialFilter('all');
    setIsTemplatesOpen(true);
  };

  const handleBlogStudioClick = () => {
    setOpen(false);
    setIsSettingsOpen(false);
    setIsTemplatesOpen(false);
    setIsModelsOpen(false);
    setBlogStudioInitialTopic(undefined);
    setIsBlogStudioOpen(true);
  };

  const handleModelsClick = () => {
    setOpen(false);
    setIsSettingsOpen(false);
    setIsTemplatesOpen(false);
    setIsBlogStudioOpen(false);
    setIsModelsOpen(true);
  };

  const handleTerminalClick = () => {
    setOpen(false);

    const isInChat = typeof window !== 'undefined' && window.location.pathname.startsWith('/chat');

    if (hasActiveProject || isInChat) {
      workbenchStore.showWorkbench.set(true);
      workbenchStore.currentView.set('code');
      workbenchStore.toggleTerminal(true);

      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('open-terminal'));
      }
    } else {
      toast.info('Start or open a project to launch the workspace terminal.');
    }
  };

  const setDialogContentWithLogging = useCallback((content: DialogContent) => {
    console.log('Setting dialog content:', content);
    setDialogContent(content);
  }, []);

  const navItemClass = (isActive: boolean) =>
    classNames(
      'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 text-left cursor-pointer',
      isActive
        ? 'bg-gradient-to-r from-[#4c2889] to-[#2e1a5b] text-white shadow-md shadow-purple-950/50 border border-purple-400/25'
        : 'bg-transparent text-gray-400 hover:text-gray-100 hover:bg-white/[0.05] border border-transparent',
    );

  return (
    <>
      {/* Left Navigation Rail (active workspace view) */}
      {chat.started && isSidebarRailOpen && (
        <aside
          aria-label="Primary navigation"
          className={classNames(
            'flex fixed top-12 left-0 bottom-0 w-[210px] z-sidebar',
            'flex-col justify-between p-3.5 border-r border-white/[0.06]',
            'bg-[#0c0a1a] select-none shadow-xl lg:shadow-none',
          )}
        >
          <nav className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                requestCloseProject(() => {
                  setOpen(false);
                  chatStore.setKey('started', false);
                  navigate('/');
                });
              }}
              className={navItemClass(
                !chat.started &&
                  !open &&
                  !isTemplatesOpen &&
                  !isBlogStudioOpen &&
                  !isModelsOpen &&
                  !isSettingsOpen &&
                  !isAboutOpen,
              )}
            >
              <Home size={17} className="shrink-0 text-gray-400" />
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen((prev) => !prev);
                void loadEntries();
              }}
              className={navItemClass(open)}
            >
              <Folder size={17} className={classNames('shrink-0', open ? 'text-purple-300' : 'text-gray-400')} />
              <span>Projects</span>
            </button>

            <button type="button" onClick={handleTemplatesClick} className={navItemClass(isTemplatesOpen)}>
              <LayoutGrid
                size={17}
                className={classNames('shrink-0', isTemplatesOpen ? 'text-purple-300' : 'text-gray-400')}
              />
              <span>Templates</span>
            </button>

            <button type="button" onClick={handleBlogStudioClick} className={navItemClass(isBlogStudioOpen)}>
              <BookOpenText
                size={17}
                className={classNames('shrink-0', isBlogStudioOpen ? 'text-purple-300' : 'text-gray-400')}
              />
              <span>Blog Studio</span>
            </button>

            <button type="button" onClick={handleModelsClick} className={navItemClass(isModelsOpen)}>
              <Cpu size={17} className={classNames('shrink-0', isModelsOpen ? 'text-purple-300' : 'text-gray-400')} />
              <span>Models</span>
            </button>

            <button type="button" onClick={handleTerminalClick} className={navItemClass(false)}>
              <Terminal size={17} className="shrink-0 text-gray-400" />
              <span>Terminal</span>
            </button>

            <button type="button" onClick={() => handleSettingsClick()} className={navItemClass(isSettingsOpen)}>
              <Settings
                size={17}
                className={classNames('shrink-0', isSettingsOpen ? 'text-purple-300' : 'text-gray-400')}
              />
              <span>Settings</span>
            </button>

            <button type="button" onClick={() => setIsAboutOpen(true)} className={navItemClass(isAboutOpen)}>
              <Info size={17} className={classNames('shrink-0', isAboutOpen ? 'text-purple-300' : 'text-gray-400')} />
              <span>About</span>
            </button>
          </nav>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Hide sidebar"
              aria-label="Hide sidebar"
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.04)', color: '#cbd5e1' }}
              className="w-full flex items-center gap-2.5 rounded-xl border border-white/[0.08] px-3.5 py-2 text-xs font-medium hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <PanelLeftClose size={15} className="text-gray-400 shrink-0" />
              <span>Hide sidebar</span>
            </button>
            <div className="rounded-xl border border-purple-500/25 bg-gradient-to-b from-[#1a1333] to-[#120d24] p-3 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#4f46e5] to-[#9333ea] flex items-center justify-center font-black text-sm text-white shrink-0">
                N
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-100 truncate">NovaBuilder v2.0</div>
                <div className="text-[11px] text-purple-300/70 truncate">Local AI Coding Agent</div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Collapsible Projects & Chat History Drawer */}
      <motion.div
        ref={menuRef}
        initial="closed"
        animate={open ? 'open' : 'closed'}
        variants={menuVariants}
        style={{ width: '340px' }}
        className={classNames(
          'selection-accent flex-col side-menu fixed top-12 h-[calc(100%-3rem)] rounded-r-2xl',
          chat.started && isSidebarRailOpen ? 'left-[210px]' : 'left-0',
          'bg-[#0e0b1f]/98 backdrop-blur-xl border-r border-purple-500/25',
          'shadow-[20px_0_50px_rgba(0,0,0,0.65)] text-sm z-[90]',
          isSettingsOpen || isTemplatesOpen || isModelsOpen || isBlogStudioOpen ? 'hidden' : 'flex',
          !open ? 'pointer-events-none' : 'pointer-events-auto',
        )}
      >
        <div className="h-12 flex items-center justify-between px-4 border-b border-white/[0.08] bg-[#130f28] rounded-tr-2xl">
          <div className="flex items-center gap-2">
            <Folders size={16} className="text-purple-400" />
            <span className="text-white font-semibold text-sm">My Projects ({list.length})</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-[28px] h-[28px] overflow-hidden bg-[#1a1630] text-gray-200 rounded-full shrink-0 border border-white/10">
              <img
                src={profile?.avatar || DEFAULT_AVATAR}
                alt={profile?.username || 'User'}
                className="w-full h-full object-cover"
                loading="eager"
                decoding="sync"
              />
            </div>
            <button
              type="button"
              onClick={closeSidebar}
              aria-label="Close projects drawer"
              style={{ backgroundColor: 'transparent', color: '#94a3b8' }}
              className="p-1.5 rounded-lg hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </div>
        <CurrentDateTime />
        <div className="flex-1 flex flex-col h-full w-full overflow-hidden">
          <div className="p-4 space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  requestCloseProject(() => {
                    markCrashRecoveryCommitted();
                    closeSidebar();
                    chatStore.setKey('started', false);
                    navigate('/');
                  });
                }}
                style={{ backgroundColor: '#6d28d9', color: '#ffffff' }}
                className="flex-1 flex gap-2 items-center justify-center bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] rounded-xl px-4 py-2 transition-all cursor-pointer shadow-md"
              >
                <PlusCircle size={15} />
                <span className="text-sm font-medium">New Project</span>
              </button>
              <button
                type="button"
                onClick={toggleSelectionMode}
                style={{
                  backgroundColor: selectionMode ? '#7c3aed' : '#1a1630',
                  color: selectionMode ? '#ffffff' : '#cbd5e1',
                }}
                className="flex gap-1 items-center rounded-xl px-3 py-2 transition-colors border border-white/[0.1] cursor-pointer"
                aria-label={selectionMode ? 'Exit selection mode' : 'Enter selection mode'}
              >
                {selectionMode ? <X size={15} /> : <CheckSquare size={15} />}
              </button>
            </div>
            <div className="relative w-full">
              <div className="absolute left-3 top-1/2 -translate-y-1/2">
                <Search size={14} className="text-gray-400" />
              </div>
              <input
                className="w-full bg-[#16122c] relative pl-9 pr-3 py-2 rounded-xl focus:outline-none focus:border-purple-400/60 focus:ring-2 focus:ring-purple-500/20 text-sm text-white placeholder-gray-400 border border-white/[0.1] transition-colors"
                type="search"
                placeholder="Search projects..."
                onChange={handleSearchChange}
                aria-label="Search chats"
              />
            </div>
          </div>
          <div className="flex items-center justify-between text-sm px-4 py-2">
            <div className="font-medium text-gray-300">Recent Workspaces</div>
            {selectionMode && (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={selectAll}>
                  {selectedItems.length === filteredList.length ? 'Deselect all' : 'Select all'}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleBulkDeleteClick}
                  disabled={selectedItems.length === 0}
                >
                  Delete selected
                </Button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto modern-scrollbar px-3 pb-3">
            {filteredList.length === 0 && (
              <div className="px-4 py-6 text-center text-gray-400 text-sm">
                {list.length === 0 ? 'No saved projects yet' : 'No matches found'}
              </div>
            )}
            <DialogRoot open={dialogContent !== null}>
              <Activity mode={open ? 'visible' : 'hidden'}>
                <ChatHistoryList
                  items={filteredList}
                  activeChatId={activeChatId}
                  selectionMode={selectionMode}
                  selectedItems={selectedItems}
                  onToggleSelection={toggleItemSelection}
                  onDelete={setDialogContentWithLogging}
                  onHistoryChange={loadEntries}
                  onOpen={closeSidebar}
                />
              </Activity>
              <Dialog onBackdrop={closeDialog} onClose={closeDialog}>
                {dialogContent?.type === 'delete' && (
                  <>
                    <div className="p-6 bg-bolt-elements-background-depth-2">
                      <DialogTitle className="text-bolt-elements-textPrimary">Delete Chat?</DialogTitle>
                      <DialogDescription asChild>
                        <div className="mt-2 text-sm text-bolt-elements-textSecondary">
                          <p>
                            You are about to delete{' '}
                            <span className="font-medium text-bolt-elements-textPrimary">
                              {dialogContent.item.description}
                            </span>
                          </p>
                          <p className="mt-2">Are you sure you want to delete this chat?</p>
                        </div>
                      </DialogDescription>
                    </div>
                    <div className="flex justify-end gap-3 px-6 py-4 bg-bolt-elements-background-depth-1 border-t border-bolt-elements-borderColor">
                      <DialogButton type="secondary" onClick={closeDialog}>
                        Cancel
                      </DialogButton>
                      <DialogButton
                        type="danger"
                        onClick={(event) => {
                          console.log('Dialog delete button clicked for item:', dialogContent.item);
                          deleteItem(event, dialogContent.item);
                          closeDialog();
                        }}
                      >
                        Delete
                      </DialogButton>
                    </div>
                  </>
                )}
                {dialogContent?.type === 'bulkDelete' && (
                  <>
                    <div className="p-6 bg-bolt-elements-background-depth-2">
                      <DialogTitle className="text-bolt-elements-textPrimary">Delete Selected Chats?</DialogTitle>
                      <DialogDescription asChild>
                        <div className="mt-2 text-sm text-bolt-elements-textSecondary">
                          <p>
                            You are about to delete {dialogContent.items.length}{' '}
                            {dialogContent.items.length === 1 ? 'chat' : 'chats'}:
                          </p>
                          <div className="mt-2 max-h-32 overflow-auto border border-bolt-elements-borderColor rounded-xl bg-bolt-elements-background-depth-1 p-2">
                            <ul className="list-disc pl-5 space-y-1">
                              {dialogContent.items.map((item) => (
                                <li key={item.id} className="text-sm">
                                  <span className="font-medium text-bolt-elements-textPrimary">{item.description}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <p className="mt-3">Are you sure you want to delete these chats?</p>
                        </div>
                      </DialogDescription>
                    </div>
                    <div className="flex justify-end gap-3 px-6 py-4 bg-bolt-elements-background-depth-1 border-t border-bolt-elements-borderColor">
                      <DialogButton type="secondary" onClick={closeDialog}>
                        Cancel
                      </DialogButton>
                      <DialogButton
                        type="danger"
                        onClick={() => {
                          const itemsToDeleteNow = [...selectedItems];
                          console.log('Bulk delete confirmed for', itemsToDeleteNow.length, 'items', itemsToDeleteNow);
                          deleteSelectedItems(itemsToDeleteNow);
                          closeDialog();
                        }}
                      >
                        Delete
                      </DialogButton>
                    </div>
                  </>
                )}
              </Dialog>
            </DialogRoot>
          </div>
          <div className="flex items-center justify-between border-t border-bolt-elements-borderColor px-4 py-3 bg-bolt-elements-background-depth-2/70">
            <div className="flex items-center gap-3">
              <SettingsButton onClick={() => handleSettingsClick()} />
            </div>
            <ThemeSwitch />
          </div>
        </div>
      </motion.div>

      {/* About Dialog */}
      <DialogRoot open={isAboutOpen} onOpenChange={setIsAboutOpen}>
        <Dialog onClose={() => setIsAboutOpen(false)} onBackdrop={() => setIsAboutOpen(false)}>
          <div className="p-6 bg-[#130f28] text-white space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#a855f7] flex items-center justify-center font-black text-base text-white shadow-md">
                N
              </div>
              <div>
                <DialogTitle className="text-white">NovaBuilder v2.0</DialogTitle>
                <DialogDescription className="mt-0.5 text-purple-300/80">
                  Local &amp; Cloud AI Application Workspace
                </DialogDescription>
              </div>
            </div>
            <p className="text-sm text-gray-300 leading-relaxed">
              Create, inspect, edit, and run full-stack web applications using local LLMs or cloud AI providers inside
              an integrated editor, live preview, and terminal environment.
            </p>
            <div className="flex justify-end pt-2">
              <Button variant="outline" onClick={() => setIsAboutOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </Dialog>
      </DialogRoot>

      <TemplatesModal
        open={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        initialFilter={templatesInitialFilter}
      />
      <BlogStudioModal
        open={isBlogStudioOpen}
        onClose={() => setIsBlogStudioOpen(false)}
        initialTopic={blogStudioInitialTopic}
      />
      <ModelsModal open={isModelsOpen} onClose={() => setIsModelsOpen(false)} initialSection={modelsInitialSection} />
      <ControlPanel open={isSettingsOpen} onClose={handleSettingsClose} initialTab={settingsInitialTab} />
    </>
  );
};
