// Entry point: shows a setup screen until Firebase config is filled in.
import { firebaseConfig } from "./config.js";

const root = document.getElementById("app");

if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("PASTE")) {
  root.innerHTML = `
    <div class="center-screen"><div class="card narrow"><div class="card-pad">
      <h2 class="big">Connect Firebase</h2>
      <p class="muted">Open <code>js/config.js</code> and paste your Firebase web app config. The README walks through it step by step.</p>
    </div></div></div>`;
} else {
  import("./app.js")
    .then((m) => m.start(root))
    .catch((e) => {
      console.error(e);
      root.innerHTML = `<div class="center-screen"><div class="card narrow"><div class="card-pad"><h2 class="big">Couldn't start</h2><p class="muted">${String(e.message || e).replace(/</g, "&lt;")}</p></div></div></div>`;
    });
}
