import * as RadixDialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  Briefcase,
  Building2,
  CheckSquare,
  Code2,
  Cpu,
  Dumbbell,
  Globe,
  GraduationCap,
  Home,
  LayoutGrid,
  Newspaper,
  Plane,
  Rocket,
  Scale,
  Search,
  Sparkles,
  Stethoscope,
  Store,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { STARTER_TEMPLATES } from '~/utils/constants';

export interface AppBlueprintTemplate {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: 'React' | 'Next.js' | 'Productivity' | 'AI' | 'Portfolio' | 'Commerce' | 'Website';
  promptSuggestion: string;
  tags: string[];
}

export const APP_BLUEPRINTS: AppBlueprintTemplate[] = [
  {
    id: 'react-dashboard',
    title: 'React App',
    subtitle: 'Modern UI App',
    description: 'Sleek analytics dashboard with dark mode, interactive charts, and responsive sidebar.',
    category: 'React',
    promptSuggestion: 'Create a sleek React dashboard with dark mode and interactive charts.',
    tags: ['react', 'dashboard', 'charts', 'analytics'],
  },
  {
    id: 'nextjs-saas',
    title: 'Next.js App',
    subtitle: 'Full Stack',
    description: 'Full-stack Next.js 15 application with API routes, auth flows, and clean layout.',
    category: 'Next.js',
    promptSuggestion: 'Scaffold a full-stack Next.js 15 app with API routes and authentication.',
    tags: ['nextjs', 'fullstack', 'api', 'auth'],
  },
  {
    id: 'todo-kanban',
    title: 'Todo App',
    subtitle: 'Productivity',
    description: 'Kanban & task manager with drag-ready columns, filters, and local persistence.',
    category: 'Productivity',
    promptSuggestion: 'Build a Kanban & Todo productivity app with local storage persistence.',
    tags: ['todo', 'kanban', 'tasks', 'productivity'],
  },
  {
    id: 'developer-portfolio',
    title: 'Portfolio',
    subtitle: 'Personal Site',
    description: 'Editorial developer portfolio with project showcases, skills matrix, and contact form.',
    category: 'Portfolio',
    promptSuggestion: 'Design a developer portfolio website with animated project cards.',
    tags: ['portfolio', 'personal', 'showcase', 'website'],
  },
  {
    id: 'ai-chat-studio',
    title: 'AI Chat Studio',
    subtitle: 'Streaming UI',
    description: 'Multi-model AI prompt studio with Markdown rendering, prompt presets, and export.',
    category: 'AI',
    promptSuggestion:
      'Build a streaming AI Chat Studio with model switcher, prompt templates, and Markdown code blocks.',
    tags: ['ai', 'chat', 'llm', 'streaming'],
  },
  {
    id: 'ecommerce-storefront',
    title: 'Storefront UI',
    subtitle: 'E-Commerce',
    description: 'Modern product catalog with live search, category filters, cart drawer, and checkout.',
    category: 'Commerce',
    promptSuggestion: 'Build a modern e-commerce storefront with category filtering, product quick view, and cart.',
    tags: ['store', 'ecommerce', 'shop', 'cart'],
  },
];

