'use strict';
/* Koder 2.0 frontend — Monaco IDE with command palette, themes, settings,
   workspace search, multi-tab editing and Welcome/Advanced modes. */

// ------------------------------------------------------------------- state
let editor = null;
let activeTab = null;
let openTabs = [];
const models = {};        // path -> monaco model
const originalCache = {}; // path -> last saved content
const collapsedFolders = new Set();
let workspaceTree = [];
let modalCallback = null;
let autosaveTimer = null;

const SETTINGS_KEY = 'koder2-settings';
const settings = Object.assign(
  { theme: 'dracula', fontSize: 14, minimap: true, autosave: false, mode: 'welcome' },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
);
function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// -------------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const monacoContainer = $('monaco-container');
const welcomeScreen = $('welcome-screen');
const tabsBar = $('tabs-bar');
const fileExplorer = $('file-explorer');
const consoleOutput = $('console-output');
const executionStats = $('execution-stats');
const activeFileIndicator = $('active-file-indicator');
const langStatus = $('lang-status');
const modalContainer = $('modal-container');
const modalTitle = $('modal-title');
const modalInput = $('modal-input');
const modalError = $('modal-error');

// ----------------------------------------------------------------- themes
const MONACO_THEMES = {
  dracula: {
    base: 'vs-dark', inherit: true,
    rules: [
      { token: 'keyword', foreground: 'ff79c6' },
      { token: 'string', foreground: 'f1fa8c' },
      { token: 'number', foreground: 'bd93f9' },
      { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
      { token: 'identifier', foreground: 'f8f8f2' },
    ],
    colors: {
      'editor.background': '#282a36',
      'editor.foreground': '#f8f8f2',
      'editorLineNumber.foreground': '#6272a4',
      'editorCursor.foreground': '#f8f8f2',
      'editor.selectionBackground': '#44475a',
    },
  },
  midnight: {
    base: 'vs-dark', inherit: true,
    rules: [
      { token: 'keyword', foreground: '7aa2f7' },
      { token: 'string', foreground: '9ece6a' },
      { token: 'number', foreground: 'ff9e64' },
      { token: 'comment', foreground: '565f89', fontStyle: 'italic' },
    ],
    colors: {
      'editor.background': '#0b1026',
      'editor.foreground': '#c0caf5',
      'editorLineNumber.foreground': '#3b4261',
      'editorCursor.foreground': '#7aa2f7',
      'editor.selectionBackground': '#283457',
    },
  },
  light: {
    base: 'vs', inherit: true,
    rules: [
      { token: 'keyword', foreground: 'd73a49' },
      { token: 'string', foreground: '032f62' },
      { token: 'number', foreground: '005cc5' },
      { token: 'comment', foreground: '6a737d', fontStyle: 'italic' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#24292e',
      'editorLineNumber.foreground': '#959da5',
      'editor.selectionBackground': '#c8e1ff',
    },
  },
};

function applyTheme(theme) {
  settings.theme = MONACO_THEMES[theme] ? theme : 'dracula';
  document.documentElement.dataset.theme = settings.theme;
  $('setting-theme').value = settings.theme;
  if (window.monaco) monaco.editor.setTheme('koder-' + settings.theme);
  saveSettings();
}

function applyEditorSettings() {
  $('setting-font-size').value = settings.fontSize;
  $('setting-font-size-value').textContent = settings.fontSize;
  $('setting-minimap').checked = settings.minimap;
  $('setting-autosave').checked = settings.autosave;
  if (editor) {
    editor.updateOptions({
      fontSize: settings.fontSize,
      minimap: { enabled: settings.minimap },
    });
  }
  saveSettings();
}

// ---------------------------------------------------------------- console
function showConsoleLine(text, className = '') {
  const line = document.createElement('div');
  line.className = 'console-line ' + className;
  line.textContent = text;
  consoleOutput.appendChild(line);
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
}
function clearConsole() { consoleOutput.innerHTML = ''; }

function toggleConsole(force) {
  const panel = $('console-panel');
  const collapsed = force !== undefined ? force : !panel.classList.contains('collapsed');
  panel.classList.toggle('collapsed', collapsed);
  $('btn-toggle-console').innerHTML =
    `<i class="fa-solid fa-chevron-${collapsed ? 'up' : 'down'}"></i>`;
  if (editor) editor.layout();
}

// ------------------------------------------------------------------- mode
function setAppMode(mode, announce = true) {
  settings.mode = mode;
  saveSettings();
  $('mode-welcome-btn').classList.toggle('active', mode === 'welcome');
  $('mode-advanced-btn').classList.toggle('active', mode === 'advanced');
  $('console-panel').classList.toggle('expanded', mode === 'advanced');
  if (mode === 'welcome') {
    if (!activeTab) {
      welcomeScreen.style.display = 'flex';
      monacoContainer.style.display = 'none';
    }
    if (announce) showConsoleLine('[Koder] Welcome Mode activated. Guide enabled.', 'system-line');
  } else {
    welcomeScreen.style.display = 'none';
    monacoContainer.style.display = 'block';
    if (!activeTab) {
      openFile(openTabs[0] || 'counter_app.spark');
    } else if (editor) {
      editor.focus();
    }
    if (announce) showConsoleLine('[Koder] Advanced Mode activated. Terminal expanded.', 'system-line');
  }
  if (editor) editor.layout();
}

// -------------------------------------------------------------- languages
const LANGUAGE_BY_EXT = {
  js: ['javascript', 'JavaScript'], mjs: ['javascript', 'JavaScript'],
  cjs: ['javascript', 'JavaScript'], py: ['python', 'Python'],
  cs: ['csharp', 'C#'], spark: ['spark', 'Spark'],
  json: ['json', 'JSON'], md: ['markdown', 'Markdown'],
  html: ['html', 'HTML'], css: ['css', 'CSS'],
};
function languageFor(filePath) {
  const ext = filePath.split('.').pop().toLowerCase();
  return LANGUAGE_BY_EXT[ext] || ['plaintext', 'Plain Text'];
}
function badgeFor(name) {
  const ext = name.split('.').pop().toLowerCase();
  const badges = { js: ['js', 'JS'], mjs: ['js', 'JS'], py: ['py', 'PY'], cs: ['cs', 'C#'], spark: ['spark', 'SP'] };
  return badges[ext] || null;
}

// ------------------------------------------------------------------ files
async function refreshWorkspace() {
  try {
    const data = await (await fetch('/api/files')).json();
    if (!data.success) throw new Error(data.error);
    workspaceTree = data.files;
    renderFileTree();
  } catch (err) {
    showConsoleLine(`[Error loading workspace] ${err.message}`, 'error-line');
  }
}

function renderFileTree() {
  fileExplorer.innerHTML = '';
  if (workspaceTree.length === 0) {
    fileExplorer.innerHTML = '<div class="loading-spinner">Workspace is empty.</div>';
    return;
  }
  const renderLevel = (items, container, depth) => {
    for (const item of items) {
      const isDir = item.type === 'directory';
      const row = document.createElement('div');
      row.className = 'tree-item' + (activeTab === item.path ? ' active' : '');
      row.style.paddingLeft = `${8 + depth * 16}px`;

      const content = document.createElement('div');
      content.className = 'tree-item-content';
      const badge = !isDir && badgeFor(item.name);
      if (isDir) {
        const icon = document.createElement('i');
        icon.className = 'tree-icon fa-solid ' +
          (collapsedFolders.has(item.path) ? 'fa-folder' : 'fa-folder-open');
        content.appendChild(icon);
      } else if (badge) {
        const el = document.createElement('div');
        el.className = 'file-icon-badge ' + badge[0];
        el.textContent = badge[1];
        content.appendChild(el);
      } else {
        const icon = document.createElement('i');
        icon.className = 'tree-icon fa-regular fa-file generic-file-color';
        content.appendChild(icon);
      }
      const label = document.createElement('span');
      label.className = 'tree-item-label';
      label.textContent = item.name;
      label.title = item.path;
      content.appendChild(label);
      content.addEventListener('click', () => {
        if (isDir) {
          if (collapsedFolders.has(item.path)) collapsedFolders.delete(item.path);
          else collapsedFolders.add(item.path);
          renderFileTree();
        } else {
          openFile(item.path);
        }
      });
      row.appendChild(content);

      const actions = document.createElement('div');
      actions.className = 'tree-item-actions';
      const renameBtn = document.createElement('button');
      renameBtn.className = 'tree-action-btn';
      renameBtn.title = 'Rename';
      renameBtn.innerHTML = '<i class="fa-solid fa-pen-to-square"></i>';
      renameBtn.addEventListener('click', (e) => { e.stopPropagation(); triggerRename(item.path); });
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'tree-action-btn';
      deleteBtn.title = 'Delete';
      deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
      deleteBtn.addEventListener('click', (e) => { e.stopPropagation(); triggerDelete(item.path); });
      actions.append(renameBtn, deleteBtn);
      row.appendChild(actions);
      container.appendChild(row);

      if (isDir && item.children && !collapsedFolders.has(item.path)) {
        renderLevel(item.children, container, depth + 1);
      }
    }
  };
  renderLevel(workspaceTree, fileExplorer, 0);
}

function flattenFiles(items = workspaceTree, acc = []) {
  for (const item of items) {
    if (item.type === 'directory') flattenFiles(item.children || [], acc);
    else acc.push(item.path);
  }
  return acc;
}

function isDirty(filePath) {
  return models[filePath] && models[filePath].getValue() !== originalCache[filePath];
}

async function openFile(filePath, lineNumber) {
  if (!editor) {
    showConsoleLine('[Koder] Editor not loaded yet (Monaco CDN).', 'error-line');
    return;
  }
  try {
    if (!models[filePath]) {
      const data = await (await fetch('/api/file?path=' + encodeURIComponent(filePath))).json();
      if (!data.success) throw new Error(data.error);
      originalCache[filePath] = data.content;
      models[filePath] = monaco.editor.createModel(data.content, languageFor(filePath)[0]);
      models[filePath].onDidChangeContent(() => {
        updateTabDirtyState(filePath);
        if (settings.autosave && filePath === activeTab) {
          clearTimeout(autosaveTimer);
          autosaveTimer = setTimeout(saveCurrentFile, 1000);
        }
      });
    }
    if (!openTabs.includes(filePath)) openTabs.push(filePath);
    activeTab = filePath;
    welcomeScreen.style.display = 'none';
    monacoContainer.style.display = 'block';
    editor.setModel(models[filePath]);
    activeFileIndicator.textContent = filePath;
    langStatus.textContent = languageFor(filePath)[1];
    renderTabs();
    renderFileTree();
    editor.focus();
    if (lineNumber) {
      editor.setPosition({ lineNumber, column: 1 });
      editor.revealLineInCenter(lineNumber);
    }
  } catch (err) {
    showConsoleLine(`[Error opening file] ${err.message}`, 'error-line');
  }
}

function renderTabs() {
  tabsBar.innerHTML = '';
  for (const tabPath of openTabs) {
    const tab = document.createElement('div');
    tab.className = 'tab' + (tabPath === activeTab ? ' active' : '') + (isDirty(tabPath) ? ' unsaved' : '');
    const label = document.createElement('span');
    label.textContent = tabPath.split('/').pop();
    label.title = tabPath;
    label.addEventListener('click', () => openFile(tabPath));
    const dot = document.createElement('span');
    dot.className = 'tab-unsaved';
    const close = document.createElement('span');
    close.className = 'tab-close';
    close.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    close.addEventListener('click', (e) => closeTab(e, tabPath));
    tab.append(label, dot, close);
    tabsBar.appendChild(tab);
  }
}

function updateTabDirtyState() { renderTabs(); }

function closeTab(event, filePath) {
  event.stopPropagation();
  if (isDirty(filePath) &&
      !confirm(`"${filePath}" has unsaved changes. Close it anyway?`)) return;
  if (models[filePath]) { models[filePath].dispose(); delete models[filePath]; }
  delete originalCache[filePath];
  openTabs = openTabs.filter((t) => t !== filePath);
  if (activeTab === filePath) {
    if (openTabs.length > 0) {
      openFile(openTabs[openTabs.length - 1]);
      return;
    }
    activeTab = null;
    activeFileIndicator.textContent = 'No File Open';
    langStatus.textContent = 'Plain Text';
    if (settings.mode === 'welcome') {
      welcomeScreen.style.display = 'flex';
      monacoContainer.style.display = 'none';
    }
  }
  renderTabs();
  renderFileTree();
}

// ------------------------------------------------------------- save / run
async function saveCurrentFile() {
  if (!activeTab || !editor) return true;
  const content = editor.getValue();
  try {
    const data = await (await fetch('/api/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: activeTab, content }),
    })).json();
    if (!data.success) throw new Error(data.error);
    originalCache[activeTab] = content;
    renderTabs();
    showConsoleLine(`[Koder] Saved "${activeTab}".`, 'success-line');
    return true;
  } catch (err) {
    showConsoleLine(`[Save Error] ${err.message}`, 'error-line');
    return false;
  }
}

async function runCurrentCode() {
  if (!activeTab) {
    showConsoleLine('[Koder] Open a .js, .py, .cs or .spark file to run it.', 'system-line');
    return;
  }
  if (isDirty(activeTab) && !(await saveCurrentFile())) return;
  toggleConsole(false);
  clearConsole();
  showConsoleLine(`[Koder] Launching runner for ${activeTab}...`, 'system-line');
  executionStats.textContent = 'Running...';
  try {
    const data = await (await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: activeTab }),
    })).json();
    if (data.stdout) showConsoleLine(data.stdout);
    if (data.stderr) showConsoleLine(data.stderr, 'error-line');
    if (!data.stdout && !data.stderr) {
      showConsoleLine(data.success
        ? '[Koder] Ran successfully with no console output.'
        : `[Koder Error] ${data.error || 'Unknown runner error.'}`,
        data.success ? 'system-line' : 'error-line');
    }
    executionStats.textContent = data.duration !== undefined
      ? `${data.runner || 'runner'} · Exit: ${data.exitCode} (${data.duration}ms)`
      : 'Failed';
  } catch (err) {
    executionStats.textContent = 'Error';
    showConsoleLine(`[Runner Error] ${err.message}`, 'error-line');
  }
}

