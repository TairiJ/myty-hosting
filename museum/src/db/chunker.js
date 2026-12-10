/**
 * Section-aware Markdown chunker vs. Fixed-length character chunker (for Alternative Comparison).
 */

export function slugifyAnchor(heading) {
  const slug = String(heading || 'introduction')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
  return `#${slug || 'section'}`;
}

export function estimateTokens(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.3));
}

/**
 * Chosen Approach: Splits Markdown along heading boundaries (#, ##, ###), keeping code blocks
 * intact when possible and preserving section_title + GitHub section_anchor (#querying, #filtering)
 * for traceable human review citations ([SRC-01 §Querying]).
 */
export function chunkMarkdownBySections(markdown, { maxTokens = 450, overlapTokens = 70 } = {}) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const rawSections = [];
  let currentTitle = 'Overview';
  let currentLines = [];
  let inCodeFence = false;

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCodeFence = !inCodeFence;
    }
    const headingMatch = !inCodeFence && line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      if (currentLines.join('\n').trim().length > 0) {
        rawSections.push({
          sectionTitle: currentTitle,
          sectionAnchor: slugifyAnchor(currentTitle),
          body: currentLines.join('\n').trim(),
        });
      }
      currentTitle = headingMatch[2].trim();
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }
  if (currentLines.join('\n').trim().length > 0) {
    rawSections.push({
      sectionTitle: currentTitle,
      sectionAnchor: slugifyAnchor(currentTitle),
      body: currentLines.join('\n').trim(),
    });
  }

  // Merge heading-only stub sections (e.g. `## Indexing` immediately followed by `### HNSW`)
  // into the following subsection so stub headings do not become noisy 2-word vector chunks.
  const mergedSections = [];
  for (let i = 0; i < rawSections.length; i++) {
    const cur = rawSections[i];
    const nonHeadingLines = cur.body
      .split('\n')
      .filter((l) => l.trim().length > 0 && !/^#{1,3}\s+/.test(l.trim()));
    if (nonHeadingLines.length === 0 && i + 1 < rawSections.length) {
      rawSections[i + 1].body = `${cur.body}\n\n${rawSections[i + 1].body}`;
      continue;
    }
    mergedSections.push(cur);
  }

  const chunks = [];
  let chunkIndex = 0;

  for (const sec of mergedSections) {
    const totalSecTokens = estimateTokens(sec.body);
    if (totalSecTokens <= maxTokens) {
      chunks.push({
        chunkIndex: chunkIndex++,
        sectionTitle: sec.sectionTitle,
        sectionAnchor: sec.sectionAnchor,
        content: sec.body,
        tokenCount: totalSecTokens,
      });
      continue;
    }

    // Split larger sections along double-newline blocks while keeping fenced code blocks together
    const blocks = splitPreservingCodeFences(sec.body);
    let buffer = [];
    let bufferTokens = 0;

    for (const block of blocks) {
      const bTokens = estimateTokens(block);
      if (bufferTokens + bTokens > maxTokens && buffer.length > 0) {
        const content = buffer.join('\n\n').trim();
        chunks.push({
          chunkIndex: chunkIndex++,
          sectionTitle: sec.sectionTitle,
          sectionAnchor: sec.sectionAnchor,
          content,
          tokenCount: estimateTokens(content),
        });

        // Retain trailing block(s) up to overlapTokens for context continuity
        const overlap = [];
        let oTokens = 0;
        for (let i = buffer.length - 1; i >= 0; i--) {
          const t = estimateTokens(buffer[i]);
          if (oTokens + t > overlapTokens) break;
          overlap.unshift(buffer[i]);
          oTokens += t;
        }
        buffer = [`## ${sec.sectionTitle} (cont.)`, ...overlap, block];
        bufferTokens = estimateTokens(buffer.join('\n\n'));
      } else {
        buffer.push(block);
        bufferTokens += bTokens;
      }
    }

    if (buffer.length > 0) {
      const content = buffer.join('\n\n').trim();
      chunks.push({
        chunkIndex: chunkIndex++,
        sectionTitle: sec.sectionTitle,
        sectionAnchor: sec.sectionAnchor,
        content,
        tokenCount: estimateTokens(content),
      });
    }
  }

  return chunks;
}

function splitPreservingCodeFences(text) {
  const lines = text.split('\n');
  const blocks = [];
  let current = [];
  let inFence = false;

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (!inFence && line.trim() === '') {
      if (current.length > 0) {
        blocks.push(current.join('\n'));
        current = [];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }
  return blocks;
}

/**
 * Alternative Baseline Chunker: Fixed-character sliding window without heading or code-fence awareness.
 * Used in scripts/compare_alternatives.js to quantify broken code blocks and missing section anchors.
 */
export function chunkFixedCharacters(markdown, { charSize = 1100, charOverlap = 150 } = {}) {
  const clean = String(markdown || '').replace(/\r\n/g, '\n');
  const chunks = [];
  let pos = 0;
  let idx = 0;
  while (pos < clean.length) {
    const slice = clean.slice(pos, pos + charSize).trim();
    if (slice) {
      const fenceCount = (slice.match(/```/g) || []).length;
      chunks.push({
        chunkIndex: idx++,
        sectionTitle: null,
        sectionAnchor: null,
        content: slice,
        tokenCount: estimateTokens(slice),
        hasUnclosedCodeFence: fenceCount % 2 !== 0,
      });
    }
    if (pos + charSize >= clean.length) break;
    pos += charSize - charOverlap;
  }
  return chunks;
}
