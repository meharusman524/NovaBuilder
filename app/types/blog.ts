export type BlogTone = 'Professional' | 'Conversational' | 'Editorial' | 'Technical' | 'Persuasive';

export type BlogLength = 'short' | 'standard' | 'long';

export type BlogLanguage = 'English' | 'Hinglish' | 'Urdu' | 'Hindi' | 'Spanish' | 'Arabic';

export type BlogSectionKind = 'standard' | 'takeaways' | 'faq';

export type BlogRewriteAction = 'expand' | 'shorten' | 'clarify' | 'seo' | 'custom';

export type BloggerLayoutId =
  'standard' | 'editorial-magazine' | 'tutorial-guide' | 'product-review' | 'comparison-brief' | 'newsletter-digest';

export interface BlogSection {
  id: string;
  heading: string;
  body: string;
  level?: 'h1' | 'h2' | 'h3' | 'h4';
  imageUrl?: string;
  imageCaption?: string;
  kind?: BlogSectionKind;
  generationError?: string;
}

export interface BlogPublishedInfo {
  chatId?: string;
  slug: string;
  targetPath: string;
  publishedAt: string;
  mode: 'active-project' | 'scaffolded-blog-route' | 'new-blog-site';
}

export interface BlogBloggerPublishedInfo {
  blogId: string;
  postId: string;
  url: string;
  status: string;
  publishedAt: string;
}

export interface BlogArticleBrief {
  topic: string;
  language: BlogLanguage;
  audience: string;
  tone: BlogTone;
  targetLength: BlogLength;
  category: string;
  author: string;
  keywords: string[];
}

export interface BlogArticleDraft {
  id: string;
  title: string;
  titleSuggestions: string[];
  slug: string;
  metaTitle: string;
  metaDescription: string;
  excerpt: string;
  coverImage: string;
  category: string;
  author: string;
  language: BlogLanguage;
  tone: BlogTone;
  targetLength: BlogLength;
  audience: string;
  topic: string;
  keywords: string[];
  sections: BlogSection[];
  bloggerLayout?: BloggerLayoutId;
  templateId?: string;
  publishedToProject?: BlogPublishedInfo;
  publishedToBlogger?: BlogBloggerPublishedInfo;
  updatedAt: string;
}

export interface BlogArticleMetrics {
  wordCount: number;
  readingMinutes: number;
  headingCount: number;
  metaTitleLength: number;
  metaDescriptionLength: number;
  keywordMatches: number;
}

export type BlogAnalyticsRange = '7d' | '30d' | '90d' | 'all';

export interface BlogDailyViewPoint {
  date: string; // YYYY-MM-DD
  views: number;
  avgReadSeconds: number;
}

export interface BlogKeywordRanking {
  keyword: string;
  position: number | null;
  previousPosition: number | null;
  targetUrl?: string;
  lastChecked: string; // YYYY-MM-DD
}

export interface BlogArticleAnalyticsRecord {
  articleId: string;
  totalViews: number;
  avgReadSeconds: number;
  dailyHistory: BlogDailyViewPoint[];
  keywordRankings: BlogKeywordRanking[];
  updatedAt: string;
  isSimulated?: boolean;
}

export interface BloggerSyncedPostSummary {
  id: string;
  title: string;
  url: string;
  status: string;
  published?: string;
  updated?: string;
  labels: string[];
  commentCount: number;
}

export interface BloggerSyncedBlogStats {
  blog: {
    id: string;
    name: string;
    url: string;
    totalPosts: number;
    totalPages: number;
    updated?: string;
  };
  posts: BloggerSyncedPostSummary[];
  syncedAt: string;
}

export interface BlogCsvImportResult {
  importedSnapshots: number;
  importedKeywords: number;
  skippedRows: number;
  warnings: string[];
}
