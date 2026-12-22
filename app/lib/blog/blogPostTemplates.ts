import {
  computeArticleMetrics,
  createId,
  getDefaultCoverImage,
  isRtlLanguage,
  slugifyTitle,
} from '~/lib/blog/blogDraftStore';
import type {
  BlogArticleDraft,
  BlogLength,
  BlogSection,
  BlogSectionKind,
  BlogTone,
  BloggerLayoutId,
} from '~/types/blog';

export type BlogTemplateCategory =
  'Tutorials' | 'Reviews' | 'Comparisons' | 'Case Studies' | 'Listicles' | 'Announcements';

export interface BlogPostTemplateSectionBlueprint {
  heading: string;
  body: string;
  kind?: BlogSectionKind;
  level?: 'h1' | 'h2' | 'h3' | 'h4';
}

export interface BlogPostTemplate {
  id: string;
  name: string;
  categoryLabel: BlogTemplateCategory;
  description: string;
  bestFor: string;
  recommendedLayout: BloggerLayoutId;
  estimatedReadTime: string;
  defaultCategory: string;
  defaultTone: BlogTone;
  defaultLength: BlogLength;
  defaultAudience: string;
  defaultTitle: string;
  titleSuggestions: string[];
  defaultExcerpt: string;
  defaultMetaDescription: string;
  defaultKeywords: string[];
  sections: BlogPostTemplateSectionBlueprint[];
}

export interface BloggerLayoutPreset {
  id: BloggerLayoutId;
  name: string;
  tagline: string;
  bestFor: string;
  accentHex: string;
  highlights: string[];
}

export const BLOG_TEMPLATE_CATEGORIES: Array<'All' | BlogTemplateCategory> = [
  'All',
  'Tutorials',
  'Reviews',
  'Comparisons',
  'Case Studies',
  'Listicles',
  'Announcements',
];

export const BLOGGER_LAYOUT_PRESETS: BloggerLayoutPreset[] = [
  {
    id: 'standard',
    name: 'Clean Reader',
    tagline: 'Minimal semantic HTML that inherits 100% of your active Blogger theme typography.',
    bestFor: 'General essays, personal blogs, and theme-native posts',
    accentHex: '#4f46e5',
    highlights: ['Theme-native typography', 'Clean semantic headings', 'Ultra-lightweight HTML'],
  },
  {
    id: 'editorial-magazine',
    name: 'Editorial Magazine',
    tagline: 'Masthead byline bar, crisp framed cover figure, lead deck, and bordered takeaway card.',
    bestFor: 'Deep dives, case studies, and long-form journalism',
    accentHex: '#334155',
    highlights: ['Masthead category & read time', 'Framed lead summary deck', 'Structured Q&A cards'],
  },
  {
    id: 'tutorial-guide',
    name: 'Step-by-Step Tutorial',
    tagline: 'Numbered step markers, checklist-styled action items, and troubleshooting FAQ frame.',
    bestFor: 'How-to guides, setup walkthroughs, and coding recipes',
    accentHex: '#0f766e',
    highlights: ['Numbered step badges (01, 02...)', 'Prerequisites & takeaways box', 'Checklist bullet blocks'],
  },
  {
    id: 'product-review',
    name: 'Product Review & Verdict',
    tagline: 'Top quick-verdict callout box, structured evaluation blocks, and buyer FAQ framing.',
    bestFor: 'Hardware, SaaS, app, book, and gear reviews',
    accentHex: '#b45309',
    highlights: ['Early Quick Verdict callout', 'Framed feature sections', 'Balanced pros & cons block'],
  },
  {
    id: 'comparison-brief',
    name: 'Comparison & Buyer Guide',
    tagline: 'At-a-glance decision snapshot grid above detailed side-by-side section breakdowns.',
    bestFor: 'A vs. B posts, best-for roundups, and buyer guides',
    accentHex: '#6d28d9',
    highlights: ['At-a-Glance comparison matrix', 'Clear best-fit breakdowns', 'Closing buyer verdict'],
  },
  {
    id: 'newsletter-digest',
    name: 'Curated Digest & Launch',
    tagline: 'Compact dispatch header and crisp carded highlights built for fast mobile skimming.',
    bestFor: 'Product updates, resource roundups, and weekly digests',
    accentHex: '#2563eb',
    highlights: ['Compact dispatch header', 'Carded scannable sections', 'Curated links & checklist'],
  },
];