export const WEBSITE_TEMPLATES: AppBlueprintTemplate[] = [
  {
    id: 'saas-landing',
    title: 'SaaS Landing Page',
    subtitle: 'Product Launch',
    description: 'High-converting SaaS website with hero showcase, feature grid, pricing tiers, FAQ, and waitlist CTA.',
    category: 'Website',
    promptSuggestion:
      'Build a modern responsive SaaS landing page website with a hero section, interactive pricing toggle, feature showcase, testimonials, FAQ accordion, and footer.',
    tags: ['website', 'saas', 'landing', 'pricing', 'marketing'],
  },
  {
    id: 'agency-showcase',
    title: 'Digital Agency',
    subtitle: 'Creative Studio',
    description: 'Agency website featuring case studies, service capabilities, team bios, and client inquiry form.',
    category: 'Website',
    promptSuggestion:
      'Create a polished digital design & development agency website with featured case studies, services overview, client testimonials, and an interactive contact form.',
    tags: ['website', 'agency', 'business', 'studio', 'corporate'],
  },
  {
    id: 'restaurant-bistro',
    title: 'Restaurant & Cafe',
    subtitle: 'Hospitality',
    description: 'Warm dining website with categorized food menu, chef specials, hours, and table reservation modal.',
    category: 'Website',
    promptSuggestion:
      'Build a restaurant and cafe website with a hero banner, filterable menu (starters, mains, desserts, drinks), chef story section, and an interactive table reservation form.',
    tags: ['website', 'restaurant', 'cafe', 'food', 'menu', 'booking'],
  },
  {
    id: 'real-estate',
    title: 'Real Estate Portal',
    subtitle: 'Property Listings',
    description: 'Property showcase website with price/location filters, listing detail modal, and agent contact.',
    category: 'Website',
    promptSuggestion:
      'Build a real estate website with featured property listings, filters by city/price/bedrooms, property detail modal, mortgage calculator, and agent contact form.',
    tags: ['website', 'real-estate', 'property', 'listings', 'homes'],
  },
  {
    id: 'medical-clinic',
    title: 'Medical & Clinic',
    subtitle: 'Healthcare',
    description:
      'Healthcare clinic website with departments, doctor directory, patient portal info, and appointment booking.',
    category: 'Website',
    promptSuggestion:
      'Design a trustworthy medical clinic website featuring clinical departments, doctor profiles, patient reviews, clinic hours, and an online appointment booking form.',
    tags: ['website', 'medical', 'clinic', 'doctor', 'healthcare'],
  },
  {
    id: 'editorial-magazine',
    title: 'Blog & Magazine',
    subtitle: 'Publishing',
    description:
      'Editorial news & blog website with featured lead story, topic filters, article reader, and newsletter.',
    category: 'Website',
    promptSuggestion:
      'Build an editorial blog and online magazine website with a featured article hero, category tabs, clean article reading view, and newsletter subscription form.',
    tags: ['website', 'blog', 'magazine', 'news', 'editorial'],
  },
  {
    id: 'fitness-studio',
    title: 'Fitness & Gym',
    subtitle: 'Membership Site',
    description: 'Athletic club website with weekly class timetable, trainer lineup, membership plans, and free pass.',
    category: 'Website',
    promptSuggestion:
      'Create a high-energy fitness & gym studio website with weekly class schedule filters, trainer cards, membership tier comparison, and free trial pass signup.',
    tags: ['website', 'fitness', 'gym', 'health', 'classes'],
  },
  {
    id: 'hotel-travel',
    title: 'Hotel & Travel',
    subtitle: 'Reservations',
    description:
      'Boutique resort and travel booking website with destination guides, room gallery, and date availability.',
    category: 'Website',
    promptSuggestion:
      'Build a boutique hotel and travel website with destination highlights, room & suite cards with date availability selector, amenities, and booking summary.',
    tags: ['website', 'hotel', 'travel', 'booking', 'tourism'],
  },
  {
    id: 'online-academy',
    title: 'Course & Academy',
    subtitle: 'Education',
    description: 'Online learning website with course catalog, syllabus preview, instructor profiles, and enrollment.',
    category: 'Website',
    promptSuggestion:
      'Build an online academy and course platform website with searchable courses, expandable curriculum modules, instructor profiles, and student enrollment.',
    tags: ['website', 'education', 'course', 'academy', 'learning'],
  },
  {
    id: 'corporate-law',
    title: 'Law & Consulting',
    subtitle: 'Corporate Site',
    description: 'Executive advisory & law firm website with practice areas, partner profiles, and consultation form.',
    category: 'Website',
    promptSuggestion:
      'Create an authoritative law firm and business consulting website with practice areas, partner biographies, case outcomes, and a confidential consultation form.',
    tags: ['website', 'law', 'consulting', 'corporate', 'business'],
  },
];

export type TemplateFilter = 'all' | 'websites' | 'blueprints' | 'frameworks';

interface TemplatesModalProps {
  open: boolean;
  onClose: () => void;
  initialFilter?: TemplateFilter;
}

