import React from 'react';
import type { Template } from '~/types/template';
import { STARTER_TEMPLATES } from '~/utils/constants';

interface FrameworkLinkProps {
  template: Template;
}

const FrameworkLink: React.FC<FrameworkLinkProps> = ({ template }) => (
  <a
    href={`/starter?template=${encodeURIComponent(template.name)}`}
    aria-label={`Start a blank ${template.label} app`}
    data-state="closed"
    data-discover="true"
    className="group flex items-center gap-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 px-3.5 py-2.5 text-left transition-all hover:border-[#7C5CFF]/55 hover:bg-bolt-elements-background-depth-3"
  >
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor group-hover:border-[#7C5CFF]/40 transition-colors">
      <div
        className={`inline-block ${template.icon} w-5 h-5 text-xl transition-all text-bolt-elements-textSecondary group-hover:text-[#A78BFA] grayscale group-hover:grayscale-0`}
        title={template.label}
      />
    </span>
    <span className="min-w-0">
      <span className="block truncate text-xs font-semibold text-bolt-elements-textPrimary group-hover:text-white transition-colors">
        {template.label}
      </span>
      <span className="block truncate text-[11px] text-bolt-elements-textTertiary">Starter template</span>
    </span>
  </a>
);

const StarterTemplates: React.FC = () => {
  return (
    <section id="starter-templates" className="w-full max-w-4xl mx-auto flex flex-col items-center gap-3.5 pt-2">
      <div className="w-full flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-bolt-elements-textSecondary">
          Popular Templates
        </span>
        <span className="text-xs text-bolt-elements-textTertiary">Pick a framework to start a blank app</span>
      </div>
      <div className="grid w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {STARTER_TEMPLATES.map((template) => (
          <FrameworkLink key={template.name} template={template} />
        ))}
      </div>
    </section>
  );
};

export default StarterTemplates;
