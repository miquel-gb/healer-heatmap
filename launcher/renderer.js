// Launcher window UI: state, buttons and the server log (shown by default).
const $ = (id) => document.getElementById(id);
const api = window.launcher;
let showLog = true;
let status = "starting";
let port = null;
const HINT = $("porthint").textContent.trim();

api.onState((s) => {
  status = s.status;
  $("status").className = `status ${s.status}`;
  $("text").textContent = s.text;
  $("url").textContent = s.url;
  port = s.port;
  const up = s.status === "running" || s.status === "external";
  const idle = s.status === "stopped" || s.status === "error";
  $("open").disabled = !up;
  $("stop").textContent = idle ? "Start" : "Stop";
  $("stop").disabled = s.status === "external";
  $("restart").disabled = idle || s.status === "starting" || s.status === "external";
  $("cleardb").disabled = s.status === "starting";
  if (s.status === "error" && !showLog) toggleLog();
});

api.onLog((lines) => {
  const box = $("logbox");
  box.textContent += lines.map((l) => l + "\n").join("");
  // Always follow the newest output
  box.scrollTop = box.scrollHeight;
});

function toggleLog() {
  showLog = !showLog;
  $("logbox").hidden = !showLog;
  $("log").textContent = showLog ? "Hide log" : "Show log";
  api.showLog(showLog);
  if (showLog) $("logbox").scrollTop = $("logbox").scrollHeight;
}

$("open").addEventListener("click", () => api.open());
$("url").addEventListener("click", (e) => {
  e.preventDefault();
  if (!$("open").disabled) api.open();
});
$("stop").addEventListener("click", () => (status === "stopped" || status === "error" ? api.start() : api.stop()));
$("restart").addEventListener("click", (e) => api.restart(e.shiftKey));
$("cleardb").addEventListener("click", () => api.clearDb());

function editPort(show) {
  $("portform").hidden = !show;
  $("portbtn").hidden = show;
  $("porthint").textContent = HINT;
  $("porthint").classList.remove("err");
  if (show) {
    $("port").value = port ?? "";
    $("port").focus();
    $("port").select();
  }
}
$("portbtn").addEventListener("click", () => editPort(true));
$("portcancel").addEventListener("click", () => editPort(false));
api.onEditPort(() => editPort(true));
$("portform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = await api.changePort(Number($("port").value));
  if (err) {
    $("porthint").textContent = err;
    $("porthint").classList.add("err");
  } else {
    editPort(false);
  }
});
$("log").addEventListener("click", toggleLog);
