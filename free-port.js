/* Free the Pawzi & Co. port before starting, so a leftover server does not block npm start. */
const { execSync } = require("child_process");

const port = Number(process.env.PORT) || 4321;

function killPids(pids) {
  for (const pid of pids) {
    try {
      if (process.platform === "win32") {
        execSync("taskkill /PID " + pid + " /F", { stdio: "ignore" });
      } else {
        execSync("kill -9 " + pid, { stdio: "ignore" });
      }
    } catch (error) {
      /* The process may already be gone. */
    }
  }
}

try {
  if (process.platform === "win32") {
    const output = execSync("netstat -ano", { encoding: "utf8" });
    const pids = new Set();
    for (const line of output.split(/\r?\n/)) {
      if (line.indexOf(":" + port) !== -1 && line.indexOf("LISTENING") !== -1) {
        const parts = line.trim().split(/\s+/);
        const pid = parts[parts.length - 1];
        if (/^\d+$/.test(pid)) pids.add(pid);
      }
    }
    killPids(pids);
  } else {
    try { execSync("fuser -k " + port + "/tcp", { stdio: "ignore" }); } catch (error) {}
  }
} catch (error) {
  /* Ignore failures; server.js will report a clear error if the port is still busy. */
}