function formatDocument() {
  if (!editor) return;
  const action = editor.getAction('editor.action.formatDocument');
  if (action) action.run();
}

// ------------------------------------------------------------------ modal
function showModal(title, placeholder, defaultValue, onConfirm) {
  modalTitle.textContent = title;
  modalInput.placeholder = placeholder;
  modalInput.value = defaultValue || '';
  modalError.textContent = '';
  modalContainer.classList.remove('hidden');
  modalInput.focus();
  modalInput.select();
  modalCallback = onConfirm;
}
function closeModal() {
  modalContainer.classList.add('hidden');
  modalCallback = null;
}

function triggerNewFileCreation() {
  showModal('Create New File', 'relative/path/to/file.py', '', async (filename) => {
    if (!filename.trim()) { modalError.textContent = 'Filename cannot be empty.'; return false; }
    const data = await (await fetch('/api/file/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filename.trim(), isFolder: false }),
    })).json();
    if (!data.success) { modalError.textContent = data.error; return false; }
    await refreshWorkspace();
    await openFile(filename.trim());
    return true;
  });
}
function triggerNewFolderCreation() {
  showModal('Create New Folder', 'relative/path/to/folder', '', async (foldername) => {
    if (!foldername.trim()) { modalError.textContent = 'Folder name cannot be empty.'; return false; }
    const data = await (await fetch('/api/file/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: foldername.trim(), isFolder: true }),
    })).json();
    if (!data.success) { modalError.textContent = data.error; return false; }
    await refreshWorkspace();
    return true;
  });
}
function triggerRename(oldPath) {
  showModal(`Rename "${oldPath}"`, 'New relative path/name', oldPath, async (newPathRaw) => {
    const newPath = newPathRaw.trim();
    if (!newPath || newPath === oldPath) {
      modalError.textContent = 'Please specify a different valid name/path.';
      return false;
    }
    const data = await (await fetch('/api/file/rename', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPath, newPath }),
    })).json();
    if (!data.success) { modalError.textContent = data.error; return false; }
    const remap = (p) => (p === oldPath ? newPath
      : p.startsWith(oldPath + '/') ? newPath + p.slice(oldPath.length) : p);
    openTabs = openTabs.map(remap);
    for (const key of Object.keys(models)) {
      const mapped = remap(key);
      if (mapped !== key) {
        models[mapped] = models[key];
        originalCache[mapped] = originalCache[key];
        monaco.editor.setModelLanguage(models[mapped], languageFor(mapped)[0]);
        delete models[key];
        delete originalCache[key];
      }
    }
    if (activeTab) activeTab = remap(activeTab);
    await refreshWorkspace();
    if (activeTab) await openFile(activeTab);
    else renderTabs();
    return true;
  });
}
async function triggerDelete(filePath) {
  if (!confirm(`Permanently delete "${filePath}"?`)) return;
  const data = await (await fetch('/api/file', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath }),
  })).json();
  if (!data.success) {
    showConsoleLine(`[Delete failed] ${data.error}`, 'error-line');
    return;
  }
  const affected = openTabs.filter((t) => t === filePath || t.startsWith(filePath + '/'));
  for (const tab of affected) {
    if (models[tab]) { models[tab].dispose(); delete models[tab]; }
    delete originalCache[tab];
  }
  openTabs = openTabs.filter((t) => !affected.includes(t));
  if (affected.includes(activeTab)) {
    activeTab = null;
    if (openTabs.length > 0) await openFile(openTabs[openTabs.length - 1]);
    else if (settings.mode === 'welcome') {
      welcomeScreen.style.display = 'flex';
      monacoContainer.style.display = 'none';
      activeFileIndicator.textContent = 'No File Open';
      langStatus.textContent = 'Plain Text';
    }
  }
  await refreshWorkspace();
  renderTabs();
  showConsoleLine(`[Koder] Deleted "${filePath}".`, 'success-line');
}

