import { useStore } from '@nanostores/react';
import type { MetaFunction } from 'react-router';
import { ClientOnly } from 'remix-utils/client-only';
import { BaseChat } from '~/components/chat/BaseChat';
import { Chat } from '~/components/chat/Chat.client';
import { Header } from '~/components/header/Header';
import { FirstRunOnboarding } from '~/components/onboarding/FirstRunOnboarding';
import { chatStore } from '~/lib/stores/chat';

export const meta: MetaFunction = () => {
  return [
    { title: 'NovaBuilder' },
    { name: 'description', content: 'Build web apps or edit an existing project with NovaBuilder.' },
    { property: 'og:title', content: 'NovaBuilder' },
    { property: 'og:description', content: 'Build web apps or edit an existing project with NovaBuilder.' },
  ];
};

export default function Index() {
  const chat = useStore(chatStore);

  return (
    <div className="flex flex-col h-full w-full bg-[#070612] overflow-hidden">
      {chat.started && <Header />}
      <ClientOnly fallback={<BaseChat />}>{() => <Chat />}</ClientOnly>
      <FirstRunOnboarding />
    </div>
  );
}
