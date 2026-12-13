import { isDeterministicSeedCover, sanitizeCoverImageUrl, slugifyTitle } from '~/lib/blog/blogDraftStore';
import type { BlogArticleDraft, BlogLength } from '~/types/blog';

export type SeoCheckStatus = 'pass' | 'warn' | 'fail';

export interface BlogSeoCheck {
  id: string;
  label: string;
  status: SeoCheckStatus;
  score: number;
  maxScore: number;
  detail: string;
}

export type KeywordDensityStatus = 'optimal' | 'low' | 'high' | 'missing';

export interface BlogKeywordDensityItem {
  keyword: string;
  occurrences: number;
  densityPct: number;
  status: KeywordDensityStatus;
  inTitle: boolean;
  inSlug: boolean;
  inMetaDescription: boolean;
  inHeadings: boolean;
  inExcerpt: boolean;
}

export interface BlogTermFrequencyItem {
  term: string;
  count: number;
  densityPct: number;
}

export interface BlogSeoAnalysis {
  score: number;
  maxScore: number;
  grade: 'Strong' | 'Fair' | 'Needs Work';
  totalWords: number;
  passedCount: number;
  warningCount: number;
  failedCount: number;
  checks: BlogSeoCheck[];
  keywordStats: BlogKeywordDensityItem[];
  topTerms: BlogTermFrequencyItem[];
}

const TARGET_MIN_WORDS: Record<BlogLength, number> = {
  short: 450,
  standard: 900,
  long: 1500,
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'with',
  'this',
  'you',
  'your',
  'are',
  'from',
  'have',
  'was',
  'were',
  'will',
  'can',
  'not',
  'but',
  'what',
  'when',
  'where',
  'which',
  'how',
  'why',
  'who',
  'all',
  'any',
  'more',
  'most',
  'use',
  'using',
  'into',
  'over',
  'also',
  'they',
  'their',
  'them',
  'then',
  'than',
  'its',
  'it',
  'about',
  'just',
  'only',
  'very',
  'our',
  'out',
  'one',
  'two',
  'may',
  'such',
  'like',
  'make',
  'been',
  'has',
  'had',
  'each',
  'every',
  'some',
  'many',
  'keep',
  'need',
  'ways',
  'best',
]);