// ----------------------------------------------------------------- search
function showSidebarPanel(panel) {
  for (const name of ['explorer', 'search', 'settings']) {
    $(name + '-panel').classList.toggle('hidden', name !== panel);
  }
  $('sidebar-tab-explorer').classList.toggle('active', panel === 'explorer');
  $('sidebar-tab-search').classList.toggle('active', panel === 'search');
}

async function runWorkspaceSearch() {
  const query = $('search-input').value.trim();
  const resultsBox = $('search-results');
  if (!query) {
    resultsBox.innerHTML = '<div class="search-hint">Type something to search.</div>';
    return;
  }
  resultsBox.innerHTML = '<div class="search-hint">Searching...</div>';
  try {
    const params = new URLSearchParams({
      q: query,
      caseSensitive: $('search-case-sensitive').checked ? '1' : '0',
    });
    const data = await (await fetch('/api/search?' + params)).json();
    if (!data.success) throw new Error(data.error);
    resultsBox.innerHTML = '';
    if (data.results.length === 0) {
      resultsBox.innerHTML = '<div class="search-hint">No matches found.</div>';
      return;
    }
    const summary = document.createElement('div');
    summary.className = 'search-hint';
    summary.textContent = `${data.results.length} result(s)` +
      (data.truncated ? ' (truncated)' : '');
    resultsBox.appendChild(summary);
    for (const result of data.results) {
      const row = document.createElement('button');
      row.className = 'search-result';
      const where = document.createElement('span');
      where.className = 'search-result-path';
      where.textContent = `${result.path}:${result.line}`;
      const text = document.createElement('span');
      text.className = 'search-result-text';
      text.textContent = result.text;
      row.append(where, text);
      row.addEventListener('click', () => openFile(result.path, result.line));
      resultsBox.appendChild(row);
    }
  } catch (err) {
    resultsBox.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'search-hint error-line';
    el.textContent = err.message;
    resultsBox.appendChild(el);
  }
}

