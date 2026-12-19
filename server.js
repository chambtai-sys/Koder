'use strict';

/**
 * Koder 2.0 — web IDE for JavaScript, Python, C# and Spark.
 *
 * SECURITY NOTE: the runners execute code from the workspace on this
 * machine. Koder is a local/trusted-use tool — do not expose it to the
 * internet or to users you do not trust with code execution.
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const { securePath, getFileTree, searchWorkspace, WorkspaceError } = require('./lib/workspace');
const { detectRunners, runFile } = require('./lib/runners');

const pkg = require('./package.json');

const MAX_FILE_BYTES = 1024 * 1024; // 1 MB per file read/write
const MAX_SEARCH_QUERY = 200;

function createApp(options = {}) {
  const workspaceDir = path.resolve(
    options.workspaceDir || process.env.KODER_WORKSPACE || path.join(__dirname, 'workspace')
  );
  fs.mkdirSync(workspaceDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const fail = (res, err) => {
    const status = err instanceof WorkspaceError ? err.statusCode : 500;
    res.status(status).json({ success: false, error: err.message });
  };

  // Health + version + runner availability
  app.get('/api/health', (req, res) => {
    res.json({
      success: true,
      status: 'ok',
      name: 'Koder',
      version: pkg.version,
      runners: detectRunners(),
    });
  });

  // Workspace file tree
  app.get('/api/files', (req, res) => {
    try {
      res.json({ success: true, files: getFileTree(workspaceDir) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Read a file
  app.get('/api/file', (req, res) => {
    try {
      const filePath = securePath(workspaceDir, req.query.path);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, error: 'File not found' });
      }
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        return res.status(400).json({ success: false, error: 'Path is a directory' });
      }
      if (stat.size > MAX_FILE_BYTES) {
        return res.status(413).json({
          success: false,
          error: `File is larger than the ${MAX_FILE_BYTES / 1024} KB editor limit`,
        });
      }
      res.json({ success: true, content: fs.readFileSync(filePath, 'utf8') });
    } catch (err) {
      fail(res, err);
    }
  });

  // Save a file
  app.post('/api/file', (req, res) => {
    try {
      const filePath = securePath(workspaceDir, req.body && req.body.path);
      const content = req.body && typeof req.body.content === 'string' ? req.body.content : '';
      if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
        return res.status(413).json({
          success: false,
          error: `Content is larger than the ${MAX_FILE_BYTES / 1024} KB editor limit`,
        });
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        return res.status(400).json({ success: false, error: 'Path is a directory' });
      }
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, 'utf8');
      res.json({ success: true, message: 'File saved successfully' });
    } catch (err) {
      fail(res, err);
    }
  });

  // Create a file or folder
  app.post('/api/file/create', (req, res) => {
    try {
      const filePath = securePath(workspaceDir, req.body && req.body.path);
      if (filePath === workspaceDir) {
        return res.status(400).json({ success: false, error: 'Cannot create the workspace root' });
      }
      if (fs.existsSync(filePath)) {
        return res.status(400).json({ success: false, error: 'File or folder already exists' });
      }
      if (req.body.isFolder) {
        fs.mkdirSync(filePath, { recursive: true });
        res.json({ success: true, message: 'Folder created successfully' });
      } else {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, '', 'utf8');
        res.json({ success: true, message: 'File created successfully' });
      }
    } catch (err) {
      fail(res, err);
    }
  });

  // Delete a file or folder (never the workspace root itself)
  app.delete('/api/file', (req, res) => {
    try {
      const filePath = securePath(workspaceDir, req.body && req.body.path);
      if (filePath === workspaceDir) {
        return res.status(400).json({ success: false, error: 'Cannot delete the workspace root' });
      }
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, error: 'File or folder not found' });
      }
      fs.rmSync(filePath, { recursive: true, force: true });
      res.json({ success: true, message: 'Deleted successfully' });
    } catch (err) {
      fail(res, err);
    }
  });

  // Rename / move a file or folder
  app.post('/api/file/rename', (req, res) => {
    try {
      const oldPath = securePath(workspaceDir, req.body && req.body.oldPath);
      const newPath = securePath(workspaceDir, req.body && req.body.newPath);
      if (oldPath === workspaceDir || newPath === workspaceDir) {
        return res.status(400).json({ success: false, error: 'Cannot rename the workspace root' });
      }
      if (!fs.existsSync(oldPath)) {
        return res.status(404).json({ success: false, error: 'Original file or folder not found' });
      }
      if (fs.existsSync(newPath)) {
        return res.status(400).json({ success: false, error: 'Target name already exists' });
      }
      fs.mkdirSync(path.dirname(newPath), { recursive: true });
      fs.renameSync(oldPath, newPath);
      res.json({ success: true, message: 'Renamed successfully' });
    } catch (err) {
      fail(res, err);
    }
  });

  // Search text across the workspace
  app.get('/api/search', (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      if (!query.trim()) {
        return res.status(400).json({ success: false, error: 'Search query "q" is required' });
      }
      if (query.length > MAX_SEARCH_QUERY) {
        return res.status(400).json({
          success: false,
          error: `Search query is longer than ${MAX_SEARCH_QUERY} characters`,
        });
      }
      const { results, truncated } = searchWorkspace(workspaceDir, query, {
        caseSensitive: req.query.caseSensitive === '1' || req.query.caseSensitive === 'true',
      });
      res.json({ success: true, query, results, truncated });
    } catch (err) {
      fail(res, err);
    }
  });

  // Run a workspace file (.js, .py, .cs, .spark)
  app.post('/api/run', async (req, res) => {
    try {
      const filePath = securePath(workspaceDir, req.body && req.body.path);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return res.status(404).json({ success: false, error: 'File not found to run' });
      }
      const result = await runFile(filePath, workspaceDir);
      res.json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  // JSON body parse errors and anything else
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'Request body too large (1 MB limit)' });
    }
    if (err && err instanceof SyntaxError) {
      return res.status(400).json({ success: false, error: 'Invalid JSON body' });
    }
    return next(err);
  });

  app.locals.workspaceDir = workspaceDir;
  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const app = createApp();
  app.listen(port, () => {
    console.log('=========================================');
    console.log(` Koder IDE v${pkg.version} is running!`);
    console.log(` URL: http://localhost:${port}`);
    console.log(` Workspace: ${app.locals.workspaceDir}`);
    console.log(' Local/trusted use only: runners execute code.');
    console.log('=========================================');
  });
}

module.exports = { createApp, MAX_FILE_BYTES };
