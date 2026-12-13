export type BlogTone = 'Professional' | 'Conversational' | 'Editorial' | 'Technical' | 'Persuasive';

export type BlogLength = 'short' | 'standard' | 'long';

export type BlogLanguage = 'English' | 'Hinglish' | 'Urdu' | 'Hindi' | 'Spanish' | 'Arabic';

export type BlogSectionKind = 'standard' | 'takeaways' | 'faq';

export type BlogRewriteAction = 'expand' | 'shorten' | 'clarify' | 'seo' | 'custom';

export interface BlogSection {
  id: string;
  heading: string;
  body: string;
  kind?: BlogSectionKind;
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