// ---------------------------------------------------------- command palette
function buildCommands() {
  const commands = [
    { label: 'Save current file', hint: 'Ctrl+S', run: saveCurrentFile },
    { label: 'Run current file', hint: 'Ctrl+Enter', run: runCurrentCode },
    { label: 'Format document', hint: 'Alt+Shift+F', run: formatDocument },
    { label: 'New file...', run: triggerNewFileCreation },
    { label: 'New folder...', run: triggerNewFolderCreation },
    { label: 'Toggle terminal', run: () => toggleConsole() },
    { label: 'Clear terminal', run: clearConsole },
    { label: 'Search workspace', run: () => { showSidebarPanel('search'); $('search-input').focus(); } },
    { label: 'Open settings', run: () => showSidebarPanel('settings') },
    { label: 'Refresh workspace', run: refreshWorkspace },
    { label: 'Theme: Dracula', run: () => applyTheme('dracula') },
    { label: 'Theme: Midnight', run: () => applyTheme('midnight') },
    { label: 'Theme: Light', run: () => applyTheme('light') },
    { label: 'Mode: Welcome', run: () => setAppMode('welcome') },
    { label: 'Mode: Advanced', run: () => setAppMode('advanced') },
    {
      label: 'Toggle minimap',
      run: () => { settings.minimap = !settings.minimap; applyEditorSettings(); },
    },
    {
      label: 'Toggle autosave',
      run: () => { settings.autosave = !settings.autosave; applyEditorSettings(); },
    },
  ];
  for (const filePath of flattenFiles()) {
    commands.push({ label: 'Open file: ' + filePath, run: () => openFile(filePath) });
  }
  return commands;
}

