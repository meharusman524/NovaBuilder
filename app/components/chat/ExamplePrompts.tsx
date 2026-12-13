import React from 'react';

const EXAMPLE_PROMPTS = [
  { text: 'Build a personal portfolio' },
  { text: 'Make a recipe finder' },
  { text: 'Build a Markdown blog' },
  { text: 'Build a Kanban board with React' },
  { text: 'Make a Pomodoro timer' },
  { text: 'Make a simple landing page' },
  { text: 'Make a slide deck about dogs' },
];

/**
 * Renders a collection of example prompt buttons that users can click to quickly start a conversation.
 *
 * @param sendMessage - Optional callback function to send a message when a prompt is clicked
 * @returns React component displaying example prompt buttons
 */
export function ExamplePrompts(sendMessage?: { (event: React.UIEvent, messageInput?: string): void | undefined }) {
  return (
    <div id="examples" className="relative flex flex-col gap-6 w-full max-w-3xl mx-auto justify-center mt-5">
      <div
        className="flex flex-wrap justify-center gap-2"
        style={{
          animation: '.25s ease-out 0s 1 _fade-and-move-in_g2ptj_1 forwards',
        }}
      >
        {EXAMPLE_PROMPTS.map((examplePrompt, index: number) => {
          return (
            <button
              key={index}
              disabled={!sendMessage}
              onClick={(event) => {
                sendMessage?.(event, examplePrompt.text);
              }}
              className="border border-bolt-elements-borderColor rounded-xl bg-bolt-elements-background-depth-2/80 hover:bg-bolt-elements-background-depth-3 hover:border-[#7C5CFF]/50 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary px-3.5 py-1.5 text-xs font-medium transition-all disabled:opacity-50"
            >
              {examplePrompt.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
