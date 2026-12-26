// Receives raw RGBA frames from the page and writes a ProRes 4444 .mov with transparency.
const { app, dialog } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

// The x64 build also runs on ARM PCs, through Windows' own translation.
const ffmpegPath = app.isPackaged
  ? path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe')
  : path.join(__dirname, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe');

const jobs = new Map();

function checkSpec({ width, height, fps }) {
  const size = (n) => Number.isInteger(n) && n >= 2 && n <= 8192 && n % 2 === 0;
  if (!size(width) || !size(height)) throw new Error('Unsupported video size.');
  if (typeof fps !== 'string' || !/^\d{1,6}\/\d{1,5}$/.test(fps)) {
    throw new Error('Unsupported frame rate.');
  }
}

function ffmpegArgs({ width, height, fps }, file) {
  return [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', fps, '-i', 'pipe:0'],
    ...['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le'],
    ...['-c:v', 'prores_ks', '-profile:v', '4444', '-alpha_bits', '16', '-vendor', 'apl0'],
    ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
    ...['-f', 'mov', file],
  ];
}

function startJob(spec, file) {
  // Write to a side file, so a cancelled export never destroys an existing video.
  const part = `${file}.${randomUUID().slice(0, 8)}.part`;
  const child = spawn(ffmpegPath, ffmpegArgs(spec, part), {
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let log = '';
  child.stderr.on('data', (d) => {
    log = (log + d).slice(-2000);
  });
  child.stdin.on('error', () => {}); // the exit handler reports the real reason
  const exited = new Promise((resolve) => {
    child.on('error', (err) => resolve(err.message));
    child.on('close', (code) => resolve(code === 0 ? null : log.trim() || `FFmpeg stopped (${code}).`));
  });
  return { child, exited, file, part, frameBytes: spec.width * spec.height * 4 };
}

function getJob(id) {
  const job = jobs.get(id);
  if (!job) throw new Error('This export is no longer running.');
  return job;
}

async function writeFrame(id, data) {
  const job = getJob(id);
  const bytes = Buffer.from(data);
  if (bytes.length !== job.frameBytes) throw new Error('A frame had the wrong size.');
  if (job.child.stdin.write(bytes)) return;
  // FFmpeg is behind: wait, so frames never pile up in memory.
  const drained = new Promise((resolve) => job.child.stdin.once('drain', () => resolve('ok')));
  const result = await Promise.race([drained, job.exited]);
  if (result !== 'ok') {
    await cancel(id);
    throw new Error(result || 'FFmpeg stopped early.');
  }
}

async function finish(id) {
  const job = getJob(id);
  job.child.stdin.end();
  const error = await job.exited;
  jobs.delete(id);
  if (error) {
    await fs.rm(job.part, { force: true });
    throw new Error(error);
  }
  await fs.rename(job.part, job.file);
  return job.file;
}

async function cancel(id) {
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  job.child.kill();
  await job.exited;
  await fs.rm(job.part, { force: true }).catch(() => {});
}

const cancelAll = () => Promise.all([...jobs.keys()].map(cancel));

async function start(window, { suggestedName, ...spec }) {
  checkSpec(spec);
  const name = path.basename(String(suggestedName)).replace(/[<>:"/\\|?*]/g, '_');
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: path.join(app.getPath('videos'), name),
    filters: [{ name: 'ProRes 4444 video', extensions: ['mov'] }],
  });
  if (canceled || !filePath) return null;
  const id = randomUUID();
  jobs.set(id, startJob(spec, filePath));
  return id;
}

function register(ipcMain, { isTrusted, window }) {
  const handle = (channel, fn) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrusted(event)) throw new Error('Not allowed.');
      return fn(...args);
    });
  handle('prores:start', (spec) => start(window(), spec));
  handle('prores:frame', writeFrame);
  handle('prores:finish', finish);
  handle('prores:cancel', cancel);
}

module.exports = { register, cancelAll };
