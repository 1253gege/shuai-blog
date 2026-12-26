'use strict';

(function (root) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => entities[character]);
  const unescapeHtml = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g,
    (entity) => Object.keys(entities).find((key) => entities[key] === entity));

  const inlinePattern = /\\(?<escaped>[\\`*_[\]~|!])|`(?<code>[^`\n]+)`|(?<image>!)?\[(?<label>[^\[\]]*)\]\((?<url>(?:[^()\s]|\([^()\s]*\))*)\)|(?<strong>\*\*|__)(?<bold>.+?)\k<strong>|~~(?<strike>.+?)~~|(?<em>\*|_)(?<italic>.+?)\k<em>/g;

  function safeUrl(url, image) {
    // 浏览器会忽略部分控制字符，也会把反斜线当作路径分隔符。
    if (/[\u0000-\u0020\u007f\\]/.test(url)) return false;
    return /^https?:\/\//i.test(url) || /^\/(?!\/)/.test(url) ||
      (!image && /^(?:mailto:|#)/i.test(url));
  }

  function inline(text, plain = false, depth = 0, allowLinks = true) {
    if (depth >= 12) return text;
    return text.replace(inlinePattern, (match, ...args) => {
      const { escaped, code, image, label, url, bold, strike, italic } = args.at(-1);
      const format = (value) => inline(value, plain, depth + 1, allowLinks);
      if (escaped) return escaped;
      if (code !== undefined) return plain ? code : `<code>${code}</code>`;
      if (label !== undefined) {
        const labelHtml = inline(label, plain, depth + 1, false);
        if (plain || !allowLinks || !safeUrl(url, image)) return labelHtml;
        if (image) return `<img src="${url}" alt="${label}">`;
        return `<a href="${url}">${labelHtml}</a>`;
      }
      if (bold !== undefined) return plain ? format(bold) : `<strong>${format(bold)}</strong>`;
      if (strike !== undefined) return plain ? format(strike) : `<del>${format(strike)}</del>`;
      return plain ? format(italic) : `<em>${format(italic)}</em>`;
    });
  }

  const fence = /^ {0,3}(`{3,}|~{3,})(?:[ \t]*([\w+-]+))?[ \t]*$/;
  const heading = /^ {0,3}(#{1,4})[ \t]+(.+)$/;
  const quote = /^ {0,3}&gt;[ \t]?/;
  const rule = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
  const list = /^( *)([-+*]|\d{1,9}[.)])[ \t]+(.+)$/;

  function listItem(line) {
    const match = list.exec(line);
    if (!match) return null;
    const [, indent, marker, text] = match;
    return { indent: indent.length, ordered: /^\d/.test(marker), marker, text };
  }

  function renderList(lines, start, depth = 0) {
    const first = listItem(lines[start]);
    const tag = first.ordered ? 'ol' : 'ul';
    const number = Number.parseInt(first.marker, 10);
    const opening = first.ordered && number !== 1 ? `<ol start="${number}">` : `<${tag}>`;
    const items = [];
    let index = start;
    while (index < lines.length) {
      const item = listItem(lines[index]);
      if (!item || item.indent !== first.indent || item.ordered !== first.ordered || rule.test(lines[index])) break;
      index++;
      let html = inline(item.text);
      let child = listItem(lines[index] || '');
      while (child && child.indent > first.indent && !rule.test(lines[index])) {
        if (depth === 0) {
          const nested = renderList(lines, index, 1);
          html += '\n' + nested.html;
          index = nested.next;
        } else {
          // 只生成一层子列表，更深的项目保留为文本。
          html += '\n' + inline(lines[index].trim());
          index++;
        }
        child = listItem(lines[index] || '');
      }
      items.push(`<li>${html}</li>`);
    }
    return { html: `${opening}\n${items.join('\n')}\n</${tag}>`, next: index };
  }

  function tableCells(line) {
    return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
      .split(/(?<!\\)\|/).map((cell) => cell.trim());
  }

  function tableAt(lines, index) {
    const header = lines[index];
    const separator = lines[index + 1];
    if (!header?.includes('|') || !separator) return null;
    const cells = tableCells(header);
    const delimiters = tableCells(separator);
    if (cells.length !== delimiters.length || !delimiters.every((cell) => /^:?-{3,}:?$/.test(cell))) return null;
    return { cells, delimiters };
  }

  function renderTable(lines, start, { cells, delimiters }) {
    function row(values, tag) {
      return '<tr>' + delimiters.map((delimiter, column) => {
        const align = delimiter.endsWith(':') ? (delimiter.startsWith(':') ? 'center' : 'right')
          : (delimiter.startsWith(':') ? 'left' : '');
        const attribute = align ? ` align="${align}"` : '';
        return `<${tag}${attribute}>${inline(values[column] || '')}</${tag}>`;
      }).join('') + '</tr>';
    }

    let index = start + 2;
    const rows = [];
    while (lines[index]?.includes('|') && !heading.test(lines[index]) && !quote.test(lines[index]) &&
           !fence.test(lines[index]) && !listItem(lines[index]) && !tableAt(lines, index)) {
      rows.push(row(tableCells(lines[index]), 'td'));
      index++;
    }
    return {
      html: `<table>\n<thead>${row(cells, 'th')}</thead>\n<tbody>${rows.join('\n')}</tbody>\n</table>`,
      next: index,
    };
  }

  function parse(md) {
    // 先统一转义输入，再由固定模板生成可用的 HTML 元素和属性。
    const lines = escapeHtml(String(md ?? '')).replace(/\r\n?/g, '\n').split('\n');
    const toc = [];

    function renderBlocks(input, depth = 0) {
      const output = [];
      let index = 0;
      while (index < input.length) {
        const line = input[index];
        const opening = fence.exec(line);
        const title = heading.exec(line);
        const table = tableAt(input, index);
        if (!line.trim()) {
          index++;
        } else if (opening) {
          const [, marker, language] = opening;
          const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
          const code = [];
          index++;
          while (index < input.length && !closing.test(input[index])) code.push(input[index++]);
          if (index < input.length) index++;
          const attribute = language ? ` class="language-${language}"` : '';
          output.push(`<pre><code${attribute}>${code.join('\n')}</code></pre>`);
        } else if (title) {
          const level = title[1].length;
          const label = title[2].trim().replace(/\s+#+$/, '');
          const id = `heading-${toc.length + 1}`;
          toc.push({ level, text: unescapeHtml(inline(label, true)), id });
          output.push(`<h${level} id="${id}">${inline(label)}</h${level}>`);
          index++;
        } else if (rule.test(line)) {
          output.push('<hr>');
          index++;
        } else if (quote.test(line) && depth < 12) {
          const quoted = [];
          while (index < input.length && quote.test(input[index])) {
            quoted.push(input[index++].replace(quote, ''));
          }
          output.push(`<blockquote>\n${renderBlocks(quoted, depth + 1)}\n</blockquote>`);
        } else if (listItem(line)) {
          const result = renderList(input, index);
          output.push(result.html);
          index = result.next;
        } else if (table) {
          const result = renderTable(input, index, table);
          output.push(result.html);
          index = result.next;
        } else {
          const paragraph = [line.trim()];
          index++;
          while (index < input.length && input[index].trim() && !fence.test(input[index]) &&
                 !heading.test(input[index]) && !rule.test(input[index]) && !quote.test(input[index]) &&
                 !listItem(input[index]) && !tableAt(input, index)) {
            paragraph.push(input[index++].trim());
          }
          output.push(`<p>${inline(paragraph.join(' '))}</p>`);
        }
      }
      return output.join('\n');
    }

    return { html: renderBlocks(lines), toc };
  }

  const markdown = {
    renderMarkdown: (md) => parse(md).html,
    extractToc: (md) => parse(md).toc,
  };
  if (typeof module !== 'undefined') module.exports = markdown;
  root.BlogMarkdown = markdown;
})(globalThis);