let paletteItems = [];
let paletteIndex = 0;

function openPalette() {
  $('palette-overlay').classList.remove('hidden');
  const input = $('palette-input');
  input.value = '';
  renderPalette('');
  input.focus();
}
function closePalette() {
  $('palette-overlay').classList.add('hidden');
  if (editor) editor.focus();
}
function renderPalette(filter) {
  const needle = filter.trim().toLowerCase();
  paletteItems = buildCommands()
    .filter((c) => !needle || c.label.toLowerCase().includes(needle))
    .slice(0, 30);
  paletteIndex = 0;
  const list = $('palette-list');
  list.innerHTML = '';
  if (paletteItems.length === 0) {
    list.innerHTML = '<div class="palette-empty">No matching commands.</div>';
    return;
  }
  paletteItems.forEach((command, i) => {
    const row = document.createElement('button');
    row.className = 'palette-item' + (i === paletteIndex ? ' selected' : '');
    const label = document.createElement('span');
    label.textContent = command.label;
    row.appendChild(label);
    if (command.hint) {
      const hint = document.createElement('span');
      hint.className = 'palette-hint';
      hint.textContent = command.hint;
      row.appendChild(hint);
    }
    row.addEventListener('click', () => { closePalette(); command.run(); });
    list.appendChild(row);
  });
}
function movePaletteSelection(delta) {
  if (paletteItems.length === 0) return;
  paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
  [...$('palette-list').children].forEach((row, i) => {
    row.classList.toggle('selected', i === paletteIndex);
    if (i === paletteIndex) row.scrollIntoView({ block: 'nearest' });
  });
}

