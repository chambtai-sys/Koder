'use strict';

const fs = require('fs');
const path = require('path');

const IGNORED_NAMES = new Set([
  'bin', 'obj', '.git', 'node_modules', '.DS_Store',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz',
  '.tar', '.exe', '.dll', '.so', '.dylib', '.class', '.jar', '.woff',
  '.woff2', '.ttf', '.eot', '.mp3', '.mp4', '.mov', '.bin', '.dat',
]);

const MAX_SEARCH_FILE_BYTES = 512 * 1024;
const MAX_SEARCH_RESULTS = 100;

class WorkspaceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'WorkspaceError';
    this.statusCode = statusCode;
  }
}

/**
 * Resolve a client-supplied relative path inside the workspace.
 * Rejects absolute paths and any escape, including sibling-prefix tricks
 * such as "../workspace-evil/secret.txt" (the v1 guard used a plain
 * startsWith(workspace) check, which a sibling folder could slip past).
 */
function securePath(workspaceDir, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    throw new WorkspaceError('Path is required');
  }
  if (relativePath.includes('\0')) {
    throw new WorkspaceError('Invalid path');
  }
  // Reject POSIX absolute, Windows absolute (C:\...) and UNC paths outright.
  if (path.isAbsolute(relativePath) || /^[A-Za-z]:[\\/]/.test(relativePath) ||
      relativePath.startsWith('\\\\')) {
    throw new WorkspaceError('Access denied: absolute paths are not allowed');
  }
  const root = path.resolve(workspaceDir);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new WorkspaceError('Access denied: path is outside the workspace', 403);
  }
  return resolved;
}

function shouldIgnore(name) {
  return IGNORED_NAMES.has(name);
}

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function getFileTree(workspaceDir, dirPath = workspaceDir) {
  const root = path.resolve(workspaceDir);
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const tree = [];
  for (const entry of entries) {
    if (shouldIgnore(entry.name)) continue;
    const fullPath = path.join(dirPath, entry.name);
    const relPath = toPosix(path.relative(root, fullPath));
    if (entry.isDirectory()) {
      tree.push({
        name: entry.name,
        path: relPath,
        type: 'directory',
        children: getFileTree(root, fullPath),
      });
    } else if (entry.isFile()) {
      tree.push({ name: entry.name, path: relPath, type: 'file' });
    }
    // Symlinks and special files are intentionally not listed.
  }
  return tree.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

function walkFiles(workspaceDir, dirPath = workspaceDir, acc = []) {
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (shouldIgnore(entry.name)) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) walkFiles(workspaceDir, fullPath, acc);
    else if (entry.isFile()) acc.push(fullPath);
  }
  return acc;
}

/**
 * Search text across workspace files. Capped results, ignored folders and
 * binary/oversized files skipped.
 */
function searchWorkspace(workspaceDir, query, options = {}) {
  const root = path.resolve(workspaceDir);
  const caseSensitive = Boolean(options.caseSensitive);
  const maxResults = Math.min(
    Math.max(1, options.maxResults || MAX_SEARCH_RESULTS),
    MAX_SEARCH_RESULTS
  );
  const needle = caseSensitive ? query : query.toLowerCase();
  const results = [];
  let truncated = false;

  for (const fullPath of walkFiles(root)) {
    if (results.length >= maxResults) { truncated = true; break; }
    if (BINARY_EXTENSIONS.has(path.extname(fullPath).toLowerCase())) continue;
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (stat.size > MAX_SEARCH_FILE_BYTES) continue;
    let content;
    try {
      content = fs.readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }
    if (content.includes('\0')) continue; // binary content despite extension
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const haystack = caseSensitive ? lines[i] : lines[i].toLowerCase();
      if (haystack.includes(needle)) {
        if (results.length >= maxResults) { truncated = true; break; }
        results.push({
          path: toPosix(path.relative(root, fullPath)),
          line: i + 1,
          text: lines[i].trim().slice(0, 200),
        });
      }
    }
  }
  return { results, truncated };
}

module.exports = {
  securePath,
  shouldIgnore,
  getFileTree,
  searchWorkspace,
  WorkspaceError,
  MAX_SEARCH_RESULTS,
};
