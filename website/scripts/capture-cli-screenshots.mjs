/**
 * Capture CLI output as terminal-style PNG screenshots.
 * Renders ANSI-colored output as SVG → PNG using sharp.
 *
 * Run from website/: node scripts/capture-cli-screenshots.mjs
 */

import { execSync } from 'child_process';
import { mkdirSync } from 'fs';
import { resolve } from 'path';
import sharp from 'sharp';

const CLI = resolve('..', 'packages/cli/bin/notecove');
const OUTPUT_DIR = resolve('public/images/screenshots');
mkdirSync(OUTPUT_DIR, { recursive: true });

function runCli(args) {
  try {
    return execSync(`${CLI} ${args}`, {
      cwd: resolve('..'),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '1' },
      timeout: 15000,
    });
  } catch (e) {
    return e.stdout || e.message;
  }
}

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Parse ANSI string into spans of { text, color, bold }
 */
function parseAnsiSpans(str) {
  const spans = [];
  const colorMap = {
    '30': '#4a4a4a', '31': '#e74c3c', '32': '#2ecc71', '33': '#f1c40f',
    '34': '#3498db', '35': '#9b59b6', '36': '#1abc9c', '37': '#ecf0f1',
    '90': '#7f8c8d', '91': '#e74c3c', '92': '#2ecc71', '93': '#f1c40f',
    '94': '#3498db', '95': '#9b59b6', '96': '#1abc9c', '97': '#ffffff',
  };

  let color = '#d4d4d4';
  let bold = false;
  let buf = '';
  let i = 0;

  function flush() {
    if (buf) { spans.push({ text: buf, color, bold }); buf = ''; }
  }

  while (i < str.length) {
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      flush();
      const end = str.indexOf('m', i);
      if (end !== -1) {
        const codes = str.slice(i + 2, end).split(';');
        for (const code of codes) {
          if (code === '0') { color = '#d4d4d4'; bold = false; }
          else if (code === '1') { bold = true; }
          else if (code === '2') { color = '#7f8c8d'; }
          else if (colorMap[code]) { color = colorMap[code]; }
        }
        i = end + 1;
        continue;
      }
    }
    buf += str[i];
    i++;
  }
  flush();
  return spans;
}

function escXml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function spansToSvg(spans) {
  return spans.map(s => {
    const weight = s.bold ? ' font-weight="bold"' : '';
    return `<tspan fill="${s.color}"${weight}>${escXml(s.text)}</tspan>`;
  }).join('');
}

async function renderTerminal(title, output, filename, opts = {}) {
  const lines = output.split('\n');
  // Remove trailing empty lines
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();

  const maxChars = Math.max(...lines.map(l => stripAnsi(l).length), 50);
  const lineHeight = 22;
  const charWidth = 8.4;
  const paddingX = 28;
  const paddingY = 20;
  const titleBarHeight = 40;

  const contentLines = [];

  if (opts.showPrompt) {
    contentLines.push({
      spans: [
        { text: '~ ', color: '#2ecc71', bold: true },
        { text: '$ ', color: '#d4d4d4', bold: false },
        { text: opts.promptText || `notecove ${title}`, color: '#ffffff', bold: false },
      ]
    });
    contentLines.push({ spans: [] }); // blank line after prompt
  }

  for (const line of lines) {
    contentLines.push({ spans: parseAnsiSpans(line) });
  }

  const promptChars = opts.promptText ? opts.promptText.length + 4 : 0;
  const effectiveMaxChars = Math.max(maxChars, promptChars);

  const width = Math.max(Math.ceil(effectiveMaxChars * charWidth) + paddingX * 2, 560);
  const height = titleBarHeight + contentLines.length * lineHeight + paddingY * 2;

  let svgContent = '';
  for (let i = 0; i < contentLines.length; i++) {
    const y = titleBarHeight + paddingY + i * lineHeight + lineHeight * 0.75;
    const line = contentLines[i];
    if (line.spans.length === 0) {
      continue; // blank line
    }
    svgContent += `  <text x="${paddingX}" y="${y}" font-family="'JetBrains Mono', 'SF Mono', 'Menlo', 'Courier New', monospace" font-size="14" xml:space="preserve">${spansToSvg(line.spans)}</text>\n`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><clipPath id="rc"><rect width="${width}" height="${height}" rx="12"/></clipPath></defs>
<g clip-path="url(#rc)">
  <rect width="${width}" height="${height}" fill="#1e1e2e" rx="12"/>
  <rect width="${width}" height="${titleBarHeight}" fill="#181825"/>
  <circle cx="20" cy="${titleBarHeight / 2}" r="6" fill="#f38ba8"/>
  <circle cx="40" cy="${titleBarHeight / 2}" r="6" fill="#f9e2af"/>
  <circle cx="60" cy="${titleBarHeight / 2}" r="6" fill="#a6e3a1"/>
  <text x="${width / 2}" y="${titleBarHeight / 2 + 5}" font-family="'SF Pro', system-ui, sans-serif" font-size="13" fill="#6c7086" text-anchor="middle">${escXml(title)}</text>
${svgContent}</g>
</svg>`;

  const pngPath = resolve(OUTPUT_DIR, filename);
  await sharp(Buffer.from(svg)).png().toFile(pngPath);
  console.log(`  ${filename} (${width}x${height})`);
}

// Capture commands
console.log('Capturing CLI screenshots...');

const projectList = runCli('project list');
await renderTerminal('notecove — projects', projectList, 'cli-project-list.png', {
  showPrompt: true,
  promptText: 'notecove project list',
});

const taskList = runCli('task list --project NOTE');
// Trim to first 15 tasks for readability
const taskLines = taskList.split('\n');
const taskListTrimmed = taskLines.slice(0, Math.min(taskLines.length, 18)).join('\n');
await renderTerminal('notecove — tasks', taskListTrimmed, 'cli-task-list.png', {
  showPrompt: true,
  promptText: 'notecove task list --project NOTE',
});

const noteList = runCli('note list');
const noteListTrimmed = noteList.split('\n').slice(0, 14).join('\n');
await renderTerminal('notecove — notes', noteListTrimmed, 'cli-note-list.png', {
  showPrompt: true,
  promptText: 'notecove note list',
});

const searchResult = runCli('search "sync"');
const searchTrimmed = searchResult.split('\n').slice(0, 18).join('\n');
await renderTerminal('notecove — search', searchTrimmed, 'cli-search.png', {
  showPrompt: true,
  promptText: 'notecove search "sync"',
});

console.log('Done!');