export const BLOGGER_POST_TEMPLATES: BlogPostTemplate[] = [
  {
    id: 'howto-tutorial',
    name: 'Step-by-Step How-To Guide',
    categoryLabel: 'Tutorials',
    description:
      'Clear walkthrough structure with prerequisites, numbered implementation steps, key takeaways, and troubleshooting FAQs.',
    bestFor: 'Technical tutorials, workflows, DIY guides, and onboarding walkthroughs',
    recommendedLayout: 'tutorial-guide',
    estimatedReadTime: '6 min read',
    defaultCategory: 'Tutorials',
    defaultTone: 'Technical',
    defaultLength: 'standard',
    defaultAudience: 'Practitioners, builders, and hands-on learners',
    defaultTitle: 'How to Set Up a Reliable Automated Backup Workflow in 20 Minutes',
    titleSuggestions: [
      'Step-by-Step Guide: Build an Automated Backup Workflow Without Downtime',
      'Automated Backups Explained: A Practical 20-Minute Setup Walkthrough',
      'The Complete Checklist for Bulletproof Daily Backups',
    ],
    defaultExcerpt:
      'Follow this tested, step-by-step workflow to configure automated, verifiable backups without slowing down your daily work.',
    defaultMetaDescription:
      'Learn how to configure automated backups step by step, verify recovery readiness, and avoid common setup mistakes in under 20 minutes.',
    defaultKeywords: ['step-by-step tutorial', 'workflow guide', 'automation setup', 'best practices'],
    sections: [
      {
        heading: 'Before You Begin: Requirements & Preparation',
        body: 'Before jumping into configuration, gather the essentials so every step runs cleanly on the first try.\n\n- Confirm account permissions and destination storage capacity\n- Choose a consistent naming convention and retention window\n- Test access credentials in a safe staging folder first',
        kind: 'standard',
      },
      {
        heading: 'Step 1: Configure Your Core Foundation',
        body: 'Start by creating a clean baseline structure so future updates stay predictable. Keep environment variables and destination paths separated cleanly from working files.\n\nVerify that your baseline check returns a clean status before moving to scheduling.',
        kind: 'standard',
      },
      {
        heading: 'Step 2: Set Automated Triggers & Verification Rules',
        body: 'Define when the workflow should run and how it confirms completion. Silent failures are the biggest risk in automation, so pair every scheduled job with a lightweight integrity check.\n\n- Schedule runs during low-traffic hours\n- Enable completion summaries or failure alerts\n- Rotate older snapshots automatically after 30 days',
        kind: 'standard',
      },
      {
        heading: 'Step 3: Run a Live Restore Test',
        body: 'A workflow is only proven once you restore from it successfully. Pick one sample directory, trigger a test restore into a temporary folder, and confirm timestamps and file permissions match expectations.',
        kind: 'standard',
      },
      {
        heading: 'Key Takeaways & Launch Checklist',
        body: '- Document destination paths and recovery steps in one shared note\n- Automate integrity verification instead of relying on manual spot checks\n- Schedule a quarterly restore drill to catch permission drift early',
        kind: 'takeaways',
      },
      {
        heading: 'Frequently Asked Questions',
        body: '### How long does the initial setup take?\nMost readers finish the first working pipeline in 15 to 20 minutes once credentials are ready.\n\n### What is the most common mistake to avoid?\nSkipping the test restore. Always verify you can recover files cleanly on day one.',
        kind: 'faq',
      },
    ],
  },
  {
    id: 'product-review',
    name: 'Product Review & Verdict',
    categoryLabel: 'Reviews',
    description:
      'Editorial review blueprint featuring an early verdict summary, real-world testing notes, honest trade-offs, and buyer FAQ.',
    bestFor: 'Software reviews, gadgets, creator tools, and course evaluations',
    recommendedLayout: 'product-review',
    estimatedReadTime: '7 min read',
    defaultCategory: 'Reviews',
    defaultTone: 'Editorial',
    defaultLength: 'standard',
    defaultAudience: 'Buyers comparing tools before committing time or budget',
    defaultTitle: 'Honest Review: Is This All-in-One Creator Desk Worth the Upgrade?',
    titleSuggestions: [
      '30-Day Hands-On Review: What Actually Stands Out (and What Falls Short)',
      'Real-World Review & Verdict: Who Should Buy It and Who Should Skip',
      'Tested in Daily Workflows: Full Review, Pricing & Alternatives',
    ],
    defaultExcerpt:
      'After weeks of real-world daily testing, here is our candid breakdown of performance, build quality, pricing value, and who should skip it.',
    defaultMetaDescription:
      'Read our hands-on review covering real-world performance, key features, pros and cons, pricing value, and our final verdict.',
    defaultKeywords: ['hands-on review', 'pros and cons', 'product verdict', 'pricing value'],
    sections: [
      {
        heading: 'The Bottom Line: Who It Is Best For',
        body: 'If you prioritize speed, clean ergonomics, and zero setup friction, this release immediately earns a spot on your shortlist. However, power users needing deep custom scripting may still prefer modular alternatives.',
        kind: 'standard',
      },
      {
        heading: 'Design, Setup & First Impressions',
        body: 'Unboxing and initial onboarding take less than ten minutes. Controls feel deliberate, defaults are sensible, and the core interface stays focused on the task rather than burying you under nested menus.',
        kind: 'standard',
      },
      {
        heading: 'Real-World Performance After Daily Use',
        body: 'Numbers on a spec sheet rarely tell the full story. Under sustained daily workloads, responsiveness stayed consistent and battery or resource overhead remained comfortably low.\n\n- Startup and warm-cache response stayed noticeably snappy\n- Export consistency held up across long multi-part sessions\n- Customer documentation answered edge cases without guesswork',
        kind: 'standard',
      },
      {
        heading: 'Standout Strengths & Notable Trade-Offs',
        body: '- **Strength:** Fast onboarding with thoughtful presets right out of the box\n- **Strength:** Reliable daily output with minimal maintenance overhead\n- **Trade-off:** Higher entry tier compared to bare-bones starter tools\n- **Trade-off:** Limited offline customization options for niche workflows',
        kind: 'takeaways',
      },
      {
        heading: 'Final Verdict: Should You Buy or Wait?',
        body: 'Overall, the balance of reliability and polish justifies the price for creators and small teams shipping weekly. Casual occasional users can safely start with a lighter tier before upgrading.',
        kind: 'standard',
      },
      {
        heading: 'Buyer Questions Answered (FAQ)',
        body: '### Is there a free trial or refund window?\nMost plans include a 14-day evaluation period so you can benchmark it against your actual workflow.\n\n### How does it hold up against cheaper alternatives?\nBudget picks match the basics, while this option pulls ahead on speed and long-term polish.',
        kind: 'faq',
      },
    ],
  },
  {
    id: 'versus-comparison',
    name: 'Head-to-Head Comparison Guide',
    categoryLabel: 'Comparisons',
    description:
      'Structured buyer comparison with an at-a-glance snapshot, Option A vs. Option B deep dives, pricing breakdown, and verdict.',
    bestFor: 'Tool A vs. Tool B posts, platform comparisons, and buyer guides',
    recommendedLayout: 'comparison-brief',
    estimatedReadTime: '8 min read',
    defaultCategory: 'Comparisons',
    defaultTone: 'Professional',
    defaultLength: 'long',
    defaultAudience: 'Decision makers evaluating competing tools or platforms',
    defaultTitle: 'Static Sites vs. Managed CMS: Which Publishing Stack Wins in 2026?',
    titleSuggestions: [
      'Side-by-Side Comparison: Speed, SEO, Maintenance & Total Cost',
      'Which Option Fits Your Team? A Complete Decision Guide',
      'Head-to-Head Breakdown: Features, Trade-Offs & Final Pick',
    ],
    defaultExcerpt:
      'Comparing setup speed, total ownership cost, SEO control, and long-term flexibility so you can pick the right platform with confidence.',
    defaultMetaDescription:
      'Compare both options side by side across pricing, performance, SEO flexibility, and ease of use to choose the best fit.',
    defaultKeywords: ['comparison guide', 'vs', 'buying decision', 'pros and cons'],
    sections: [
      {
        heading: 'Quick Decision Snapshot',
        body: '- **Choose Option A** if you want instant publishing, built-in hosting, and zero server upkeep\n- **Choose Option B** if you need full code ownership, custom layouts, and bespoke integrations\n- **Best value pick:** Option A wins on day-one speed; Option B wins on long-term scale',
        kind: 'takeaways',
      },
      {
        heading: 'Option A: Strengths, Ideal Use Cases & Limits',
        body: 'Option A shines when getting live quickly matters most. Editors can draft, schedule, and update content from any browser without touching build pipelines.\n\nThe main ceiling appears when you want heavily customized interactive components or non-standard routing.',
        kind: 'standard',
      },
      {
        heading: 'Option B: Strengths, Ideal Use Cases & Limits',
        body: 'Option B gives teams complete control over markup, caching, and design systems. Page speed is consistently fast and custom templates scale effortlessly across hundreds of posts.\n\nThe trade-off is maintaining dependencies and onboarding non-technical contributors.',
        kind: 'standard',
      },
      {
        heading: 'Pricing, Maintenance & SEO Comparison',
        body: 'Over a 12-month horizon, total cost is shaped more by maintenance hours than monthly subscription fees.\n\n- **Hosting & uptime:** Option A bundles infrastructure; Option B uses static CDN edge delivery\n- **SEO metadata:** Both handle canonical tags, sitemaps, and structured JSON-LD cleanly\n- **Migration portability:** Exporting standard HTML or XML keeps lock-in low either way',
        kind: 'standard',
      },
      {
        heading: 'Final Recommendation: Which Should You Pick?',
        body: 'Solo writers and fast-moving editorial teams should launch with Option A today and avoid unnecessary setup debt. Product engineering teams embedding docs and blogs into a single web app will get far more leverage from Option B.',
        kind: 'standard',
      },
      {
        heading: 'Comparison FAQ',
        body: '### Can I switch platforms later without losing SEO rankings?\nYes—preserve your URL slugs, export your posts cleanly, and map 301 redirects for any changed routes.\n\n### Which option loads faster on mobile?\nBoth can achieve sub-second first paint when images are compressed and inline scripts stay minimal.',
        kind: 'faq',
      },
    ],
  },
  {
    id: 'case-study',
    name: 'Case Study & Results Breakdown',
    categoryLabel: 'Case Studies',
    description:
      'Narrative results article moving from baseline problem through execution strategy, verified metrics, and repeatable lessons.',
    bestFor: 'Growth stories, engineering retrospectives, and client case studies',
    recommendedLayout: 'editorial-magazine',
    estimatedReadTime: '6 min read',
    defaultCategory: 'Case Studies',
    defaultTone: 'Professional',
    defaultLength: 'standard',
    defaultAudience: 'Founders, marketers, and team leads seeking proven playbooks',
    defaultTitle: 'How Rebuilding Our Content Pipeline Doubled Organic Traffic in 90 Days',
    titleSuggestions: [
      '90-Day Case Study: From Stalled Traffic to Consistent Organic Growth',
      'Inside the Playbook: What Actually Moved the Needle in Q3',
      'Real Numbers & Lessons: How One Small Team Scaled Content Output',
    ],
    defaultExcerpt:
      'A transparent look at the bottleneck we fixed, the exact workflow changes we shipped, and the measurable gains over 90 days.',
    defaultMetaDescription:
      'Explore the exact strategy, execution steps, and verified 90-day metrics behind this editorial growth case study.',
    defaultKeywords: ['case study', 'growth metrics', 'workflow strategy', 'lessons learned'],
    sections: [
      {
        heading: 'The Starting Challenge & Baseline Numbers',
        body: 'At the start of the quarter, publishing a single well-researched post took nearly two weeks from outline to final upload. Inconsistent formatting and missing internal links meant strong articles quietly plateaued after week one.',
        kind: 'standard',
      },
      {
        heading: 'Strategy & Execution Changes We Made',
        body: 'Instead of chasing higher publishing volume alone, we standardized on repeatable article blueprints, structured takeaways, and clean meta descriptions before drafting.\n\n- Standardized briefs with clear target audience and search intent\n- Added summary callouts and concise FAQ blocks to every guide\n- Streamlined pre-publish checks into a single review checklist',
        kind: 'standard',
      },
      {
        heading: 'Measurable Results After 90 Days',
        body: 'Within twelve weeks, average production time dropped by 45% while organic impressions and reader scroll depth climbed steadily across evergreen tutorials.\n\nConsistent formatting also cut post-publish layout fixes to near zero across mobile devices.',
        kind: 'standard',
      },
      {
        heading: 'Key Takeaways You Can Reuse Today',
        body: '- Invest upfront in reusable section structures rather than blank-page guesswork\n- Lead with a crisp summary hook so skimmers immediately see the value\n- Review reader search queries monthly to refresh top-performing FAQ blocks',
        kind: 'takeaways',
      },
      {
        heading: 'Case Study Questions (FAQ)',
        body: '### Did results require paid promotion?\nNo—growth came from consistent publishing cadence, cleaner on-page structure, and clearer intent matching.\n\n### How big was the editorial team?\nTwo part-time contributors using shared templates and a single pre-publish checklist.',
        kind: 'faq',
      },
    ],
  },
  {
    id: 'resource-roundup',
    name: 'Curated Listicle & Roundup',
    categoryLabel: 'Listicles',
    description:
      'Scannable curated roundup with clear selection criteria, ranked top picks, quick shortlist takeaways, and reader FAQ.',
    bestFor: 'Tool roundups, reading lists, starter kits, and gift guides',
    recommendedLayout: 'newsletter-digest',
    estimatedReadTime: '5 min read',
    defaultCategory: 'Resources',
    defaultTone: 'Conversational',
    defaultLength: 'standard',
    defaultAudience: 'Busy readers looking for vetted, high-signal recommendations',
    defaultTitle: '7 Free Design & Writing Tools That Save Creators Hours Every Week',
    titleSuggestions: [
      'The Vetted Shortlist: Top Tools Creators Actually Keep Open All Day',
      'Best Free & Lightweight Utilities for Faster Publishing in 2026',
      'Stop Overpaying: 7 Lean Tools for Solo Writers and Makers',
    ],
    defaultExcerpt:
      'We tested dozens of creator utilities and narrowed them down to the seven lightweight tools worth bookmarking today.',
    defaultMetaDescription:
      'Discover seven vetted creator tools for writing, visual polish, and faster publishing—tested for speed and zero bloat.',
    defaultKeywords: ['curated tools', 'creator resources', 'best free apps', 'productivity'],
    sections: [
      {
        heading: 'How We Evaluated Every Pick on This List',
        body: 'Every recommendation here had to pass three practical filters: fast onboarding under five minutes, reliable free or transparent pricing, and clean export formats so your work never gets trapped.',
        kind: 'standard',
      },
      {
        heading: '1. Best Overall for Daily Drafting & Structure',
        body: 'Built for distraction-free outlining, live SEO checks, and multi-platform export. Ideal when you want one workspace to carry a rough idea all the way to a formatted post.',
        kind: 'standard',
      },
      {
        heading: '2. Best Lightweight Visual & Cover Editor',
        body: 'Fast browser-based cropping, typography presets, and crisp aspect-ratio templates make creating clean 1200x630 hero banners effortless.',
        kind: 'standard',
      },
      {
        heading: '3. Best Free Speed & Readability Checker',
        body: 'Paste any draft to catch bloated paragraphs, missing alt text, and sluggish image payloads in seconds before hitting publish.',
        kind: 'standard',
      },
      {
        heading: 'Quick Shortlist Takeaways',
        body: '- Pick tools that integrate with clean HTML, Markdown, or XML exports\n- Standardize on two or three core utilities instead of juggling twelve tabs\n- Audit your stack quarterly and drop anything you have not opened in 30 days',
        kind: 'takeaways',
      },
      {
        heading: 'Roundup FAQ',
        body: '### Do all of these tools work in a standard browser?\nYes—every tool on the shortlist runs cleanly on desktop and Chromebook browsers without heavy downloads.\n\n### How often is this list updated?\nWe re-verify pricing tiers and feature changes every quarter.',
        kind: 'faq',
      },
    ],
  },
  {
    id: 'launch-announcement',
    name: 'Launch & Feature Announcement',
    categoryLabel: 'Announcements',
    description:
      'Punchy product release announcement covering why it matters, headline capabilities, quick-start steps, and release FAQ.',
    bestFor: 'Product launches, major changelog updates, and newsletter dispatches',
    recommendedLayout: 'newsletter-digest',
    estimatedReadTime: '4 min read',
    defaultCategory: 'Announcements',
    defaultTone: 'Persuasive',
    defaultLength: 'short',
    defaultAudience: 'Users, subscribers, and community members following your releases',
    defaultTitle: 'Introducing Pre-Designed Post Layouts & Instant Templates in Blog Studio',
    titleSuggestions: [
      'Now Live: Publish Magazine-Ready Posts Faster With Built-In Templates',
      'What Is New This Month: Cleaner Layouts, Faster Drafts, Zero CSS Hassle',
      'Meet Our Latest Release: Designed for High-Impact Publishing',
    ],
    defaultExcerpt:
      'Today we are rolling out curated post blueprints and pre-designed Blogger layouts so every article looks publication-ready from the first draft.',
    defaultMetaDescription:
      'Explore the new release features, see how to get started in two minutes, and check what is shipping next.',
    defaultKeywords: ['product launch', 'release notes', 'new features', 'blogging workflow'],
    sections: [
      {
        heading: 'Why We Built This Update',
        body: 'Great writing loses momentum when you spend half your afternoon wrestling with spacing, callout boxes, and mobile formatting. This update eliminates repetitive HTML tweaks so you can focus purely on clarity and craft.',
        kind: 'standard',
      },
      {
        heading: 'Headline Capabilities Included Today',
        body: '- **Ready-to-edit post templates** tailored for tutorials, reviews, comparisons, and case studies\n- **Pre-designed Blogger layouts** engineered with clean inline styling for reliable theme compatibility\n- **Live isolated preview** so you can inspect desktop readability before exporting or publishing',
        kind: 'standard',
      },
      {
        heading: 'How to Try It in Two Minutes',
        body: 'Open the **Templates & Layouts** tab, pick a structured blueprint or apply your existing topic, choose a visual layout preset, and export clean HTML, Atom XML, or publish directly.',
        kind: 'standard',
      },
      {
        heading: 'Release Rollout Takeaways',
        body: '- All templates preserve full Undo history so you can experiment freely\n- Existing saved drafts work seamlessly with every layout preset\n- Works offline for XML and HTML exports as well as direct API publishing',
        kind: 'takeaways',
      },
      {
        heading: 'Release FAQ',
        body: '### Will choosing a layout change my existing Blogger theme?\nNo—layouts apply clean inline styling only to the post body while respecting your site header, sidebar, and fonts.\n\n### Can I customize sections after applying a template?\nYes, every heading, paragraph, and image remains 100% editable in the Article Editor.',
        kind: 'faq',
      },
    ],
  },
];

