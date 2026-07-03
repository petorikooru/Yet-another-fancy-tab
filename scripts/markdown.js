// @ts-check
/**
 * Lightweight GitHub-Flavored Markdown renderer for the Quick Notes widget.
 * It intentionally supports a small, predictable subset for a new-tab UI.
 */
export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function restoreAllowedListHtml(value) {
    return value
        .replace(/&lt;(\/)?ul&gt;/gi, '<$1ul>')
        .replace(/&lt;(\/)?ol&gt;/gi, '<$1ol>')
        .replace(/&lt;(\/)?li&gt;/gi, '<$1li>')
        .replace(/&lt;br\s*\/?&gt;/gi, '<br>');
}
export function splitMarkdownTableRow(row) {
    let trimmedRow = String(row ?? '').trim();
    if (trimmedRow.startsWith('|'))
        trimmedRow = trimmedRow.slice(1);
    if (trimmedRow.endsWith('|'))
        trimmedRow = trimmedRow.slice(0, -1);
    const cells = [];
    let currentCell = '';
    let isEscaped = false;
    for (const character of trimmedRow) {
        if (isEscaped) {
            currentCell += character;
            isEscaped = false;
            continue;
        }
        if (character === '\\') {
            isEscaped = true;
            currentCell += character;
            continue;
        }
        if (character === '|') {
            cells.push(currentCell.trim().replace(/\\\|/g, '|'));
            currentCell = '';
            continue;
        }
        currentCell += character;
    }
    cells.push(currentCell.trim().replace(/\\\|/g, '|'));
    return cells;
}
export function buildMarkdownTableRow(cells) {
    return `| ${cells.map(cell => String(cell ?? '').trim()).join(' | ')} |`;
}
function parseTableAlignmentCell(cell) {
    const normalizedCell = String(cell ?? '').trim();
    if (!/^:?-{3,}:?$/.test(normalizedCell))
        return null;
    if (normalizedCell.startsWith(':') && normalizedCell.endsWith(':'))
        return 'center';
    if (normalizedCell.endsWith(':'))
        return 'right';
    return 'left';
}
function isMarkdownTableSeparator(line) {
    const cells = splitMarkdownTableRow(line);
    return cells.length > 1 && cells.every(cell => parseTableAlignmentCell(cell) !== null);
}
function isProbableMarkdownTableRow(line) {
    const trimmedLine = String(line ?? '').trim();
    return trimmedLine.includes('|') && splitMarkdownTableRow(trimmedLine).length > 1;
}
function renderMarkdownInline(value, options = {}) {
    const lineIndex = options.lineIndex ?? '';
    const cellIndex = options.cellIndex;
    const checkboxAttributes = cellIndex === undefined
        ? `data-line="${lineIndex}"`
        : `data-line="${lineIndex}" data-table-cell="${cellIndex}"`;
    let output = restoreAllowedListHtml(escapeHtml(value));
    output = output
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/~~(.*?)~~/g, '<del>$1</del>')
        .replace(/`(.*?)`/g, '<code style="background:rgba(255,255,255,0.1); font-family:monospace; padding:2px 5px; border-radius:4px; font-size:0.9em;">$1</code>')
        .replace(/\[(.*?)\]\((https?:\/\/[^\s]+)\)/g, '<a href="$2" target="_blank" style="color:var(--notes-accent);text-decoration:underline;">$1</a>')
        .replace(/(?<!href="|")\b(https?:\/\/[^\s<]+)\b/g, '<a href="$1" target="_blank" style="color:var(--notes-accent);text-decoration:underline;">$1</a>');
    output = output.replace(/- \[(x| )\]\s*/gi, (ignoredValue, checkedMarker) => {
        const checked = checkedMarker.toLowerCase() === 'x' ? 'checked' : '';
        return `<input type="checkbox" ${checkboxAttributes} ${checked} style="margin:0 6px 0 0; vertical-align:-2px;">`;
    });
    return output;
}
function renderMarkdownTable(lines, startIndex) {
    const headerCells = splitMarkdownTableRow(lines[startIndex]);
    const alignmentCells = splitMarkdownTableRow(lines[startIndex + 1]);
    const alignments = headerCells.map((ignoredValue, index) => parseTableAlignmentCell(alignmentCells[index]) || 'left');
    let rowIndex = startIndex + 2;
    const bodyRows = [];
    while (rowIndex < lines.length && isProbableMarkdownTableRow(lines[rowIndex])) {
        bodyRows.push({ line: lines[rowIndex], lineIndex: rowIndex });
        rowIndex += 1;
    }
    const headerHtml = headerCells.map((cell, index) => {
        const align = alignments[index] || 'left';
        return `<th style="text-align:${align}; padding:9px 10px; border-bottom:1px solid rgba(255,255,255,0.16); color:var(--notes-accent); font-weight:700;">${renderMarkdownInline(cell, { lineIndex: startIndex, cellIndex: index })}</th>`;
    }).join('');
    const bodyHtml = bodyRows.map(({ line, lineIndex }) => {
        const cells = splitMarkdownTableRow(line);
        const rowCellsHtml = headerCells.map((ignoredValue, cellIndex) => {
            const align = alignments[cellIndex] || 'left';
            const cell = cells[cellIndex] || '';
            return `<td style="text-align:${align}; padding:8px 10px; border-top:1px solid rgba(255,255,255,0.08); vertical-align:top;">${renderMarkdownInline(cell, { lineIndex, cellIndex })}</td>`;
        }).join('');
        return `<tr>${rowCellsHtml}</tr>`;
    }).join('');
    return {
        html: `<div class="notes-table-wrap notes-markdown-table" style="overflow-x:auto; margin:8px 0 10px; border:1px solid rgba(255,255,255,0.12); border-radius:10px; background:rgba(0,0,0,0.10);"><table style="width:100%; border-collapse:collapse; table-layout:auto;"><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
        nextIndex: rowIndex
    };
}
export function renderMarkdownToHtml(text) {
    if (!text || text.trim() === '') {
        return '<span style="opacity:0.4;">Jot down anything... GFM Markdown is supported!</span>';
    }
    const lines = String(text).split('\n');
    const renderedBlocks = [];
    let inCodeBlock = false;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        const line = lines[lineIndex];
        if (line.startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            renderedBlocks.push(inCodeBlock
                ? `<pre style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.1); padding:10px; border-radius:8px; overflow-x:auto; margin:4px 0;"><code style="font-family:'Symbols Nerd Font Mono Embedded', 'JetBrainsMono Nerd Font', monospace; font-size:0.85em;">`
                : '</code></pre>');
            continue;
        }
        if (inCodeBlock) {
            renderedBlocks.push(`${escapeHtml(line)}\n`);
            continue;
        }
        if (lineIndex + 1 < lines.length && isProbableMarkdownTableRow(line) && isMarkdownTableSeparator(lines[lineIndex + 1])) {
            const tableResult = renderMarkdownTable(lines, lineIndex);
            renderedBlocks.push(tableResult.html);
            lineIndex = tableResult.nextIndex - 1;
            continue;
        }
        if (line.match(/^(\*\*\*|---|___)\s*$/)) {
            renderedBlocks.push('<hr style="border:0; border-top:1px solid rgba(255,255,255,0.2); margin:12px 0;">');
            continue;
        }
        const headerMatch = line.match(/^(#{1,6})\s(.*)/);
        if (headerMatch) {
            const level = headerMatch[1].length;
            const size = 1.6 - (level * 0.1);
            renderedBlocks.push(`<h${level} style="font-size:${size}em; margin: 10px 0 4px; font-weight:bold; color:var(--notes-accent);">${renderMarkdownInline(headerMatch[2], { lineIndex })}</h${level}>`);
            continue;
        }
        if (line.startsWith('> ')) {
            renderedBlocks.push(`<blockquote style="border-left:3px solid var(--notes-accent); padding-left:10px; margin:6px 0; opacity:0.8; font-style:italic;">${renderMarkdownInline(line.substring(2), { lineIndex })}</blockquote>`);
            continue;
        }
        const taskMatch = line.match(/^(\s*)- \[(x| )\] (.*)/i);
        if (taskMatch) {
            const indent = taskMatch[1].length * 12;
            const isChecked = taskMatch[2].toLowerCase() === 'x' ? 'checked' : '';
            renderedBlocks.push(`<label style="display:flex; gap:8px; cursor:pointer; align-items:center; margin-bottom:4px; padding-left:${indent}px;">
        <input type="checkbox" data-line="${lineIndex}" ${isChecked} style="margin:0; flex:0 0 auto;">
        <span style="flex:1; ${isChecked ? 'text-decoration:line-through;opacity:0.5;' : ''}">${renderMarkdownInline(taskMatch[3], { lineIndex })}</span>
      </label>`);
            continue;
        }
        const unorderedMatch = line.match(/^(\s*)- (.*)/);
        if (unorderedMatch) {
            const indent = unorderedMatch[1].length * 12;
            renderedBlocks.push(`<div style="display:flex; gap:8px; margin-bottom:4px; padding-left:${indent}px;"><span style="opacity:0.6">•</span><span>${renderMarkdownInline(unorderedMatch[2], { lineIndex })}</span></div>`);
            continue;
        }
        const orderedMatch = line.match(/^(\s*)(\d+)\. (.*)/);
        if (orderedMatch) {
            const indent = orderedMatch[1].length * 12;
            renderedBlocks.push(`<div style="display:flex; gap:8px; margin-bottom:4px; padding-left:${indent}px;"><span style="opacity:0.6; font-weight:500;">${orderedMatch[2]}.</span><span>${renderMarkdownInline(orderedMatch[3], { lineIndex })}</span></div>`);
            continue;
        }
        renderedBlocks.push(line.trim() === ''
            ? '<br>'
            : `<div style="min-height:1.45em;">${renderMarkdownInline(line, { lineIndex })}</div>`);
    }
    return renderedBlocks.join('');
}