// ------------------------------------------------------------------ Monaco
// Workspace + health load even if the Monaco CDN is unreachable.
applyTheme(settings.theme);
applyEditorSettings();
setAppMode(settings.mode, false);
refreshWorkspace();
reportHealth();
if (typeof require === 'undefined') {
  showConsoleLine('[Koder] Monaco editor failed to load from CDN — check your internet connection. File explorer, search and runners still work via the API.', 'error-line');
} else {
require.config({ paths: { vs: 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.45.0/min/vs' } });
require(['vs/editor/editor.main'], function () {
  for (const [name, theme] of Object.entries(MONACO_THEMES)) {
    monaco.editor.defineTheme('koder-' + name, theme);
  }

  // Spark 2.0 language: highlighting, brackets, completions, formatting
  monaco.languages.register({ id: 'spark' });
  monaco.languages.setMonarchTokensProvider('spark', {
    keywords: ['app', 'author', 'set', 'print', 'show', 'if', 'else', 'end',
      'repeat', 'true', 'false', 'and', 'or', 'not'],
    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/#.*$/, 'comment'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'([^'\\]|\\.)*'/, 'string'],
        [/\b\d+(\.\d+)?\b/, 'number'],
        [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
        [/[()[\]{}]/, 'delimiter'],
        [/==|!=|<=|>=|[=+\-*/%<>]/, 'operator'],
      ],
    },
  });
  monaco.languages.setLanguageConfiguration('spark', {
    comments: { lineComment: '//' },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [
      { open: '{', close: '}' }, { open: '[', close: ']' },
      { open: '(', close: ')' }, { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  });
  monaco.languages.registerCompletionItemProvider('spark', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber, endLineNumber: position.lineNumber,
        startColumn: word.startColumn, endColumn: word.endColumn,
      };
      const snippet = (label, insertText, detail) => ({
        label, detail, range, insertText,
        kind: monaco.languages.CompletionItemKind.Snippet,
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
      });
      return {
        suggestions: [
          snippet('app', 'app "${1:My App}"', 'Declare the micro app name'),
          snippet('author', 'author "${1:Perseu}"', 'Declare the author'),
          snippet('set', 'set ${1:name} = ${2:0}', 'Set a variable'),
          snippet('print', 'print "${1:message}"', 'Print a log line'),
          snippet('show', 'show ${1:name}', 'Render a widget'),
          snippet('if', 'if ${1:condition}\n\t$0\nend', 'If block (Spark 2.0)'),
          snippet('if-else', 'if ${1:condition}\n\t$2\nelse\n\t$0\nend', 'If/else block (Spark 2.0)'),
          snippet('repeat', 'repeat ${1:3}\n\t$0\nend', 'Repeat block (Spark 2.0)'),
        ],
      };
    },
  });
  monaco.languages.registerDocumentFormattingEditProvider('spark', {
    provideDocumentFormattingEdits(model) {
      const lines = model.getValue().split('\n');
      let depth = 0;
      const formatted = lines.map((raw) => {
        const text = raw.trim();
        if (!text) return '';
        if (/^(end|else)\b/.test(text)) depth = Math.max(0, depth - 1);
        const out = '  '.repeat(depth) + text;
        if (/^(if|repeat)\b/.test(text) || /^else\b/.test(text)) depth++;
        return out;
      }).join('\n');
      return [{
        range: model.getFullModelRange(),
        text: formatted,
      }];
    },
  });

  editor = monaco.editor.create(monacoContainer, {
    value: '',
    language: 'plaintext',
    theme: 'koder-' + settings.theme,
    automaticLayout: true,
    fontSize: settings.fontSize,
    fontFamily: "'Fira Code', 'Courier New', monospace",
    tabSize: 4,
    minimap: { enabled: settings.minimap },
    wordWrap: 'on',
    padding: { top: 12, bottom: 12 },
  });

  applyTheme(settings.theme);
  applyEditorSettings();
  if (!activeTab && settings.mode === 'welcome') {
    monacoContainer.style.display = 'none';
  }
  if (settings.mode === 'advanced' && !activeTab) {
    openFile(openTabs[0] || 'counter_app.spark');
  }
});
}

async function reportHealth() {
  try {
    const data = await (await fetch('/api/health')).json();
    if (!data.success) return;
    const available = Object.entries(data.runners)
      .filter(([, r]) => r.available).map(([name]) => name);
    const missing = Object.entries(data.runners)
      .filter(([, r]) => !r.available).map(([name]) => name);
    showConsoleLine(
      `[Koder v${data.version}] Runners available: ${available.join(', ')}` +
      (missing.length ? ` · unavailable: ${missing.join(', ')} (install to enable)` : ''),
      'system-line'
    );
  } catch {
    /* health line is best-effort */
  }
}

// ------------------------------------------------------------- UI wiring
$('btn-save').addEventListener('click', saveCurrentFile);
$('btn-run').addEventListener('click', runCurrentCode);
$('btn-new-file').addEventListener('click', triggerNewFileCreation);
$('btn-new-folder').addEventListener('click', triggerNewFolderCreation);
$('btn-format').addEventListener('click', formatDocument);
$('btn-palette').addEventListener('click', openPalette);
$('btn-settings').addEventListener('click', () => showSidebarPanel('settings'));
$('mode-welcome-btn').addEventListener('click', () => setAppMode('welcome'));
$('mode-advanced-btn').addEventListener('click', () => setAppMode('advanced'));
$('sidebar-new-file-btn').addEventListener('click', triggerNewFileCreation);
$('sidebar-new-folder-btn').addEventListener('click', triggerNewFolderCreation);
$('sidebar-refresh-btn').addEventListener('click', refreshWorkspace);
$('sidebar-tab-explorer').addEventListener('click', () => showSidebarPanel('explorer'));
$('sidebar-tab-search').addEventListener('click', () => {
  showSidebarPanel('search');
  $('search-input').focus();
});
$('search-btn').addEventListener('click', runWorkspaceSearch);
$('search-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runWorkspaceSearch();
});
$('btn-clear-console').addEventListener('click', clearConsole);
$('btn-toggle-console').addEventListener('click', () => toggleConsole());