export function getBlogPostTemplateById(id: string): BlogPostTemplate | undefined {
  return BLOGGER_POST_TEMPLATES.find((tpl) => tpl.id === id);
}

export function getBloggerLayoutPresetById(id?: BloggerLayoutId | string): BloggerLayoutPreset {
  return BLOGGER_LAYOUT_PRESETS.find((preset) => preset.id === id) || BLOGGER_LAYOUT_PRESETS[0];
}

function adaptTextForTopic(base: string, topic: string): string {
  const trimmed = topic.trim();

  if (!trimmed) {
    return base;
  }

  return `${trimmed} — ${base}`;
}

export interface ApplyTemplateOptions {
  keepTopic?: boolean;
  applyRecommendedLayout?: boolean;
}

/**
 * Produces a complete draft patch from a built-in blog template while preserving
 * the caller's draft ID, language, author, and optional custom topic.
 */
export function buildDraftPatchFromTemplate(
  template: BlogPostTemplate,
  currentDraft: BlogArticleDraft,
  options: ApplyTemplateOptions = {},
): Partial<BlogArticleDraft> {
  const keepTopic = Boolean(options.keepTopic && currentDraft.topic.trim());
  const applyRecommendedLayout = options.applyRecommendedLayout !== false;
  const userTopic = currentDraft.topic.trim();

  const resolvedTitle = keepTopic
    ? userTopic.length >= 18
      ? userTopic
      : `${userTopic}: ${template.name}`
    : template.defaultTitle;

  const resolvedSlug = slugifyTitle(resolvedTitle);
  const resolvedMetaTitle = resolvedTitle.slice(0, 60);

  const resolvedExcerpt = keepTopic
    ? `A structured ${template.categoryLabel.toLowerCase()} guide on ${userTopic}: ${template.defaultExcerpt}`
    : template.defaultExcerpt;

  const resolvedMetaDescription = keepTopic
    ? `${userTopic} — ${template.defaultMetaDescription}`.slice(0, 160)
    : template.defaultMetaDescription;

  const keywords = keepTopic
    ? Array.from(new Set([userTopic.toLowerCase(), ...template.defaultKeywords])).slice(0, 6)
    : [...template.defaultKeywords];

  const sections: BlogSection[] = template.sections.map((sec, idx) => ({
    id: createId(`sec-${idx + 1}`),
    heading: keepTopic && idx === 0 ? adaptTextForTopic(sec.heading, userTopic) : sec.heading,
    body:
      keepTopic && idx === 0
        ? `Focusing specifically on **${userTopic}**, ${sec.body.charAt(0).toLowerCase()}${sec.body.slice(1)}`
        : sec.body,
    kind: sec.kind || 'standard',
    level: sec.level || 'h2',
  }));

  const shouldRefreshCover =
    !currentDraft.coverImage.trim() || currentDraft.coverImage.startsWith('https://picsum.photos/seed/');

  return {
    templateId: template.id,
    title: resolvedTitle,
    titleSuggestions: keepTopic
      ? [resolvedTitle, `${userTopic}: Complete ${template.name}`, ...template.titleSuggestions.slice(0, 1)]
      : [...template.titleSuggestions],
    slug: resolvedSlug,
    metaTitle: resolvedMetaTitle,
    metaDescription: resolvedMetaDescription,
    excerpt: resolvedExcerpt,
    category: template.defaultCategory,
    tone: template.defaultTone,
    targetLength: template.defaultLength,
    audience: template.defaultAudience,
    topic: keepTopic ? userTopic : template.defaultTitle,
    keywords,
    sections,
    ...(shouldRefreshCover ? { coverImage: getDefaultCoverImage(resolvedSlug) } : {}),
    ...(applyRecommendedLayout ? { bloggerLayout: template.recommendedLayout } : {}),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafeUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();

  if (!trimmed) {
    return '';
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject non-http/https URLs
  }

  return '';
}

function renderInlineMarkdown(text: string): string {
  let escaped = escapeHtml(text);
  escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/\*(.+?)\*/g, '<em>$1</em>');
  escaped = escaped.replace(
    /`([^`]+)`/g,
    '<code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em;padding:1px 5px;border-radius:4px;background:#f1f5f9;color:#0f172a;">$1</code>',
  );

  return escaped;
}

function renderStyledBodyBlocks(
  body: string,
  options: {
    paragraphStyle?: string;
    subHeadingStyle?: string;
    listStyle?: string;
    listItemStyle?: string;
    checklistMarker?: boolean;
  } = {},
): string {
  const blocks = body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const pTag = options.paragraphStyle ? `<p style="${options.paragraphStyle}">` : '<p>';
  const h3Tag = options.subHeadingStyle ? `<h3 style="${options.subHeadingStyle}">` : '<h3>';
  const ulTag = options.listStyle ? `<ul style="${options.listStyle}">` : '<ul>';
  const liTag = options.listItemStyle ? `<li style="${options.listItemStyle}">` : '<li>';

  return blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim());

      if (lines.every((line) => /^[-*]\s+/.test(line))) {
        const items = lines
          .map((line) => {
            const content = renderInlineMarkdown(line.replace(/^[-*]\s+/, ''));
            const prefix = options.checklistMarker ? '&#10003; ' : '';

            return `  ${liTag}${prefix}${content}</li>`;
          })
          .join('\n');
        return `${ulTag}\n${items}\n</ul>`;
      }

      return lines
        .map((line) => {
          if (line.startsWith('### ')) {
            return `${h3Tag}${renderInlineMarkdown(line.slice(4))}</h3>`;
          }

          if (/^[-*]\s+/.test(line)) {
            const content = renderInlineMarkdown(line.replace(/^[-*]\s+/, ''));
            return `${pTag}${options.checklistMarker ? '&#10003; ' : '• '}${content}</p>`;
          }

          return `${pTag}${renderInlineMarkdown(line)}</p>`;
        })
        .join('\n');
    })
    .join('\n');
}

function renderSectionFigure(section: BlogSection, draftTitle: string, layoutId: BloggerLayoutId): string {
  const safeSectionImage = section.imageUrl ? toSafeUrl(section.imageUrl) : '';

  if (!safeSectionImage) {
    return '';
  }

  const altText = section.imageCaption?.trim() || section.heading.trim() || draftTitle || 'Article illustration';

  const captionHtml = section.imageCaption?.trim()
    ? `<figcaption style="font-size:0.875em;color:#64748b;margin-top:6px;">${escapeHtml(section.imageCaption.trim())}</figcaption>`
    : '';

  if (layoutId === 'standard') {
    return `<figure style="margin:18px 0;"><img src="${escapeHtml(safeSectionImage)}" alt="${escapeHtml(altText)}" referrerpolicy="no-referrer" style="max-width:100%;height:auto;border-radius:8px;display:block;" />${captionHtml}</figure>`;
  }

  return `<figure style="margin:18px 0;padding:10px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;box-sizing:border-box;"><img src="${escapeHtml(safeSectionImage)}" alt="${escapeHtml(altText)}" referrerpolicy="no-referrer" style="max-width:100%;height:auto;border-radius:6px;display:block;" />${captionHtml}</figure>`;
}

/**
 * Renders the draft into clean, Blogger-safe HTML with inline styling matched
 * to the chosen pre-designed Blogger layout preset. Zero thick border-l-4
 * bars, zero pill capsules, safe URL sanitization, and RTL direction support.
 */
export function renderBloggerPostLayoutHtml(
  draft: BlogArticleDraft,
  layoutOverride?: BloggerLayoutId,
  includeCoverImage = true,
): string {
  const layoutId = layoutOverride || draft.bloggerLayout || 'standard';
  const safeCover = toSafeUrl(draft.coverImage || getDefaultCoverImage(draft.slug));
  const rtl = isRtlLanguage(draft.language);
  const metrics = computeArticleMetrics(draft);
  const readTimeLabel = `${Math.max(1, metrics.readingMinutes)} min read`;
  const categoryText = (draft.category || 'Guides').trim();
  const authorText = (draft.author || 'NovaBuilder Editorial').trim();

  // Keep 'standard' minimal & semantic for 100% backward compatibility with plain Blogger theme posts
  if (layoutId === 'standard') {
    const parts: string[] = [];

    if (includeCoverImage && safeCover) {
      parts.push(
        `<p><img src="${escapeHtml(safeCover)}" alt="${escapeHtml(draft.title)}" referrerpolicy="no-referrer" style="max-width:100%;height:auto;border-radius:8px;" /></p>`,
      );
    }

    if (draft.excerpt.trim()) {
      parts.push(`<p><em>${renderInlineMarkdown(draft.excerpt.trim())}</em></p>`);
    }

    draft.sections.forEach((section: BlogSection) => {
      if (section.heading.trim()) {
        parts.push(`<h2>${renderInlineMarkdown(section.heading.trim())}</h2>`);
      }

      const fig = renderSectionFigure(section, draft.title, 'standard');

      if (fig) {
        parts.push(fig);
      }

      if (section.body.trim()) {
        parts.push(renderStyledBodyBlocks(section.body));
      }
    });

    return parts.join('\n\n') + '\n';
  }

  const preset = getBloggerLayoutPresetById(layoutId);
  const dirAttr = rtl ? ' dir="rtl"' : '';
  const blocks: string[] = [];

  // 1. Layout Masthead / Context Header
  if (layoutId === 'editorial-magazine') {
    blocks.push(
      `<div style="margin:0 0 18px 0;padding:12px 16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;color:#475569;font-size:13px;line-height:1.5;">` +
        `<strong style="color:#0f172a;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(categoryText)}</strong>` +
        ` &middot; By ${escapeHtml(authorText)} &middot; ${escapeHtml(readTimeLabel)}` +
        `</div>`,
    );
  } else if (layoutId === 'newsletter-digest') {
    blocks.push(
      `<div style="margin:0 0 18px 0;padding:14px 18px;border:1px solid #cbd5e1;border-radius:10px;background:#f1f5f9;color:#1e293b;font-size:13px;line-height:1.5;">` +
        `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${preset.accentHex};margin-bottom:4px;">${escapeHtml(categoryText)} &middot; Dispatch &middot; ${escapeHtml(readTimeLabel)}</div>` +
        `<div style="color:#334155;">Curated by ${escapeHtml(authorText)}</div>` +
        `</div>`,
    );
  } else if (layoutId === 'tutorial-guide') {
    const stepCount = draft.sections.filter((s) => !s.kind || s.kind === 'standard').length;
    blocks.push(
      `<div style="margin:0 0 18px 0;padding:12px 16px;border:1px solid #cbd5e1;border-radius:10px;background:#f0fdfa;color:#134e4a;font-size:13px;line-height:1.5;">` +
        `<strong style="letter-spacing:0.04em;text-transform:uppercase;">Hands-On Guide</strong> &middot; ${stepCount} sections &middot; ${escapeHtml(readTimeLabel)} &middot; By ${escapeHtml(authorText)}` +
        `</div>`,
    );
  }

  // 2. Hero Cover Image (if enabled & safe URL)
  if (includeCoverImage && safeCover) {
    blocks.push(
      `<figure style="margin:0 0 22px 0;padding:8px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;box-sizing:border-box;">` +
        `<img src="${escapeHtml(safeCover)}" alt="${escapeHtml(draft.title)}" referrerpolicy="no-referrer" style="width:100%;max-width:100%;height:auto;border-radius:8px;display:block;" />` +
        `<figcaption style="margin-top:8px;padding:0 4px;font-size:13px;color:#64748b;">${escapeHtml(draft.title || categoryText)}</figcaption>` +
        `</figure>`,
    );
  }

  // 3. Lead Excerpt / Quick Verdict / Comparison Snapshot
  if (draft.excerpt.trim()) {
    if (layoutId === 'product-review') {
      blocks.push(
        `<div style="margin:0 0 22px 0;padding:16px 18px;border:1px solid #fde68a;border-radius:10px;background:#fffbeb;box-sizing:border-box;">` +
          `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#b45309;margin-bottom:6px;">Quick Verdict &middot; ${escapeHtml(categoryText)}</div>` +
          `<p style="margin:0;font-size:15px;line-height:1.65;color:#1e293b;">${renderInlineMarkdown(draft.excerpt.trim())}</p>` +
          `</div>`,
      );
    } else if (layoutId === 'comparison-brief') {
      blocks.push(
        `<div style="margin:0 0 22px 0;padding:16px 18px;border:1px solid #ddd6fe;border-radius:10px;background:#f5f3ff;box-sizing:border-box;">` +
          `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#6d28d9;margin-bottom:6px;">Comparison Brief &middot; ${escapeHtml(readTimeLabel)}</div>` +
          `<p style="margin:0;font-size:15px;line-height:1.65;color:#1e293b;">${renderInlineMarkdown(draft.excerpt.trim())}</p>` +
          `</div>`,
      );
    } else {
      blocks.push(
        `<div style="margin:0 0 22px 0;padding:16px 18px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;box-sizing:border-box;">` +
          `<p style="margin:0;font-size:16px;line-height:1.65;color:#334155;"><em>${renderInlineMarkdown(draft.excerpt.trim())}</em></p>` +
          `</div>`,
      );
    }
  }

  // 4. Sections formatted per pre-designed layout
  let standardStepCounter = 0;

  draft.sections.forEach((section: BlogSection) => {
    const isTakeaways = section.kind === 'takeaways';
    const isFaq = section.kind === 'faq';

    if (!isTakeaways && !isFaq) {
      standardStepCounter += 1;
    }

    const figureHtml = renderSectionFigure(section, draft.title, layoutId);

    if (isTakeaways) {
      const heading = section.heading.trim() || 'Key Takeaways';

      const bodyHtml = section.body.trim()
        ? renderStyledBodyBlocks(section.body, {
            paragraphStyle: 'margin:0 0 10px 0;font-size:15px;line-height:1.65;color:#1e293b;',
            subHeadingStyle: 'margin:14px 0 6px 0;font-size:16px;font-weight:600;color:#0f172a;',
            listStyle: 'margin:8px 0 0 0;padding-left:20px;color:#1e293b;',
            listItemStyle: 'margin:0 0 8px 0;font-size:15px;line-height:1.6;',
            checklistMarker: layoutId === 'tutorial-guide' || layoutId === 'comparison-brief',
          })
        : '';

      blocks.push(
        `<section style="margin:24px 0;padding:18px 20px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;box-sizing:border-box;">` +
          `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${preset.accentHex};margin-bottom:6px;">Summary Highlights</div>` +
          `<h2 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${renderInlineMarkdown(heading)}</h2>` +
          `${figureHtml}${bodyHtml}` +
          `</section>`,
      );

      return;
    }

    if (isFaq) {
      const heading = section.heading.trim() || 'Frequently Asked Questions';

      const bodyHtml = section.body.trim()
        ? renderStyledBodyBlocks(section.body, {
            paragraphStyle: 'margin:0 0 12px 0;font-size:15px;line-height:1.65;color:#334155;',
            subHeadingStyle:
              'margin:16px 0 6px 0;padding-top:12px;border-top:1px solid #e2e8f0;font-size:16px;font-weight:700;color:#0f172a;',
            listStyle: 'margin:8px 0 12px 0;padding-left:20px;color:#334155;',
            listItemStyle: 'margin:0 0 6px 0;font-size:15px;line-height:1.6;',
          })
        : '';

      blocks.push(
        `<section style="margin:26px 0;padding:18px 20px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;box-sizing:border-box;">` +
          `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${preset.accentHex};margin-bottom:6px;">Reader Q&amp;A</div>` +
          `<h2 style="margin:0 0 10px 0;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${renderInlineMarkdown(heading)}</h2>` +
          `${figureHtml}${bodyHtml}` +
          `</section>`,
      );

      return;
    }

    // Standard content section styling per layout
    const headingText = section.heading.trim();

    const stepPrefix =
      layoutId === 'tutorial-guide' && headingText
        ? `<span style="display:inline-block;margin-right:8px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:700;color:${preset.accentHex};">[${String(standardStepCounter).padStart(2, '0')}]</span>`
        : '';

    const headingHtml = headingText
      ? `<h2 style="margin:0 0 12px 0;font-size:21px;line-height:1.32;font-weight:700;color:#0f172a;">${stepPrefix}${renderInlineMarkdown(headingText)}</h2>`
      : '';

    const bodyHtml = section.body.trim()
      ? renderStyledBodyBlocks(section.body, {
          paragraphStyle: 'margin:0 0 14px 0;font-size:16px;line-height:1.72;color:#1e293b;',
          subHeadingStyle: 'margin:18px 0 8px 0;font-size:17px;font-weight:700;color:#0f172a;',
          listStyle: 'margin:8px 0 14px 0;padding-left:20px;color:#1e293b;',
          listItemStyle: 'margin:0 0 8px 0;font-size:15px;line-height:1.65;',
          checklistMarker: layoutId === 'tutorial-guide',
        })
      : '';

    if (layoutId === 'newsletter-digest' || layoutId === 'comparison-brief') {
      blocks.push(
        `<section style="margin:20px 0;padding:18px 20px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;box-sizing:border-box;">` +
          `${headingHtml}${figureHtml}${bodyHtml}` +
          `</section>`,
      );
    } else if (layoutId === 'product-review') {
      blocks.push(
        `<section style="margin:22px 0;padding:0 0 18px 0;border-bottom:1px solid #e2e8f0;box-sizing:border-box;">` +
          `${headingHtml}${figureHtml}${bodyHtml}` +
          `</section>`,
      );
    } else {
      blocks.push(
        `<section style="margin:24px 0;box-sizing:border-box;">${headingHtml}${figureHtml}${bodyHtml}</section>`,
      );
    }
  });

  return (
    `<div data-blogger-layout="${escapeHtml(layoutId)}"${dirAttr} style="max-width:740px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;line-height:1.7;box-sizing:border-box;">\n` +
    blocks.join('\n\n') +
    '\n</div>\n'
  );
}

/**
 * Generates an isolated full HTML5 document suitable for `<iframe sandbox="" srcDoc={...} />`
 * inside Blog Studio so users preview the exact inline-styled Blogger HTML safely.
 */
export function compileBloggerLayoutPreviewDocument(
  draft: BlogArticleDraft,
  layoutOverride?: BloggerLayoutId,
  includeCoverImage = true,
): string {
  const rtl = isRtlLanguage(draft.language);
  const bodyHtml = renderBloggerPostLayoutHtml(draft, layoutOverride, includeCoverImage);
  const titleHtml = escapeHtml(draft.title.trim() || 'Untitled Blogger Article');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(draft.language || 'en')}"${rtl ? ' dir="rtl"' : ''}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${titleHtml}</title>
</head>
<body style="margin:0;padding:24px 20px;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:740px;margin:0 auto;">
    <h1 style="margin:0 0 16px 0;font-size:28px;line-height:1.22;font-weight:800;color:#0f172a;">${titleHtml}</h1>
    ${bodyHtml}
  </div>
</body>
</html>`;
}