function stripMarkdownSyntax(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu);
  return matches ? matches : [];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countPhraseOccurrences(haystack: string, phrase: string): number {
  const cleanPhrase = phrase.trim().toLowerCase();

  if (!cleanPhrase || !haystack.trim()) {
    return 0;
  }

  const normalizedHaystack = haystack.toLowerCase();
  const escaped = escapeRegExp(cleanPhrase).replace(/\s+/g, '\\s+');
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=[^\\p{L}\\p{N}]|$)`, 'giu');

  let count = 0;

  while (pattern.exec(normalizedHaystack) !== null) {
    count++;
  }

  return count;
}

function classifyDensity(occurrences: number, densityPct: number): KeywordDensityStatus {
  if (occurrences === 0) {
    return 'missing';
  }

  if (densityPct < 0.5) {
    return 'low';
  }

  if (densityPct > 2.5) {
    return 'high';
  }

  return 'optimal';
}

function extractTopTerms(words: string[], totalWords: number): BlogTermFrequencyItem[] {
  if (words.length === 0 || totalWords === 0) {
    return [];
  }

  const freq = new Map<string, number>();

  for (let i = 0; i < words.length; i++) {
    const w1 = words[i];

    if (w1.length >= 3 && !STOP_WORDS.has(w1) && !/^\d+$/.test(w1)) {
      freq.set(w1, (freq.get(w1) || 0) + 1);
    }

    if (i < words.length - 1) {
      const w2 = words[i + 1];

      if (w1.length >= 3 && w2.length >= 3 && !STOP_WORDS.has(w1) && !STOP_WORDS.has(w2)) {
        const bigram = `${w1} ${w2}`;
        freq.set(bigram, (freq.get(bigram) || 0) + 1);
      }
    }
  }

  return Array.from(freq.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([term, count]) => {
      const termWordLen = term.includes(' ') ? 2 : 1;
      const densityPct = Number((((count * termWordLen) / totalWords) * 100).toFixed(2));

      return {
        term,
        count,
        densityPct,
      };
    });
}

export function analyzeBlogSeo(draft: BlogArticleDraft): BlogSeoAnalysis {
  const titleText = draft.title.trim();
  const excerptText = draft.excerpt.trim();
  const metaTitleText = (draft.metaTitle || draft.title).trim();
  const metaDescText = (draft.metaDescription || draft.excerpt).trim();
  const slugText = slugifyTitle(draft.slug || draft.title);

  const headingsCombined = draft.sections
    .map((sec) => sec.heading.trim())
    .filter(Boolean)
    .join(' ');
  const bodiesCombined = draft.sections
    .map((sec) => stripMarkdownSyntax(sec.body))
    .filter(Boolean)
    .join(' ');

  const fullArticleText = [titleText, excerptText, headingsCombined, bodiesCombined].filter(Boolean).join(' ').trim();
  const words = tokenizeWords(fullArticleText);
  const totalWords = words.length;

  const checks: BlogSeoCheck[] = [];

  // 1. SEO Meta Title (15 pts)
  const metaTitleLen = metaTitleText.length;

  let metaTitleScore = 0;
  let metaTitleStatus: SeoCheckStatus = 'fail';
  let metaTitleDetail = 'Add an SEO meta title between 30 and 60 characters.';

  if (metaTitleLen >= 30 && metaTitleLen <= 60) {
    metaTitleScore = 15;
    metaTitleStatus = 'pass';
    metaTitleDetail = `Meta title is ${metaTitleLen} characters (ideal 30–60).`;
  } else if (metaTitleLen > 0 && metaTitleLen <= 70) {
    metaTitleScore = 8;
    metaTitleStatus = 'warn';
    metaTitleDetail =
      metaTitleLen < 30
        ? `Meta title is ${metaTitleLen} characters; expand closer to 30–60 for better click-through.`
        : `Meta title is ${metaTitleLen} characters; trim to 60 or fewer to prevent Google truncation.`;
  } else if (metaTitleLen > 70) {
    metaTitleScore = 4;
    metaTitleStatus = 'warn';
    metaTitleDetail = `Meta title is ${metaTitleLen} characters and will truncate in search results (max 60).`;
  }

  checks.push({
    id: 'meta-title',
    label: 'SEO Meta Title Length',
    status: metaTitleStatus,
    score: metaTitleScore,
    maxScore: 15,
    detail: metaTitleDetail,
  });

  // 2. SEO Meta Description (15 pts)
  const metaDescLen = metaDescText.length;

  let metaDescScore = 0;
  let metaDescStatus: SeoCheckStatus = 'fail';
  let metaDescDetail = 'Write a compelling SEO meta description (120–160 characters).';

  if (metaDescLen >= 120 && metaDescLen <= 160) {
    metaDescScore = 15;
    metaDescStatus = 'pass';
    metaDescDetail = `Meta description is ${metaDescLen} characters (ideal 120–160).`;
  } else if (metaDescLen >= 50 && metaDescLen <= 175) {
    metaDescScore = 8;
    metaDescStatus = 'warn';
    metaDescDetail =
      metaDescLen < 120
        ? `Meta description is ${metaDescLen} characters; aim for 120–160 characters.`
        : `Meta description is ${metaDescLen} characters; trim to <= 160 to avoid truncation.`;
  } else if (metaDescLen > 0) {
    metaDescScore = 4;
    metaDescStatus = 'warn';
    metaDescDetail = `Meta description is ${metaDescLen} characters (target 120–160).`;
  }

  checks.push({
    id: 'meta-description',
    label: 'SEO Meta Description',
    status: metaDescStatus,
    score: metaDescScore,
    maxScore: 15,
    detail: metaDescDetail,
  });

  // 3. URL Slug Quality (10 pts)
  const slugWords = slugText.split('-').filter(Boolean);

  let slugScore = 0;
  let slugStatus: SeoCheckStatus = 'fail';
  let slugDetail = 'Set a descriptive URL slug (2–7 concise words).';

  if (slugText !== 'untitled-article' && slugWords.length >= 2 && slugText.length <= 60) {
    slugScore = 10;
    slugStatus = 'pass';
    slugDetail = `Clean URL slug "/${slugText}" (${slugWords.length} words).`;
  } else if (slugText && slugText !== 'untitled-article') {
    slugScore = 5;
    slugStatus = 'warn';
    slugDetail =
      slugWords.length < 2
        ? `Slug "/${slugText}" is very short; 2–7 descriptive words perform better.`
        : `Slug "/${slugText}" is ${slugText.length} characters; keep it <= 60 characters.`;
  }

  checks.push({
    id: 'url-slug',
    label: 'URL Slug Readability',
    status: slugStatus,
    score: slugScore,
    maxScore: 10,
    detail: slugDetail,
  });

  // 4. Word Count vs Target Length (15 pts)
  const minTargetWords = TARGET_MIN_WORDS[draft.targetLength] || 900;

  let wordScore = 0;
  let wordStatus: SeoCheckStatus = 'fail';
  let wordDetail = `Article has ${totalWords} words; aim for ${minTargetWords}+ words for ${draft.targetLength} target length.`;

  if (totalWords >= minTargetWords) {
    wordScore = 15;
    wordStatus = 'pass';
    wordDetail = `${totalWords} words meets the ${minTargetWords}+ word target.`;
  } else if (totalWords >= Math.round(minTargetWords * 0.5)) {
    wordScore = 8;
    wordStatus = 'warn';
    wordDetail = `${totalWords} words written (${Math.round((totalWords / minTargetWords) * 100)}% of ${minTargetWords}-word goal).`;
  } else if (totalWords > 0) {
    wordScore = 3;
    wordStatus = 'warn';
    wordDetail = `${totalWords} words so far; expand sections toward ${minTargetWords}+ words.`;
  }

  checks.push({
    id: 'word-count',
    label: 'Article Depth & Word Count',
    status: wordStatus,
    score: wordScore,
    maxScore: 15,
    detail: wordDetail,
  });

  // 5. H2 Structure & Sections (15 pts)
  const populatedSections = draft.sections.filter((sec) => sec.heading.trim() && sec.body.trim()).length;

  let structureScore = 0;
  let structureStatus: SeoCheckStatus = 'fail';
  let structureDetail = 'Add at least 3 structured H2 sections with body paragraphs.';

  if (populatedSections >= 3) {
    structureScore = 15;
    structureStatus = 'pass';
    structureDetail = `${populatedSections} complete H2 sections organize the article cleanly.`;
  } else if (populatedSections >= 1) {
    structureScore = 8;
    structureStatus = 'warn';
    structureDetail = `${populatedSections} populated H2 section(s); aim for 3 or more H2 sections.`;
  }

  checks.push({
    id: 'heading-structure',
    label: 'H2 Section Structure',
    status: structureStatus,
    score: structureScore,
    maxScore: 15,
    detail: structureDetail,
  });

  // 6. Excerpt & Cover Image Readiness (10 pts)
  const hasGoodExcerpt = excerptText.length >= 40;
  const validCover = sanitizeCoverImageUrl(draft.coverImage);
  const hasCover = Boolean(validCover);
  const isCustomCover = hasCover && !isDeterministicSeedCover(validCover);
  const excerptCoverScore = (hasGoodExcerpt ? 5 : 0) + (hasCover ? 5 : 0);

  const excerptCoverStatus: SeoCheckStatus =
    excerptCoverScore === 10 ? 'pass' : excerptCoverScore > 0 ? 'warn' : 'fail';

  const excerptCoverDetail =
    hasGoodExcerpt && hasCover
      ? `Lead excerpt (${excerptText.length} chars) and ${isCustomCover ? 'custom ' : ''}cover image ready.`
      : !hasGoodExcerpt && !hasCover
        ? 'Add a 40+ character excerpt and a valid cover image.'
        : !hasGoodExcerpt
          ? 'Add a concise 40+ character lead excerpt for blog cards.'
          : 'Add a valid cover image URL or upload a custom cover image.';

  checks.push({
    id: 'excerpt-cover',
    label: 'Lead Excerpt & Cover Image',
    status: excerptCoverStatus,
    score: excerptCoverScore,
    maxScore: 10,
    detail: excerptCoverDetail,
  });

  // Keyword Density Stats
  const cleanKeywords = Array.from(new Set(draft.keywords.map((k) => k.trim()).filter(Boolean)));

  const keywordStats: BlogKeywordDensityItem[] = cleanKeywords.map((keyword) => {
    const kwWordLen = Math.max(1, tokenizeWords(keyword).length);
    const occurrences = countPhraseOccurrences(fullArticleText, keyword);
    const densityPct = totalWords > 0 ? Number((((occurrences * kwWordLen) / totalWords) * 100).toFixed(2)) : 0;

    const kwSlug = slugifyTitle(keyword);

    return {
      keyword,
      occurrences,
      densityPct,
      status: classifyDensity(occurrences, densityPct),
      inTitle: countPhraseOccurrences(`${titleText} ${metaTitleText}`, keyword) > 0,
      inSlug: Boolean(kwSlug && slugText.includes(kwSlug)),
      inMetaDescription: countPhraseOccurrences(metaDescText, keyword) > 0,
      inHeadings: countPhraseOccurrences(headingsCombined, keyword) > 0,
      inExcerpt: countPhraseOccurrences(excerptText, keyword) > 0,
    };
  });

  // 7. Primary Focus Keyword Placement & Density (20 pts)
  const primary = keywordStats[0];

  let kwScore = 0;
  let kwStatus: SeoCheckStatus = 'fail';
  let kwDetail = 'Add at least 1 Focus SEO Keyword on the left rail to analyze placement & density.';

  if (primary) {
    const placementPts =
      (primary.inTitle ? 6 : 0) +
      (primary.inSlug ? 4 : 0) +
      (primary.inMetaDescription ? 4 : 0) +
      (primary.inHeadings ? 3 : 0) +
      (primary.status === 'optimal' ? 3 : primary.occurrences > 0 ? 1 : 0);

    kwScore = placementPts;
    kwStatus = placementPts >= 16 ? 'pass' : placementPts >= 7 ? 'warn' : 'fail';

    const missingSpots: string[] = [];

    if (!primary.inTitle) {
      missingSpots.push('Title');
    }

    if (!primary.inSlug) {
      missingSpots.push('URL Slug');
    }

    if (!primary.inMetaDescription) {
      missingSpots.push('Meta Description');
    }

    if (!primary.inHeadings) {
      missingSpots.push('H2 Heading');
    }

    kwDetail =
      missingSpots.length === 0 && primary.status === 'optimal'
        ? `Primary keyword "${primary.keyword}" appears in Title, Slug, Meta Desc, H2s at ${primary.densityPct}% density.`
        : `Primary keyword "${primary.keyword}" (${primary.densityPct}% density): ${
            missingSpots.length > 0 ? `missing from ${missingSpots.join(', ')}` : 'adjust body density toward 0.5%–2.5%'
          }.`;
  } else {
    kwStatus = 'warn';
  }

  checks.push({
    id: 'focus-keyword',
    label: 'Primary Keyword Placement & Density',
    status: kwStatus,
    score: kwScore,
    maxScore: 20,
    detail: kwDetail,
  });

  const score = checks.reduce((sum, item) => sum + item.score, 0);
  const maxScore = checks.reduce((sum, item) => sum + item.maxScore, 0);
  const grade: BlogSeoAnalysis['grade'] = score >= 80 ? 'Strong' : score >= 50 ? 'Fair' : 'Needs Work';

  return {
    score,
    maxScore,
    grade,
    totalWords,
    passedCount: checks.filter((c) => c.status === 'pass').length,
    warningCount: checks.filter((c) => c.status === 'warn').length,
    failedCount: checks.filter((c) => c.status === 'fail').length,
    checks,
    keywordStats,
    topTerms: extractTopTerms(words, totalWords),
  };
}