document.querySelectorAll('[data-open-file]').forEach((btn) => {
  btn.addEventListener('click', () => openFile(btn.dataset.openFile));
});
$('guide-header').addEventListener('click', () => {
  const body = $('spark-guide-body');
  body.classList.toggle('hidden');
  $('guide-chevron').style.transform =
    body.classList.contains('hidden') ? 'rotate(0deg)' : 'rotate(180deg)';
});

// Settings controls
$('setting-theme').addEventListener('change', (e) => applyTheme(e.target.value));
$('setting-font-size').addEventListener('input', (e) => {
  settings.fontSize = Number(e.target.value);
  applyEditorSettings();
});
$('setting-minimap').addEventListener('change', (e) => {
  settings.minimap = e.target.checked;
  applyEditorSettings();
});
$('setting-autosave').addEventListener('change', (e) => {
  settings.autosave = e.target.checked;
  applyEditorSettings();
});

// Modal controls
$('modal-btn-cancel').addEventListener('click', closeModal);
$('modal-btn-confirm').addEventListener('click', async () => {
  if (modalCallback && (await modalCallback(modalInput.value))) closeModal();
});
modalInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('modal-btn-confirm').click();
  else if (e.key === 'Escape') closeModal();
});

// Palette controls
$('palette-input').addEventListener('input', (e) => renderPalette(e.target.value));
$('palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); movePaletteSelection(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); movePaletteSelection(-1); }
  else if (e.key === 'Enter') {
    const command = paletteItems[paletteIndex];
    if (command) { closePalette(); command.run(); }
  } else if (e.key === 'Escape') closePalette();
});
$('palette-overlay').addEventListener('click', (e) => {
  if (e.target === $('palette-overlay')) closePalette();
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveCurrentFile();
  } else if (mod && e.key === 'Enter') {
    e.preventDefault();
    runCurrentCode();
  } else if (mod && (e.key.toLowerCase() === 'k' ||
      (e.shiftKey && e.key.toLowerCase() === 'p'))) {
    e.preventDefault();
    if ($('palette-overlay').classList.contains('hidden')) openPalette();
    else closePalette();
  }
});
