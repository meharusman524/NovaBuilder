import { diffLines, type Change } from 'diff';
import type { ElementInfo } from '~/components/workbench/Inspector';
import type { FileMap } from '~/lib/stores/files';

export interface VisualEditApplyResult {
  matched: boolean;
  filePath?: string;
  originalContent?: string;
  updatedContent?: string;
  summary: string;
  diffChanges: Change[];
  reason?: string;
}

const SOURCE_FILE_PATTERN = /\.(tsx|jsx|html|htm|vue|svelte|astro)$/i;

function cssPropToCamelCase(property: string): string {
  return property.replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

interface CandidateMatch {
  filePath: string;
  content: string;
  tagStart: number;
  tagEnd: number;
  score: number;
}

function findTagOpenings(
  content: string,
  tagName: string,
): Array<{ start: number; end: number; openTag: string; innerEnd?: number }> {
  const results: Array<{ start: number; end: number; openTag: string; innerEnd?: number }> = [];
  const openRegex = new RegExp(`<${escapeRegExp(tagName)}(?=\\s|>)`, 'gi');

  let match: RegExpExecArray | null;

  while ((match = openRegex.exec(content)) !== null) {
    const start = match.index;

    let cursor = start + match[0].length;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let braceDepth = 0;
    let foundEnd = -1;

    while (cursor < content.length) {
      const char = content[cursor];
      const prev = content[cursor - 1];

      if (inSingleQuote) {
        if (char === "'" && prev !== '\\') {
          inSingleQuote = false;
        }
      } else if (inDoubleQuote) {
        if (char === '"' && prev !== '\\') {
          inDoubleQuote = false;
        }
      } else if (char === "'") {
        inSingleQuote = true;
      } else if (char === '"') {
        inDoubleQuote = true;
      } else if (char === '{') {
        braceDepth++;
      } else if (char === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (char === '>' && braceDepth === 0) {
        foundEnd = cursor + 1;
        break;
      }

      cursor++;
    }

    if (foundEnd !== -1) {
      const openTag = content.slice(start, foundEnd);
      const closeTag = `</${tagName}>`;
      const closeIndex = content.toLowerCase().indexOf(closeTag.toLowerCase(), foundEnd);
      results.push({
        start,
        end: foundEnd,
        openTag,
        innerEnd: closeIndex !== -1 ? closeIndex : undefined,
      });
    }
  }

  return results;
}

function scoreCandidate(openTag: string, innerContent: string, elementInfo: ElementInfo): number {
  let score = 1;

  if (elementInfo.id) {
    const idPattern = new RegExp(
      `id=(?:["']${escapeRegExp(elementInfo.id)}["']|\\{["']${escapeRegExp(elementInfo.id)}["']\\})`,
    );

    if (!idPattern.test(openTag)) {
      return 0;
    }

    score += 50;
  }

  const classes = elementInfo.className
    .split(/\s+/)
    .map((cls) => cls.trim())
    .filter((cls) => cls && !cls.startsWith('inspector-'));

  if (classes.length > 0) {
    let classMatches = 0;

    for (const cls of classes) {
      if (openTag.includes(cls)) {
        classMatches++;
      }
    }

    if (classMatches > 0) {
      score += classMatches * 10;

      if (classMatches === classes.length) {
        score += 10;
      }
    } else if (!elementInfo.id) {
      score -= 2;
    }
  }

  const normalizedInner = innerContent
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const normalizedTargetText = elementInfo.textContent.replace(/\s+/g, ' ').trim();

  if (normalizedTargetText && normalizedInner === normalizedTargetText) {
    score += 25;
  } else if (normalizedTargetText && normalizedInner.includes(normalizedTargetText.slice(0, 32))) {
    score += 10;
  }

  return score;
}

function applyJsxInlineStyles(openTag: string, styleEdits: Array<{ property: string; value: string }>): string {
  const entries = styleEdits.map(({ property, value }) => `${cssPropToCamelCase(property)}: ${JSON.stringify(value)}`);
  const stylePropRegex = /\bstyle=\{\{([\s\S]*?)\}\}/;
  const existingMatch = stylePropRegex.exec(openTag);

  if (existingMatch) {
    const body = existingMatch[1].trim();
    const updatedMap = new Map<string, string>();

    for (const part of body.split(',')) {
      const trimmed = part.trim();

      if (!trimmed) {
        continue;
      }

      const colonIdx = trimmed.indexOf(':');

      if (colonIdx !== -1) {
        const key = trimmed.slice(0, colonIdx).trim();
        const val = trimmed.slice(colonIdx + 1).trim();
        updatedMap.set(key, val);
      }
    }

    for (const { property, value } of styleEdits) {
      updatedMap.set(cssPropToCamelCase(property), JSON.stringify(value));
    }

    const serialized = Array.from(updatedMap.entries())
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');

    return openTag.replace(stylePropRegex, `style={{ ${serialized} }}`);
  }

  const closing = openTag.endsWith('/>') ? '/>' : '>';

  return `${openTag.slice(0, openTag.length - closing.length)} style={{ ${entries.join(', ')} }}${closing}`;
}

function applyHtmlInlineStyles(openTag: string, styleEdits: Array<{ property: string; value: string }>): string {
  const styleAttrRegex = /\bstyle=(["'])([\s\S]*?)\1/;
  const existingMatch = styleAttrRegex.exec(openTag);

  if (existingMatch) {
    const quote = existingMatch[1];
    const body = existingMatch[2];
    const styleMap = new Map<string, string>();

    for (const declaration of body.split(';')) {
      const trimmed = declaration.trim();

      if (!trimmed) {
        continue;
      }

      const colonIdx = trimmed.indexOf(':');

      if (colonIdx !== -1) {
        styleMap.set(trimmed.slice(0, colonIdx).trim().toLowerCase(), trimmed.slice(colonIdx + 1).trim());
      }
    }

    for (const { property, value } of styleEdits) {
      styleMap.set(property.toLowerCase(), value);
    }

    const serialized = Array.from(styleMap.entries())
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');

    return openTag.replace(styleAttrRegex, `style=${quote}${serialized}${quote}`);
  }

  const serialized = styleEdits.map(({ property, value }) => `${property}: ${value}`).join('; ');
  const closing = openTag.endsWith('/>') ? '/>' : '>';

  return `${openTag.slice(0, openTag.length - closing.length)} style="${serialized}"${closing}`;
}

export function findAndApplyVisualEdits(fileMap: FileMap, elementInfo: ElementInfo): VisualEditApplyResult {
  const visualEdits = elementInfo.visualEdits ?? [];

  if (visualEdits.length === 0) {
    return {
      matched: false,
      summary: 'No visual edits to apply.',
      diffChanges: [],
      reason: 'Make at least one style or text change before applying to source code.',
    };
  }

  const tagName = elementInfo.tagName.toLowerCase();
  const candidates: CandidateMatch[] = [];

  for (const [filePath, dirent] of Object.entries(fileMap)) {
    if (dirent?.type !== 'file' || dirent.isBinary || !SOURCE_FILE_PATTERN.test(filePath)) {
      continue;
    }

    const content = dirent.content;
    const openings = findTagOpenings(content, tagName);

    for (const opening of openings) {
      const inner = opening.innerEnd !== undefined ? content.slice(opening.end, opening.innerEnd) : '';
      const score = scoreCandidate(opening.openTag, inner, elementInfo);

      if (score >= 20) {
        candidates.push({
          filePath,
          content,
          tagStart: opening.start,
          tagEnd: opening.end,
          score,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      matched: false,
      summary: `Could not uniquely locate <${tagName}> in project source files.`,
      diffChanges: [],
      reason:
        'This element may be generated dynamically or lack an id/className/text match. Use "Ask AI to Apply" to update the component safely.',
    };
  }

  candidates.sort((a, b) => b.score - a.score);

  if (candidates.length > 1 && candidates[0].score === candidates[1].score) {
    return {
      matched: false,
      summary: `Multiple source matches found for <${tagName}>.`,
      diffChanges: [],
      reason:
        'Ambiguous match across multiple elements with identical attributes/text. Use "Ask AI to Apply" so the intended instance is updated.',
    };
  }

  const best = candidates[0];
  const isHtml = /\.(html|htm|vue|svelte|astro)$/i.test(best.filePath);
  const styleEdits = visualEdits.filter((edit) => edit.property !== 'textContent');
  const textEdit = visualEdits.find((edit) => edit.property === 'textContent');

  let updatedContent = best.content;

  const originalOpenTag = best.content.slice(best.tagStart, best.tagEnd);

  let nextOpenTag = originalOpenTag;

  if (styleEdits.length > 0) {
    nextOpenTag = isHtml
      ? applyHtmlInlineStyles(originalOpenTag, styleEdits)
      : applyJsxInlineStyles(originalOpenTag, styleEdits);
  }

  updatedContent = updatedContent.slice(0, best.tagStart) + nextOpenTag + updatedContent.slice(best.tagEnd);

  if (textEdit && !elementInfo.hasChildElements) {
    const closeTag = `</${tagName}>`;
    const newOpenEnd = best.tagStart + nextOpenTag.length;
    const closeIdx = updatedContent.toLowerCase().indexOf(closeTag.toLowerCase(), newOpenEnd);

    if (closeIdx !== -1) {
      const innerRaw = updatedContent.slice(newOpenEnd, closeIdx);

      if (!innerRaw.includes('{') && !innerRaw.includes('<')) {
        const leadingSpace = /^\s*/.exec(innerRaw)?.[0] ?? '';
        const trailingSpace = /\s*$/.exec(innerRaw)?.[0] ?? '';
        updatedContent =
          updatedContent.slice(0, newOpenEnd) +
          leadingSpace +
          escapeHtmlText(textEdit.value) +
          trailingSpace +
          updatedContent.slice(closeIdx);
      }
    }
  }

  if (updatedContent === best.content) {
    return {
      matched: false,
      summary: `Located <${tagName}> in ${best.filePath}, but no static source replacement was applicable.`,
      diffChanges: [],
      reason: 'Element content uses dynamic JSX expressions. Use "Ask AI to Apply" to modify it.',
    };
  }

  const diffChanges = diffLines(best.content.replace(/\r\n/g, '\n'), updatedContent.replace(/\r\n/g, '\n'));

  return {
    matched: true,
    filePath: best.filePath,
    originalContent: best.content,
    updatedContent,
    summary: `Updated <${tagName}> in ${best.filePath}`,
    diffChanges,
  };
}
