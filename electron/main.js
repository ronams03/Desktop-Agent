// AgentDesk desktop wrapper.
// Starts the bundled Next.js standalone server on a free local port and opens
// it in a native Electron window. App data lives in a writable per-user folder.

const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const APP_TITLE = "AgentDesk";

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let splashWindow = null;
let serverProcess = null;
let serverUrl = "";
let serverLogStream = null;
let quitting = false;

function appRoot() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app-server")
    : path.join(__dirname, "..", ".next", "standalone");
}

function homeDir() {
  return process.env.AGENTDESK_HOME && process.env.AGENTDESK_HOME.trim()
    ? process.env.AGENTDESK_HOME.trim()
    : app.getPath("userData");
}

function logLine(text) {
  try {
    const dir = path.join(homeDir(), "logs");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(
      path.join(dir, "runtime.log"),
      `[${new Date().toISOString()}] ${text}\n`
    );
  } catch {
    /* logging must never crash the app */
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One probe at a time: resolves true when the server answers with a
// non-5xx status, false on any error/timeout.
function probe(url) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const req = http.get(`${url}/api/settings`, (res) => {
      res.resume();
      res.on("end", () => finish(Boolean(res.statusCode) && res.statusCode < 500));
      res.on("error", () => finish(false));
    });
    req.on("error", () => finish(false));
    req.setTimeout(2500, () => {
      req.destroy();
      finish(false);
    });
  });
}

async function waitForServer(url, child, timeoutMs = 120000) {
  const started = Date.now();
  let loggedFailure = false;
  let childExit = null;
  child.once("exit", (code, signal) => {
    childExit = { code, signal };
  });

  while (Date.now() - started < timeoutMs) {
    if (childExit) {
      throw new Error(
        `The AgentDesk background server exited during startup (code ${childExit.code}${
          childExit.signal ? `, signal ${childExit.signal}` : ""
        }).`
      );
    }
    const ok = await probe(url);
    if (ok) return;
    if (!loggedFailure) {
      loggedFailure = true;
      logLine("waiting for the background server to come up…");
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for the AgentDesk server at ${url}`);
}

function startServer(port, root, home) {
  const serverJs = path.join(root, "server.js");
  if (!fs.existsSync(serverJs)) {
    return Promise.reject(
      new Error(`Bundled server not found at ${serverJs}`)
    );
  }
  const nextEntry = path.join(root, "node_modules", "next", "dist", "server", "next.js");
  if (!fs.existsSync(nextEntry)) {
    return Promise.reject(
      new Error(`Bundled runtime modules not found at ${path.join(root, "node_modules")}`)
    );
  }
  fs.mkdirSync(home, { recursive: true });
  serverLogStream = fs.createWriteStream(
    path.join(home, "logs", "server.log"),
    { flags: "a" }
  );
  serverLogStream.write(
    `\n─── ${APP_TITLE} server start ${new Date().toISOString()} ───\n`
  );

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    AGENTDESK_HOME: home,
    NEXT_TELEMETRY_DISABLED: "1",
  };

  serverProcess = spawn(process.execPath, [serverJs], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const forward = (chunk) => {
    try {
      serverLogStream.write(chunk);
    } catch {
      /* ignore */
    }
  };
  serverProcess.stdout.on("data", forward);
  serverProcess.stderr.on("data", forward);
  serverProcess.on("error", (err) => {
    forward(`spawn error: ${err.message}\n`);
  });

  return waitForServer(`http://127.0.0.1:${port}`, serverProcess);
}

function stopServer() {
  if (!serverProcess) return;
  const pid = serverProcess.pid;
  serverProcess = null;
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {
    /* already gone */
  }
  try {
    serverLogStream && serverLogStream.end();
  } catch {
    /* ignore */
  }
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 260,
    frame: false,
    resizable: false,
    center: true,
    show: true,
    backgroundColor: "#070b14",
    skipTaskbar: false,
    title: APP_TITLE,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  splashWindow.loadFile(path.join(__dirname, "splash.html"));
  splashWindow.on("closed", () => {
    splashWindow = null;
  });
}

function closeSplash() {
  if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
}

function createMainWindow(url) {
  const devIcon = path.join(__dirname, "..", "build", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: "#070b14",
    title: APP_TITLE,
    autoHideMenuBar: true,
    icon: fs.existsSync(devIcon) ? devIcon : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    closeSplash();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Keep the app on its local server; send real links to the system browser.
  mainWindow.webContents.on("will-navigate", (event, target) => {
    if (!target.startsWith(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    return { action: "deny" };
  });

  // Handy shortcuts while autoHideMenuBar removes the default menu.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i")) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    } else if (input.key === "F5" || (input.control && input.key.toLowerCase() === "r")) {
      mainWindow.webContents.reload();
      event.preventDefault();
    }
  });

  mainWindow.loadURL(url);
}

async function boot() {
  const root = appRoot();
  const home = homeDir();
  logLine(`booting app (packaged=${app.isPackaged}) root=${root} home=${home}`);

  createSplash();

  try {
    const port = await getFreePort();
    serverUrl = `http://127.0.0.1:${port}`;
    await startServer(port, root, home);
    logLine(`server ready at ${serverUrl}`);
    createMainWindow(serverUrl);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    logLine(`STARTUP FAILED: ${message}`);
    closeSplash();
    let tail = "";
    try {
      const logFile = path.join(home, "logs", "server.log");
      if (fs.existsSync(logFile)) {
        tail = fs.readFileSync(logFile, "utf8").slice(-1500);
      }
    } catch {
      /* ignore */
    }
    dialog.showErrorBox(
      "AgentDesk could not start",
      `${message}\n\nLog: ${path.join(home, "logs", "server.log")}${
        tail ? `\n\n${tail}` : ""
      }`
    );
    quitting = true;
    stopServer();
    app.quit();
  }
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  app.setAppUserModelId("com.agentdesk.app");
  boot();
});

app.on("window-all-closed", () => {
  quitting = true;
  stopServer();
  app.quit();
});

app.on("before-quit", () => {
  quitting = true;
  stopServer();
});

process.on("exit", () => {
  stopServer();
});

process.on("uncaughtException", (err) => {
  logLine(`uncaughtException: ${err && err.stack ? err.stack : err}`);
});