export function TemplatesModal({ open, onClose, initialFilter = 'all' }: TemplatesModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<TemplateFilter>(initialFilter);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setFilter(initialFilter);
    }
  }, [open, initialFilter]);

  const query = searchQuery.trim().toLowerCase();

  const filteredWebsites = useMemo(() => {
    if (filter !== 'all' && filter !== 'websites') {
      return [];
    }

    if (!query) {
      return WEBSITE_TEMPLATES;
    }

    return WEBSITE_TEMPLATES.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        item.subtitle.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query) ||
        item.tags.some((t) => t.includes(query)),
    );
  }, [filter, query]);

  const filteredBlueprints = useMemo(() => {
    if (filter !== 'all' && filter !== 'blueprints') {
      return [];
    }

    if (!query) {
      return APP_BLUEPRINTS;
    }

    return APP_BLUEPRINTS.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        item.subtitle.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query) ||
        item.tags.some((t) => t.includes(query)),
    );
  }, [filter, query]);

  const filteredFrameworks = useMemo(() => {
    if (filter !== 'all' && filter !== 'frameworks') {
      return [];
    }

    if (!query) {
      return STARTER_TEMPLATES;
    }

    return STARTER_TEMPLATES.filter(
      (template) =>
        template.label.toLowerCase().includes(query) ||
        template.name.toLowerCase().includes(query) ||
        template.description.toLowerCase().includes(query) ||
        template.tags?.some((tag) => tag.toLowerCase().includes(query)),
    );
  }, [filter, query]);

  if (!open) {
    return null;
  }

  const handleSelectBlueprint = (item: AppBlueprintTemplate) => {
    onClose();
    navigate(`/starter?blueprint=${encodeURIComponent(item.id)}`);
  };

  const renderBlueprintIcon = (id: string) => {
    if (id === 'react-dashboard') {
      return (
        <div className="w-6 h-6 rounded-full border-2 border-cyan-400 flex items-center justify-center">
          <div className="w-2 h-2 rounded-full bg-cyan-400" />
        </div>
      );
    }

    if (id === 'nextjs-saas') {
      return (
        <div className="w-7 h-7 rounded-full bg-black border border-white/25 flex items-center justify-center font-bold text-xs text-white">
          N
        </div>
      );
    }

    if (id === 'todo-kanban') {
      return <CheckSquare size={19} className="text-sky-400" />;
    }

    if (id === 'developer-portfolio') {
      return <Briefcase size={19} className="text-purple-400" />;
    }

    if (id === 'ai-chat-studio') {
      return <Cpu size={19} className="text-fuchsia-400" />;
    }

    if (id === 'ecommerce-storefront') {
      return <Store size={19} className="text-emerald-400" />;
    }

    if (id === 'saas-landing') {
      return <Globe size={19} className="text-indigo-400" />;
    }

    if (id === 'agency-showcase') {
      return <Building2 size={19} className="text-violet-400" />;
    }

    if (id === 'restaurant-bistro') {
      return <UtensilsCrossed size={19} className="text-amber-400" />;
    }

    if (id === 'real-estate') {
      return <Home size={19} className="text-emerald-400" />;
    }

    if (id === 'medical-clinic') {
      return <Stethoscope size={19} className="text-cyan-400" />;
    }

    if (id === 'editorial-magazine') {
      return <Newspaper size={19} className="text-rose-400" />;
    }

    if (id === 'fitness-studio') {
      return <Dumbbell size={19} className="text-orange-400" />;
    }

    if (id === 'hotel-travel') {
      return <Plane size={19} className="text-sky-400" />;
    }

    if (id === 'online-academy') {
      return <GraduationCap size={19} className="text-teal-400" />;
    }

    if (id === 'corporate-law') {
      return <Scale size={19} className="text-slate-300" />;
    }

    return <Globe size={19} className="text-purple-400" />;
  };

  const totalMatches = filteredWebsites.length + filteredBlueprints.length + filteredFrameworks.length;

  return (
    <RadixDialog.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <RadixDialog.Portal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <RadixDialog.Overlay className="absolute inset-0 bg-black/75 backdrop-blur-md" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="relative z-10 flex max-h-[88vh] w-[min(1100px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-purple-500/35 bg-[#130f28] text-white shadow-[0_25px_75px_rgba(0,0,0,0.75)] outline-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0e0b1f] px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-600/20 border border-purple-400/35 text-purple-300">
                  <LayoutGrid size={18} />
                </span>
                <div>
                  <RadixDialog.Title className="text-lg font-semibold text-white">Starter Templates</RadixDialog.Title>
                  <p className="text-xs text-gray-400">
                    Launch a website template, AI app blueprint, or framework starter ({totalMatches} available)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#1a1630] p-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'websites', label: 'Websites' },
                      { id: 'blueprints', label: 'App Blueprints' },
                      { id: 'frameworks', label: 'Frameworks' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilter(item.id)}
                      style={{
                        backgroundColor: filter === item.id ? '#6d28d9' : 'transparent',
                        color: filter === item.id ? '#ffffff' : '#cbd5e1',
                      }}
                      className="rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search starter templates..."
                    aria-label="Search starter templates"
                    className="w-52 sm:w-60 rounded-xl border border-white/[0.1] bg-[#0b0918] pl-9 pr-3 py-1.5 text-sm text-white placeholder-gray-400 focus:outline-none focus:border-purple-400/60"
                  />
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close starter templates"
                  style={{ backgroundColor: '#1a1630', color: '#cbd5e1' }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.1] hover:text-white hover:border-purple-400/40 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto modern-scrollbar p-6 space-y-7">
              {totalMatches === 0 ? (
                <div className="py-12 text-center text-sm text-gray-400">
                  No starter templates match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <>
                  {filteredWebsites.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
                          <Globe size={14} />
                          <span>Website Templates</span>
                        </div>
                        <span className="text-[11px] text-gray-400">Scaffolds live website demo files</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {filteredWebsites.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectBlueprint(item)}
                            style={{ backgroundColor: '#1a1630' }}
                            className="group flex items-start gap-3.5 rounded-xl border border-white/[0.08] p-4 text-left transition-all hover:border-purple-500/55 hover:bg-[#221c3e] cursor-pointer"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0e0b1f] border border-white/[0.08] group-hover:border-purple-400/40 transition-colors">
                              {renderBlueprintIcon(item.id)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-white">{item.title}</span>
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 border border-indigo-400/25 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200 shrink-0">
                                  <Globe size={10} />
                                  {item.subtitle}
                                </span>
                              </span>
                              <span className="mt-1 block line-clamp-2 text-xs text-gray-300/80">
                                {item.description}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {filteredBlueprints.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
                          <Sparkles size={14} />
                          <span>Popular AI App Blueprints</span>
                        </div>
                        <span className="text-[11px] text-gray-400">Scaffolds live demo files in workspace</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {filteredBlueprints.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectBlueprint(item)}
                            style={{ backgroundColor: '#1a1630' }}
                            className="group flex items-start gap-3.5 rounded-xl border border-white/[0.08] p-4 text-left transition-all hover:border-purple-500/55 hover:bg-[#221c3e] cursor-pointer"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0e0b1f] border border-white/[0.08] group-hover:border-purple-400/40 transition-colors">
                              {renderBlueprintIcon(item.id)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-white">{item.title}</span>
                                <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/15 border border-purple-400/25 px-1.5 py-0.5 text-[10px] font-medium text-purple-200 shrink-0">
                                  <Rocket size={10} />
                                  {item.subtitle}
                                </span>
                              </span>
                              <span className="mt-1 block line-clamp-2 text-xs text-gray-300/80">
                                {item.description}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {filteredFrameworks.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
                          <Code2 size={14} />
                          <span>Framework Starter Templates</span>
                        </div>
                        <span className="text-[11px] text-gray-400">Scaffolds live files in workspace</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {filteredFrameworks.map((template) => (
                          <a
                            key={template.name}
                            href={`/starter?template=${encodeURIComponent(template.name)}`}
                            aria-label={`Start a blank ${template.label} app`}
                            onClick={onClose}
                            className="group flex items-start gap-3.5 rounded-xl border border-white/[0.08] bg-[#1a1630] p-4 text-left transition-all hover:border-purple-500/55 hover:bg-[#221c3e]"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0e0b1f] border border-white/[0.08] group-hover:border-purple-400/40 transition-colors">
                              <div
                                className={`inline-block ${template.icon} w-5 h-5 text-xl transition-all text-gray-300 group-hover:text-purple-300 grayscale group-hover:grayscale-0`}
                                title={template.label}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-white">{template.label}</span>
                                <ArrowRight
                                  size={13}
                                  className="text-gray-500 group-hover:text-purple-300 shrink-0 transition-colors"
                                />
                              </span>
                              <span className="mt-1 block line-clamp-2 text-xs text-gray-300/80">
                                {template.description || 'Blank starter template'}
                              </span>
                            </span>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
