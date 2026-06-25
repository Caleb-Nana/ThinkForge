/* ============================================================
   ThinkForge App — view router, state & UI
   ============================================================ */
(() => {
  const KEY = "thinkforge.v1";
  // one-time migration from the old "planora.*" keys so existing data carries over
  (() => {
    if (!localStorage.getItem(KEY) && localStorage.getItem("planora.v1")) {
      localStorage.setItem(KEY, localStorage.getItem("planora.v1"));
      localStorage.removeItem("planora.v1");
    }
    if (!localStorage.getItem("thinkforge.theme") && localStorage.getItem("planora.theme")) {
      localStorage.setItem("thinkforge.theme", localStorage.getItem("planora.theme"));
      localStorage.removeItem("planora.theme");
    }
  })();
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s = "") => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const host = $("#view-host");

  /* ---------- state ---------- */
  const defaultState = () => ({
    notes: [
      { id: "n1", title: "Welcome to ThinkForge 🎉", body: "This is your workspace. Write notes here, then use the AI tools on the left to summarize them, build study plans, organize tasks and plan your career.\n\nEverything you create is saved automatically on this device. Try the Study Planner — type your subjects and how many days you have before your exam.", updated: Date.now() }
    ],
    taskLists: [],
    reminders: [],
    activeNote: "n1"
  });
  let state = load();
  function load() { try { return Object.assign(defaultState(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return defaultState(); } }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* ---------- fake "thinking" then render (feels like AI) ---------- */
  function think(targetEl, done) {
    targetEl.innerHTML = `<div class="spinner-line">ThinkForge AI is working <span class="dots"><i></i><i></i><i></i></span></div>`;
    setTimeout(done, 480 + Math.random() * 360);
  }

  function copyText(text, label = "Copied to clipboard") {
    navigator.clipboard?.writeText(text).then(() => toast(label)).catch(() => toast("Copy not available"));
  }
  function saveAsNote(title, body) {
    const n = { id: "n" + Date.now(), title, body, updated: Date.now() };
    state.notes.unshift(n); state.activeNote = n.id; save(); toast("Saved to My Notes 📝");
  }

  /* ---------- Real AI (Claude OR ChatGPT) — optional, pluggable ---------- */
  const AI = (() => {
    const PROVIDERS = {
      claude: {
        label: "Claude (Anthropic)", keyHint: "sk-ant-...", keyUrl: "console.anthropic.com",
        models: {
          "claude-opus-4-8": "Claude Opus 4.8 · most capable",
          "claude-sonnet-4-6": "Claude Sonnet 4.6 · balanced",
          "claude-haiku-4-5": "Claude Haiku 4.5 · fastest & cheapest"
        }
      },
      openai: {
        label: "ChatGPT (OpenAI)", keyHint: "sk-...", keyUrl: "platform.openai.com/api-keys",
        models: {
          "gpt-4o": "GPT-4o · most capable",
          "gpt-4o-mini": "GPT-4o mini · fast & cheap"
        }
      }
    };
    // migrate the earlier single-provider (Claude-only) storage
    (() => {
      if (!localStorage.getItem("thinkforge.aiprovider")) localStorage.setItem("thinkforge.aiprovider", "claude");
      const ok = localStorage.getItem("thinkforge.aikey");
      if (ok && !localStorage.getItem("thinkforge.key.claude")) { localStorage.setItem("thinkforge.key.claude", ok); localStorage.removeItem("thinkforge.aikey"); }
      const om = localStorage.getItem("thinkforge.aimodel");
      if (om && !localStorage.getItem("thinkforge.model.claude")) { localStorage.setItem("thinkforge.model.claude", om); localStorage.removeItem("thinkforge.aimodel"); }
    })();

    const getProvider = () => localStorage.getItem("thinkforge.aiprovider") || "claude";
    const setProvider = p => localStorage.setItem("thinkforge.aiprovider", p);
    const info = (p = getProvider()) => PROVIDERS[p] || PROVIDERS.claude;
    const defaultModel = p => Object.keys(info(p).models)[0];
    const getKey = (p = getProvider()) => (localStorage.getItem("thinkforge.key." + p) || "").trim();
    const setKey = (p, k) => k ? localStorage.setItem("thinkforge.key." + p, k.trim()) : localStorage.removeItem("thinkforge.key." + p);
    const getModel = (p = getProvider()) => localStorage.getItem("thinkforge.model." + p) || defaultModel(p);
    const setModel = (p, m) => localStorage.setItem("thinkforge.model." + p, m);
    const connected = () => !!getKey();
    const label = () => `${info().label} · ${info().models[getModel()] || getModel()}`;

    function err(status) {
      if (status === 401) return "Invalid API key — check it and try again.";
      if (status === 429) return "Rate limited or out of credit. Try again shortly.";
      return `Request failed (${status})`;
    }
    async function handle(res) {
      if (res.ok) return;
      let msg = err(res.status);
      try { const j = await res.json(); if (j.error?.message) msg = j.error.message; } catch (e) {}
      throw new Error(msg);
    }
    // Read an SSE body, calling onEvent(parsedJSON) for each `data:` line.
    async function pump(res, onEvent) {
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try { onEvent(JSON.parse(data)); } catch (e) { if (e instanceof SyntaxError) continue; throw e; }
        }
      }
    }

    async function streamClaude({ system, user, onDelta, signal }) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal,
        headers: { "content-type": "application/json", "x-api-key": getKey(), "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({ model: getModel(), max_tokens: 4096, system, messages: [{ role: "user", content: user }], stream: true })
      });
      await handle(res);
      await pump(res, ev => {
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") onDelta(ev.delta.text);
        else if (ev.type === "error") throw new Error(ev.error?.message || "Stream error");
      });
    }
    async function streamOpenAI({ system, user, onDelta, signal }) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", signal,
        headers: { "content-type": "application/json", "authorization": "Bearer " + getKey() },
        body: JSON.stringify({ model: getModel(), max_tokens: 4096, stream: true, messages: [{ role: "system", content: system }, { role: "user", content: user }] })
      });
      await handle(res);
      await pump(res, ev => { const d = ev.choices?.[0]?.delta?.content; if (d) onDelta(d); });
    }
    // Stream a completion from the active provider, calling onDelta(textChunk) as tokens arrive.
    function stream(opts) { return getProvider() === "openai" ? streamOpenAI(opts) : streamClaude(opts); }

    // Turn a writer mode into a system + user prompt for the model.
    function prompt(mode, tone, length, text) {
      const lengthDesc = { short: "short — about one tight paragraph", medium: "medium — 3 to 4 paragraphs", long: "long, thorough and detailed" }[length] || "medium";
      const system = "You are ThinkForge AI — a sharp, knowledgeable assistant, as capable and professional as ChatGPT or Claude. Answer the user directly and conversationally. Lead with the substance; never restate the question, never pad with filler, and never use rigid essay scaffolding (no 'Introduction' / 'Body' / 'Conclusion' headings) UNLESS the user explicitly asks for an essay. Use short paragraphs, and bullet points or **bold** only where they genuinely improve clarity. Be accurate, specific and genuinely helpful. Output only the answer — no preamble like 'Here is', no surrounding quotation marks.";
      const t = tone || "professional";
      const map = {
        ask: text,
        essay: `Write a well-structured essay about "${text}". Tone: ${t}. Length: ${lengthDesc}. Include a clear introduction, body paragraphs and a conclusion.`,
        email: `Write a ${t} email about: ${text}. Length: ${lengthDesc}. Start with a "Subject:" line, then the email body with a greeting and sign-off.`,
        post: `Write an engaging social media post about: ${text}. Tone: ${t}. Add relevant emojis and 3-5 hashtags where natural.`,
        ideas: `Generate 10 creative, specific and genuinely useful ideas about: ${text}. Number them 1-10, each with a short explanation.`,
        rewrite: `Rewrite the text below in a ${t} tone, preserving its meaning. Return only the rewritten text.\n\n"""${text}"""`,
        expand: `Expand the text below with more detail, examples and depth, keeping its tone. Return only the expanded text.\n\n"""${text}"""`,
        shorten: `Make the text below shorter and more concise while keeping the key points. Return only the shortened text.\n\n"""${text}"""`,
        grammar: `Correct all spelling, grammar, punctuation and clarity issues in the text below. Keep the author's voice. Return only the corrected text.\n\n"""${text}"""`,
        continue: `Continue writing naturally from where the text below stops, matching its tone and style. Return only the continuation.\n\n"""${text}"""`
      };
      return { system, user: map[mode] || map.essay };
    }

    return { PROVIDERS, info, defaultModel, getProvider, setProvider, getKey, setKey, getModel, setModel, connected, label, stream, prompt };
  })();

  /* ---------- Shared AI connect modal (one source of truth for every tool) ---------- */
  const AIModal = (() => {
    let el;
    function build() {
      el = document.createElement("div");
      el.className = "modal-backdrop"; el.hidden = true;
      el.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head"><h3>⚡ Connect AI</h3><button class="modal-x" data-x aria-label="Close">✕</button></div>
          <div class="ai-status" id="m-status" style="margin-bottom:14px"></div>
          <div class="row">
            <label class="field"><span>AI provider</span><select id="m-provider">${Object.entries(AI.PROVIDERS).map(([v, p]) => `<option value="${v}">${esc(p.label)}</option>`).join("")}</select></label>
            <label class="field"><span>Model</span><select id="m-model"></select></label>
          </div>
          <label class="field"><span>API key</span><input type="password" id="m-key" autocomplete="off" placeholder="sk-..." /></label>
          <div class="btn-row"><button class="btn primary sm" id="m-save">Save &amp; connect</button><button class="btn sm" id="m-clear">Disconnect</button></div>
          <p class="ai-note" id="m-note"></p>
        </div>`;
      document.body.appendChild(el);
      el.addEventListener("click", e => { if (e.target === el || e.target.hasAttribute("data-x")) close(); });
      el.querySelector("#m-provider").addEventListener("change", e => { AI.setProvider(e.target.value); render(); });
      el.querySelector("#m-model").addEventListener("change", e => { AI.setModel(AI.getProvider(), e.target.value); render(); });
      el.querySelector("#m-save").addEventListener("click", () => {
        const p = AI.getProvider(), k = el.querySelector("#m-key").value.trim();
        if (k) AI.setKey(p, k);
        AI.setModel(p, el.querySelector("#m-model").value);
        el.querySelector("#m-key").value = "";
        render(); syncAIBtn(); toast(AI.connected() ? "AI connected ⚡" : "Saved"); go(currentView);
      });
      el.querySelector("#m-clear").addEventListener("click", () => { AI.setKey(AI.getProvider(), ""); render(); syncAIBtn(); toast("Disconnected — using offline engine"); go(currentView); });
    }
    function render() {
      const p = AI.getProvider(), inf = AI.info(p);
      el.querySelector("#m-provider").value = p;
      el.querySelector("#m-model").innerHTML = Object.entries(inf.models).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("");
      el.querySelector("#m-model").value = AI.getModel(p);
      el.querySelector("#m-key").placeholder = inf.keyHint;
      el.querySelector("#m-note").innerHTML = `🔒 Your key is stored <strong>only in this browser</strong> and sent directly to ${esc(inf.label.split(" ")[0])}. Get one at <strong>${esc(inf.keyUrl)}</strong>. Usage is billed to your own account. Not safe for a public website — there the key must live on a backend server.`;
      el.querySelector("#m-status").innerHTML = AI.connected() ? `<span class="dot on"></span> Connected — <strong>${esc(AI.label())}</strong>` : `<span class="dot"></span> Not connected — using the free offline engine.`;
    }
    function open() { if (!el) build(); render(); el.hidden = false; }
    function close() { if (el) el.hidden = true; }
    return { open, close };
  })();
  function syncAIBtn() { const b = $("#ai-btn"); if (b) b.classList.toggle("on", AI.connected()); }

  // Status chip shown at the top of every AI-powered tool.
  function aiChip() {
    return AI.connected()
      ? `<div class="ai-chip on" data-action="open-ai"><span class="dot on"></span> Powered by <strong>${esc(AI.label())}</strong> — tap to change</div>`
      : `<div class="ai-chip" data-action="open-ai"><span class="dot"></span> <strong>Offline mode.</strong> Tap to connect Claude or ChatGPT for genuinely intelligent results.</div>`;
  }
  // Stream a model response (Markdown) into an output element, with a live caret.
  async function aiInto(outEl, system, user) {
    outEl.dataset.raw = "";
    outEl.innerHTML = `<div class="spinner-line">${esc(AI.info().label.split(" ")[0])} is thinking <span class="dots"><i></i><i></i><i></i></span></div>`;
    let acc = "";
    await AI.stream({ system, user, onDelta: d => { acc += d; outEl.dataset.raw = acc; outEl.innerHTML = mdLite(acc) + '<span class="caret"></span>'; outEl.scrollTop = outEl.scrollHeight; } });
    outEl.innerHTML = mdLite(acc) || '<span class="muted">No content returned.</span>';
    return acc;
  }
  function aiErr(outEl, e) {
    outEl.innerHTML = `<div class="ai-err">⚠️ ${esc(e.message || "Something went wrong")}</div><p class="muted" style="margin-top:8px">Tap the ⚡ button (top bar) to fix your key, or disconnect to use the offline engine.</p>`;
  }

  /* ---------- Reminders engine ---------- */
  let currentView = "dashboard";
  const Rem = (() => {
    const DAY = 86400000;
    const pad = n => String(n).padStart(2, "0");
    const at = (days, h, m) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.getTime(); };
    const uid = () => "r" + Date.now() + Math.random().toString(36).slice(2, 6);

    function toInput(ts) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
    function fromInput(s) { const t = new Date(s).getTime(); return isNaN(t) ? null : t; }
    function whenStr(ts) {
      const d = new Date(ts), n = new Date();
      const same = (a, b) => a.toDateString() === b.toDateString();
      let day;
      if (same(d, n)) day = "Today";
      else if (same(d, new Date(n.getTime() + DAY))) day = "Tomorrow";
      else if (same(d, new Date(n.getTime() - DAY))) day = "Yesterday";
      else day = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
      return `${day}, ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
    }

    function add(r) { state.reminders.unshift(Object.assign({ id: uid(), fired: false }, r)); }
    function remove(id) { state.reminders = state.reminders.filter(r => r.id !== id); save(); refreshBadges(); }
    function removeByList(listId) { state.reminders = state.reminders.filter(r => r.listId !== listId); save(); refreshBadges(); }
    function byTask(taskId) { return state.reminders.find(r => r.taskId === taskId); }

    function scheduleTasks(list) {
      list.tasks.forEach((t, i) => { t.remindAt = at(i + 1, 17, 0); add({ title: t.text, time: t.remindAt, source: "Task · " + list.goal, taskId: t.id, listId: list.id }); });
      refreshBadges();
    }
    function scheduleStudy(r) {
      const id = "study" + Date.now();
      r.plan.forEach(d => { const first = (d.items[0]?.label || d.title).replace(/^[^\w]+\s*/, ""); add({ title: `Day ${d.day}: ${first}`, time: at(d.day - 1, 16, 0), source: "Study · " + r.exam, listId: id }); });
      refreshBadges();
      return id;
    }
    function scheduleCareer(r) {
      const id = "career" + Date.now();
      const label = r.label.replace(/\s*[^\w\s].*$/, "").trim();
      r.steps.forEach((s, i) => add({ title: s.h, time: at((i + 1) * 7, 18, 0), source: "Career · " + label, listId: id }));
      refreshBadges();
      return id;
    }

    function pending() { return state.reminders.filter(r => !r.fired); }
    function refreshBadges() {
      const c = pending().length;
      ["#bell-badge", "#rem-badge"].forEach(sel => { const el = $(sel); if (!el) return; el.textContent = c; el.hidden = c === 0; });
    }
    function fire(r) {
      r.fired = true;
      if ("Notification" in window && Notification.permission === "granted") {
        try { new Notification("⏰ ThinkForge reminder", { body: r.title, tag: r.id }); } catch (e) {}
      }
      toast("⏰ " + r.title);
    }
    function tick() {
      const now = Date.now(); let changed = false;
      state.reminders.forEach(r => { if (!r.fired && r.time <= now) { fire(r); changed = true; } });
      if (changed) { save(); refreshBadges(); if (currentView === "reminders") Views.reminders(); }
    }
    function ensurePermission() {
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    }
    function start() {
      refreshBadges(); tick();
      setInterval(tick, 30000);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
    }
    return { add, remove, removeByList, byTask, scheduleTasks, scheduleStudy, scheduleCareer, refreshBadges, ensurePermission, start, tick, toInput, fromInput, whenStr };
  })();

  /* ============================================================
     VIEWS
     ============================================================ */
  const Views = {};

  /* ---------- Dashboard ---------- */
  Views.dashboard = () => {
    const noteCount = state.notes.length;
    const taskCount = state.taskLists.reduce((a, l) => a + l.tasks.length, 0);
    const doneCount = state.taskLists.reduce((a, l) => a + l.tasks.filter(t => t.done).length, 0);
    const tools = [
      ["writer", "✍️", "AI Writer", "Essays, emails, posts & ideas — generated and rewritten in any tone."],
      ["summarizer", "📚", "Summarizer", "Turn long notes & textbooks into clear key points."],
      ["study", "📅", "Study Planner", "“Plan my week for exams” → a full day-by-day timetable."],
      ["tasks", "✅", "Task Organizer", "Turn any goal into a step-by-step checklist."],
      ["career", "🚀", "Career Planner", "Step-by-step roadmaps for the career you want."],
      ["systems", "🗂️", "System Builder", "Auto-build content calendars, project boards & budgets."],
      ["qa", "🔍", "Ask My Notes", "Ask questions and get answers from your own notes."],
      ["notes", "📝", "My Notes", "Your personal workspace — write and store everything."]
    ];
    host.innerHTML = `
      <div class="wrap-wide">
        <div class="hero">
          <h2>${greetWord()}, let's plan something great.</h2>
          <p>ThinkForge is your AI study & life planning workspace — for students, professionals and everyone. Pick a tool below to get started.</p>
          <div class="hero-stats">
            <div class="hero-stat"><div class="n count" data-count="${noteCount}">0</div><div class="l">Notes</div></div>
            <div class="hero-stat"><div class="n count" data-count="${taskCount}">0</div><div class="l">Tasks</div></div>
            <div class="hero-stat"><div class="n count" data-count="${taskCount ? Math.round(doneCount / taskCount * 100) : 0}" data-suffix="%">0%</div><div class="l">Completed</div></div>
          </div>
        </div>
        <div class="section-title">AI Tools</div>
        <div class="tool-grid">
          ${tools.map(([v, i, t, d]) => `
            <div class="tool-card" data-view="${v}">
              <div class="t-ico">${i}</div>
              <h3>${t}</h3><p>${d}</p>
            </div>`).join("")}
        </div>
      </div>`;
    $$(".tool-card", host).forEach(c => c.addEventListener("click", () => go(c.dataset.view)));
    animateCounts();
  };

  // count-up animation for dashboard stats
  function animateCounts() {
    $$(".count", host).forEach(el => {
      const target = +el.dataset.count || 0, suf = el.dataset.suffix || "", dur = 750;
      let t0 = null;
      const step = (t) => {
        if (t0 === null) t0 = t;
        const p = Math.min(1, (t - t0) / dur);
        const eased = 0.5 - Math.cos(Math.PI * p) / 2; // easeInOut
        el.textContent = Math.round(target * eased) + suf;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  /* ---------- AI Writer ---------- */
  Views.writer = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>✍️ AI Writer</h2><p>Ask anything and get a direct, professional answer — or write essays, emails and posts and transform your own text. Connect Claude or ChatGPT for genuinely intelligent, streaming answers; the built-in offline writer works for free.</p></div>

        ${aiChip()}

        <div class="card">
          <div class="row">
            <label class="field"><span>What do you want to do?</span>
              <select id="w-mode">
                <option value="ask">💬 Ask anything (chat)</option>
                <option value="essay">Write an essay</option>
                <option value="email">Write an email</option>
                <option value="post">Write a social media post</option>
                <option value="ideas">Generate 10 ideas</option>
                <option value="rewrite">Rewrite text (change tone)</option>
                <option value="expand">Expand / lengthen text</option>
                <option value="shorten">Shorten text</option>
                <option value="grammar">Fix grammar & clarity</option>
                <option value="continue">Continue writing</option>
              </select>
            </label>
            <label class="field" id="w-tone-wrap"><span>Tone</span>
              <select id="w-tone">
                <option value="professional">Professional</option>
                <option value="formal">Formal</option>
                <option value="simple">Simple &amp; clear</option>
                <option value="friendly">Friendly</option>
                <option value="confident">Confident</option>
                <option value="persuasive">Persuasive</option>
              </select>
            </label>
            <label class="field" id="w-len-wrap"><span>Length</span>
              <select id="w-len"><option value="short">Short</option><option value="medium" selected>Medium</option><option value="long">Long</option></select>
            </label>
          </div>
          <label class="field"><span id="w-input-label">Topic</span>
            <textarea id="w-input" placeholder="e.g. The importance of saving money"></textarea>
          </label>
          <div class="btn-row"><button class="btn primary" id="w-run">✨ Generate</button></div>
          <div class="output" id="w-out"></div>
          <div class="btn-row" id="w-actions" style="display:none">
            <button class="btn sm" data-act="copy">📋 Copy</button>
            <button class="btn sm" data-act="note">📝 Save as note</button>
            <button class="btn sm" data-act="redo">🔁 Regenerate</button>
          </div>
        </div>
      </div>`;

    const mode = $("#w-mode"), input = $("#w-input"), label = $("#w-input-label");
    const transforms = ["rewrite", "expand", "shorten", "grammar", "continue"];
    const syncMode = () => {
      const m = mode.value, needsText = transforms.includes(m);
      label.textContent = m === "ask" ? "Your question" : needsText ? "Your text" : "Topic";
      input.placeholder = m === "ask" ? "e.g. Why is working out important?  ·  How do I start saving money?"
        : needsText ? "Paste the text you want to work on…" : "e.g. The importance of saving money";
      $("#w-len-wrap").style.display = ["essay", "email", "post"].includes(m) ? "block" : "none";
      $("#w-tone-wrap").style.display = m === "ask" ? "none" : "block";
    };
    mode.addEventListener("change", syncMode); syncMode();

    // ----- generate -----
    const runOffline = (m, text, out) => {
      think(out, () => {
        let res;
        if (m === "ask") res = Engine.answer(text);
        else if (m === "rewrite") res = Engine.rewrite(text, $("#w-tone").value);
        else if (m === "expand") res = Engine.expand(text);
        else if (m === "shorten") res = Engine.shorten(text);
        else if (m === "grammar") res = Engine.fixGrammar(text);
        else if (m === "continue") res = Engine.continueText(text);
        else res = Engine.generate(m, text);
        out.dataset.raw = res; out.innerHTML = mdLite(res);
        $("#w-actions").style.display = "flex";
      });
    };
    const runAI = async (m, text, out) => {
      const { system, user } = AI.prompt(m, $("#w-tone").value, $("#w-len").value, text);
      const btn = $("#w-run"); btn.disabled = true; $("#w-actions").style.display = "none";
      try { await aiInto(out, system, user); $("#w-actions").style.display = "flex"; }
      catch (e) { aiErr(out, e); }
      finally { btn.disabled = false; }
    };
    const run = () => {
      const text = input.value.trim();
      if (!text) return toast("Please type something first ✍️");
      const out = $("#w-out"), m = mode.value;
      if (AI.connected()) runAI(m, text, out); else runOffline(m, text, out);
    };
    $("#w-run").addEventListener("click", run);

    $("#w-actions").addEventListener("click", e => {
      const a = e.target.dataset.act; if (!a) return;
      const raw = $("#w-out").dataset.raw || "";
      if (a === "copy") copyText(raw);
      if (a === "note") saveAsNote("AI Writer — " + new Date().toLocaleDateString(), raw);
      if (a === "redo") run();
    });
  };

  /* ---------- Summarizer ---------- */
  Views.summarizer = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>📚 Summarizer</h2><p>Paste long notes, an article or a textbook chapter. ThinkForge pulls out a TL;DR, the key points and the main topics.</p></div>
        ${aiChip()}
        <div class="card">
          <label class="field"><span>Your text</span>
            <textarea id="s-input" style="min-height:180px" placeholder="Paste your long notes or document here…"></textarea>
          </label>
          <div class="row" style="align-items:end">
            <label class="field" style="margin-bottom:0"><span>Summary length</span>
              <select id="s-len"><option value="0.2">Short</option><option value="0.3" selected>Medium</option><option value="0.45">Detailed</option></select>
            </label>
            <div style="flex:2"><button class="btn primary" id="s-run">📚 Summarize</button>
              <button class="btn" id="s-load">Use a note</button></div>
          </div>
          <div class="output" id="s-out"></div>
          <div class="btn-row" id="s-actions" style="display:none">
            <button class="btn sm" data-act="copy">📋 Copy</button>
            <button class="btn sm" data-act="note">📝 Save as note</button>
          </div>
        </div>
      </div>`;
    $("#s-load").addEventListener("click", () => {
      const n = state.notes[0]; if (!n) return toast("No notes yet");
      $("#s-input").value = n.body; toast("Loaded your latest note");
    });
    $("#s-run").addEventListener("click", async () => {
      const text = $("#s-input").value.trim();
      if (text.split(/\s+/).length < 25) return toast("Paste a bit more text (25+ words) 📝");
      const out = $("#s-out");
      if (AI.connected()) {
        const depth = { "0.2": "a tight, short", "0.3": "a balanced", "0.45": "a thorough, detailed" }[$("#s-len").value] || "a balanced";
        const sys = "You are an expert analyst and summarizer. Produce accurate, well-structured summaries with no fluff.";
        const user = `Summarize the text below into ${depth} summary. Format in Markdown exactly as:\n\n**TL;DR:** one or two sentences.\n\n**Key points:**\n- 4 to 6 bullets capturing the most important information.\n\n**Main topics:** a short comma-separated list of themes.\n\nText:\n"""${text}"""`;
        try { await aiInto(out, sys, user); $("#s-actions").style.display = "flex"; } catch (e) { aiErr(out, e); }
        return;
      }
      think(out, () => {
        const r = Engine.structuredSummary(text);
        const raw = `TL;DR: ${r.tldr}\n\nKey points:\n${r.keyPoints.map(p => "• " + p).join("\n")}`;
        out.dataset.raw = raw;
        out.innerHTML = `
          <h4>⚡ TL;DR</h4><p>${esc(r.tldr)}</p>
          <h4>🔑 Key points</h4><ul>${r.keyPoints.map(p => `<li>${esc(p)}</li>`).join("")}</ul>
          <h4>🏷️ Main topics</h4><div class="chips">${r.topics.map(t => `<span class="chip">${esc(t)}</span>`).join("")}</div>
          <p class="muted" style="margin-top:14px">Reduced from ${r.wordCount} words to ${Engine.topKeywords(r.tldr).length ? r.tldr.split(/\s+/).length : 0} words.</p>`;
        $("#s-actions").style.display = "flex";
      });
    });
    $("#s-actions").addEventListener("click", e => {
      const a = e.target.dataset.act; if (!a) return;
      const raw = $("#s-out").dataset.raw || "";
      if (a === "copy") copyText(raw);
      if (a === "note") saveAsNote("Summary — " + new Date().toLocaleDateString(), raw);
    });
  };

  /* ---------- Study Planner ---------- */
  Views.study = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>📅 Study Planner</h2><p>Tell ThinkForge your subjects and how many days you have. It builds a complete day-by-day study timetable with smart breaks and revision days.</p></div>
        ${aiChip()}
        <div class="card">
          <label class="field"><span>What are you preparing for?</span>
            <input id="p-exam" placeholder="e.g. Final Exams / Certification / Midterms" />
          </label>
          <label class="field"><span>Subjects / topics (separate with commas)</span>
            <textarea id="p-subjects" style="min-height:80px" placeholder="e.g. Mathematics, English, Integrated Science, Social Studies"></textarea>
          </label>
          <div class="row">
            <label class="field"><span>Days until exam</span><input id="p-days" type="number" value="7" min="1" max="60" /></label>
            <label class="field"><span>Study hours per day</span><input id="p-hours" type="number" value="3" min="1" max="14" step="0.5" /></label>
          </div>
          <div class="chips" style="margin-bottom:14px">
            <span class="chip" data-fill="Mathematics, English, Science, History">School exams</span>
            <span class="chip" data-fill="Biology, Chemistry, Physics, Maths">Science track</span>
            <span class="chip" data-fill="Programming, Database, Networking, Project">IT / Tech</span>
          </div>
          <div class="btn-row"><button class="btn primary" id="p-run">📅 Build my study plan</button></div>
        </div>
        <div id="p-out"></div>
      </div>`;
    $$(".chip[data-fill]", host).forEach(c => c.addEventListener("click", () => { $("#p-subjects").value = c.dataset.fill; }));
    $("#p-run").addEventListener("click", async () => {
      const subjects = $("#p-subjects").value.trim();
      if (!subjects) return toast("Add at least one subject 📚");
      Rem.ensurePermission();
      const out = $("#p-out");
      const days = $("#p-days").value, hours = $("#p-hours").value, exam = $("#p-exam").value || "your exams";
      if (AI.connected()) {
        const r = Engine.studyPlan({ subjects, days, hoursPerDay: hours, exam });
        Rem.scheduleStudy(r); save();
        const sys = "You are an expert study coach who builds realistic, motivating study plans.";
        const user = `Create a detailed ${r.days}-day study plan for "${exam}". Subjects/topics: ${subjects}. About ${hours} hours per day. For each day, give a "## Day N" heading and a bullet list of specific, timed study blocks (with short breaks) tailored to the subjects; include revision and past-paper practice days; finish with a "## Study tips" section of 5 high-impact tips. Use Markdown.`;
        try { await aiInto(out, sys, user); toast(`⏰ Daily reminders set for all ${r.days} days`); out.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { aiErr(out, e); }
        return;
      }
      think(out, () => {
        const r = Engine.studyPlan({ subjects, days, hoursPerDay: hours, exam });
        Rem.scheduleStudy(r); save();
        out.innerHTML = `
          <div class="card" style="margin-top:18px">
            <h3 style="font-size:18px">📖 Your ${r.days}-day plan for ${esc(r.exam)}</h3>
            <p style="color:var(--text-soft);margin:6px 0 0">${r.subjects.length} subjects · ${r.hoursPerDay} hrs/day · smart breaks & revision days included.</p>
          </div>
          ${r.plan.map(d => `
            <div class="day-block">
              <h4><span class="pill">Day ${d.day}</span> ${d.title}</h4>
              <ul>${d.items.map(it => `<li><span class="time">${it.time}</span><span>${esc(it.label)}</span></li>`).join("")}</ul>
            </div>`).join("")}
          <div class="card"><h4 style="font-size:15px;color:var(--primary-strong)">💡 Study smart — tips</h4>
            <ul style="margin:10px 0 0;padding-left:20px;color:var(--text-soft)">${r.tips.map(t => `<li style="margin:5px 0">${esc(t)}</li>`).join("")}</ul>
          </div>
          <div class="btn-row"><button class="btn" id="p-save">📝 Save plan to notes</button></div>`;
        $("#p-save").addEventListener("click", () => {
          const txt = r.plan.map(d => `Day ${d.day} — ${d.title}\n` + d.items.map(it => `  ${it.time}: ${it.label}`).join("\n")).join("\n\n");
          saveAsNote(`Study Plan — ${r.exam}`, txt);
        });
        toast(`⏰ Daily reminders set for all ${r.days} study days`);
        out.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  };

  /* ---------- Task Organizer ---------- */
  Views.tasks = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>✅ Task Organizer</h2><p>Type any goal. ThinkForge breaks it into clear, ordered steps you can check off. Your lists are saved automatically.</p></div>
        ${aiChip()}
        <div class="card">
          <label class="field"><span>What's your goal?</span>
            <input id="g-input" placeholder="e.g. Start a small printing business / Learn web design / Pass my exams" />
          </label>
          <div class="btn-row"><button class="btn primary" id="g-run">⚡ Break into steps</button></div>
        </div>
        <div id="g-lists"></div>
      </div>`;
    $("#g-input").addEventListener("keydown", e => { if (e.key === "Enter") $("#g-run").click(); });
    const addList = (goal, tasks) => {
      const list = { id: "l" + Date.now(), goal, tasks: tasks.map((t, i) => ({ id: "t" + Date.now() + i, text: t, done: false })) };
      Rem.scheduleTasks(list);
      state.taskLists.unshift(list); save();
      $("#g-input").value = "";
      renderTaskLists();
      toast(`⏰ ${list.tasks.length} reminders set — one task per day`);
    };
    $("#g-run").addEventListener("click", async () => {
      const goal = $("#g-input").value.trim();
      if (!goal) return toast("Type your goal first 🎯");
      Rem.ensurePermission();
      const lists = $("#g-lists");
      if (AI.connected()) {
        lists.innerHTML = `<div class="card" style="margin-top:18px"><div class="spinner-line">${esc(AI.info().label.split(" ")[0])} is planning your steps <span class="dots"><i></i><i></i><i></i></span></div></div>`;
        const sys = "You are a productivity expert. Break a goal into a clear, ordered checklist of specific, actionable steps. Return ONLY the steps, one per line, with no numbering, bullets, headings or commentary.";
        try {
          let acc = ""; await AI.stream({ system: sys, user: `Goal: ${goal}\n\nReturn 6 to 10 concrete steps, one per line.`, onDelta: d => { acc += d; } });
          const steps = acc.split(/\n+/).map(s => s.replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, "").trim()).filter(s => s.length > 2).slice(0, 12);
          if (!steps.length) throw new Error("No steps returned.");
          addList(goal, steps);
        } catch (e) { aiErr(lists, e); }
        return;
      }
      think(lists, () => addList(goal, Engine.breakGoal(goal).map(t => t.text)));
    });
    renderTaskLists();
    function renderTaskLists() {
      const wrap = $("#g-lists");
      if (!state.taskLists.length) { wrap.innerHTML = `<div class="empty"><div class="big">✅</div><p>No task lists yet. Type a goal above to generate one.</p></div>`; return; }
      wrap.innerHTML = state.taskLists.map(l => {
        const done = l.tasks.filter(t => t.done).length, pct = Math.round(done / l.tasks.length * 100);
        return `<div class="card" data-list="${l.id}" style="margin-top:18px">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <h3 style="font-size:17px">🎯 ${esc(l.goal)}</h3>
            <button class="btn sm ghost" data-del="${l.id}">🗑️</button>
          </div>
          <div class="progress-wrap"><div class="progress-bar" style="width:${pct}%"></div></div>
          <div class="checklist">
            ${l.tasks.map(t => `<div class="task ${t.done ? "done" : ""}">
              <input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""}/>
              <div class="t-text">
                <div class="t-main">${esc(t.text)}</div>
                <div class="t-when">⏰ Remind me: <input type="datetime-local" class="mini" data-remtask="${t.id}" value="${t.remindAt ? Rem.toInput(t.remindAt) : ""}"/></div>
              </div></div>`).join("")}
          </div>
          <div style="font-size:13px;color:var(--text-faint);margin-top:10px">${done}/${l.tasks.length} done · ${pct}%</div>
        </div>`;
      }).join("");
      $$("input[data-task]", wrap).forEach(cb => cb.addEventListener("change", () => {
        for (const l of state.taskLists) { const t = l.tasks.find(x => x.id === cb.dataset.task); if (t) { t.done = cb.checked; break; } }
        save(); renderTaskLists();
      }));
      $$("input[data-remtask]", wrap).forEach(inp => inp.addEventListener("change", () => {
        const ts = Rem.fromInput(inp.value); if (ts == null) return;
        for (const l of state.taskLists) {
          const t = l.tasks.find(x => x.id === inp.dataset.remtask);
          if (t) { t.remindAt = ts; const r = Rem.byTask(t.id); if (r) { r.time = ts; r.fired = false; } else Rem.add({ title: t.text, time: ts, source: "Task · " + l.goal, taskId: t.id, listId: l.id }); break; }
        }
        save(); Rem.refreshBadges(); toast("Reminder updated ⏰");
      }));
      $$("[data-del]", wrap).forEach(b => b.addEventListener("click", () => {
        Rem.removeByList(b.dataset.del);
        state.taskLists = state.taskLists.filter(l => l.id !== b.dataset.del); save(); renderTaskLists(); toast("List deleted");
      }));
    }
  };

  /* ---------- Career Planner ---------- */
  Views.career = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>🚀 Career Planner</h2><p>Tell ThinkForge the career you want. It generates a realistic step-by-step roadmap with skills, timelines and free resources.</p></div>
        ${aiChip()}
        <div class="card">
          <label class="field"><span>What do you want to become?</span>
            <input id="c-input" placeholder="e.g. Software Developer, UI/UX Designer, Entrepreneur…" />
          </label>
          <div class="chips" style="margin-bottom:14px">
            ${["Software Developer", "UI/UX Designer", "Data Analyst", "Digital Marketer", "Cybersecurity Analyst", "Graphic Designer", "Product Manager", "Content Creator", "Entrepreneur"].map(c => `<span class="chip" data-c="${c}">${c}</span>`).join("")}
          </div>
          <div class="btn-row"><button class="btn primary" id="c-run">🚀 Build my roadmap</button></div>
        </div>
        <div id="c-out"></div>
      </div>`;
    $$(".chip[data-c]", host).forEach(c => c.addEventListener("click", () => { $("#c-input").value = c.dataset.c; $("#c-run").click(); }));
    $("#c-input").addEventListener("keydown", e => { if (e.key === "Enter") $("#c-run").click(); });
    $("#c-run").addEventListener("click", async () => {
      const career = $("#c-input").value.trim();
      if (!career) return toast("Type a career goal 🎯");
      Rem.ensurePermission();
      const out = $("#c-out");
      if (AI.connected()) {
        Rem.scheduleCareer(Engine.careerRoadmap(career)); save();
        const sys = "You are an expert career coach. Give concrete, realistic, up-to-date roadmaps. Name SPECIFIC courses and resources with their platform (e.g. Coursera, edX, freeCodeCamp, YouTube channels) and tag each as free or paid.";
        const user = `Create a detailed, step-by-step career roadmap to become a ${career}. Use Markdown. For each phase give a "## Phase — timeline" heading, the skills to learn, and a "Recommended courses" list naming specific resources + platform + (free/paid). End with a "## How to get hired or get clients" section. Be practical and motivating.`;
        try { await aiInto(out, sys, user); toast("⏰ Weekly check-in reminders set"); out.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { aiErr(out, e); }
        return;
      }
      think(out, () => {
        const r = Engine.careerRoadmap(career);
        Rem.scheduleCareer(r); save();
        const course = c => `<div class="course"><span class="c-plat">${esc(c.platform)}</span><div class="c-info"><div class="c-name">${esc(c.name)} ${c.free ? '<span class="c-free">Free</span>' : '<span class="c-paid">Paid</span>'}</div><div class="c-by">${esc(c.by)}</div></div></div>`;
        out.innerHTML = `
          <div class="card" style="margin-top:18px">
            <h3 style="font-size:19px">Roadmap: ${esc(r.label)}</h3>
            <p style="color:var(--text-soft);margin:6px 0 0">${esc(r.overview || (r.generic ? "A general path — follow each phase in order." : "A proven path. Move to the next stage only when you're confident in the current one."))}</p>
            <div class="roadmap-meta">📚 ${r.steps.reduce((a, s) => a + (s.courses ? s.courses.length : 0), 0)} hand-picked courses & resources · ${r.steps.length} phases</div>
          </div>
          <div class="card">
            ${r.steps.map((s, i) => `
              <div class="roadmap-step">
                <div class="marker"><div class="num">${i + 1}</div>${i < r.steps.length - 1 ? '<div class="line"></div>' : ''}</div>
                <div class="body">
                  <div class="tl">${esc(s.tl)}</div>
                  <h4>${esc(s.h)}</h4><p>${esc(s.p)}</p>
                  ${s.li && s.li.length ? `<div class="step-sub">What to learn / do</div><ul>${s.li.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
                  ${s.courses && s.courses.length ? `<div class="courses"><div class="courses-h">📚 Recommended courses & where to find them</div>${s.courses.map(course).join("")}</div>` : ""}
                </div>
              </div>`).join("")}
          </div>
          <div class="card" style="font-size:13px;color:var(--text-soft)">💡 <strong>Tip:</strong> Most Coursera & edX courses can be <strong>audited for free</strong> — you only pay if you want the certificate. Financial aid is available on Coursera if you apply. YouTube and the free resources above are enough to become job-ready.</div>
          <div class="btn-row"><button class="btn" id="c-save">📝 Save full roadmap to notes</button></div>`;
        $("#c-save").addEventListener("click", () => {
          const txt = r.steps.map((s, i) => {
            const courses = s.courses && s.courses.length ? "\n   Courses:\n" + s.courses.map(c => `     • ${c.name} — ${c.platform} (${c.by})${c.free ? " [Free]" : " [Paid]"}`).join("\n") : "";
            return `${i + 1}. ${s.h} (${s.tl})\n${s.p}\n` + s.li.map(x => "   - " + x).join("\n") + courses;
          }).join("\n\n");
          saveAsNote(`Career Roadmap — ${r.label}`, (r.overview || "") + "\n\n" + txt);
        });
        toast(`⏰ Weekly check-in reminders set for each phase`);
        out.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  };

  /* ---------- System Builder ---------- */
  Views.systems = () => {
    host.innerHTML = `
      <div class="wrap-wide">
        <div class="page-head"><h2>🗂️ System Builder</h2><p>ThinkForge builds whole systems, not just answers — ready-to-use calendars, plans, trackers and budgets you can edit, copy or save as a note.</p></div>
        <div class="card">
          <div class="row">
            <label class="field"><span>What should I build?</span>
              <select id="sy-kind">
                <optgroup label="Work & Projects">
                  <option value="project">📋 Project Plan / Task Board</option>
                  <option value="roadmap">🚀 Product / Project Roadmap</option>
                  <option value="meeting">📝 Meeting Notes & Action Items</option>
                  <option value="bug">🐞 Bug / Issue Tracker</option>
                  <option value="crm">🤝 Client / Sales Tracker</option>
                </optgroup>
                <optgroup label="Study & Career">
                  <option value="study">📚 Study Tracker</option>
                  <option value="goals">🎯 Goal & OKR Tracker</option>
                  <option value="job">💼 Job Application Tracker</option>
                  <option value="content">📆 Content Calendar (7-day)</option>
                </optgroup>
                <optgroup label="Money">
                  <option value="budget">💰 Monthly Budget Planner</option>
                  <option value="savings">💵 Savings Goal Tracker</option>
                </optgroup>
                <optgroup label="Business">
                  <option value="inventory">📦 Inventory / Stock Tracker</option>
                  <option value="event">🎉 Event Planning Checklist</option>
                </optgroup>
                <optgroup label="Personal & Health">
                  <option value="habits">✅ Habit Tracker</option>
                  <option value="weekly">🗓️ Weekly Schedule</option>
                  <option value="fitness">🏋️ Fitness / Workout Plan</option>
                  <option value="meal">🍽️ Weekly Meal Plan</option>
                </optgroup>
              </select>
            </label>
            <label class="field"><span>About (topic / project / brand) — optional</span><input id="sy-topic" placeholder="e.g. My fashion brand, exams, freelance design" /></label>
          </div>
          <div class="btn-row"><button class="btn primary" id="sy-run">🗂️ Build system</button></div>
        </div>
        <div id="sy-out"></div>
      </div>`;
    $("#sy-topic").addEventListener("keydown", e => { if (e.key === "Enter") $("#sy-run").click(); });
    $("#sy-run").addEventListener("click", () => {
      const out = $("#sy-out");
      think(out, () => {
        const r = Engine.buildSystem($("#sy-kind").value, $("#sy-topic").value);
        const badgeCols = new Set(["Status", "Priority", "Type", "Stage", "Severity"]);
        out.innerHTML = `
          <div class="card" style="margin-top:18px">
            <h3 style="font-size:19px">${esc(r.title)}</h3>
            <p style="color:var(--text-soft);margin:6px 0 0">${esc(r.intro)}</p>
            ${r.summary ? `<div class="sys-summary">${r.summary.map(s => `<div class="sys-stat ${s.accent ? "accent" : ""}"><div class="n">${esc(String(s.value))}</div><div class="l">${esc(s.label)}</div></div>`).join("")}</div>` : ""}
            <div class="table-scroll">
              <table class="builder">
                <thead><tr>${r.cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>
                <tbody>${r.rows.map(row => `<tr>${row.map((cell, i) => `<td>${badgeCols.has(r.cols[i]) ? badge(cell) : esc(String(cell))}</td>`).join("")}</tr>`).join("")}</tbody>
              </table>
            </div>
          </div>
          ${r.tips ? `<div class="card"><h4 style="font-size:15px;color:var(--primary-strong)">💡 How to use this system</h4><ul style="margin:10px 0 0;padding-left:20px;color:var(--text-soft)">${r.tips.map(t => `<li style="margin:5px 0">${esc(t)}</li>`).join("")}</ul></div>` : ""}
          <div class="btn-row"><button class="btn sm" id="sy-copy">📋 Copy as table</button><button class="btn sm" id="sy-save">📝 Save to notes</button></div>`;
        const toText = () => {
          const header = r.cols.join(" | ");
          const sep = r.cols.map(() => "---").join(" | ");
          const body = r.rows.map(row => row.map(c => String(c)).join(" | ")).join("\n");
          const sum = r.summary ? "\n\n" + r.summary.map(s => `${s.label}: ${s.value}`).join("\n") : "";
          const tips = r.tips ? "\n\nHow to use:\n" + r.tips.map(t => "• " + t).join("\n") : "";
          return `${r.title}\n${r.intro}\n\n${header}\n${sep}\n${body}${sum}${tips}`;
        };
        $("#sy-copy").addEventListener("click", () => copyText(toText(), "System copied as a table 📋"));
        $("#sy-save").addEventListener("click", () => saveAsNote(r.title, toText()));
        out.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    function badge(v) {
      const s = String(v).toLowerCase();
      if (/high|need|out of stock|critical|urgent|rejected|lost/.test(s)) return `<span class="badge red">${esc(v)}</span>`;
      if (/done|complete|won|active|paid|resolved/.test(s)) return `<span class="badge green">${esc(v)}</span>`;
      if (/medium|planned|in progress|proposal|contacted|want|saving|on hold|low stock|interview|assessment/.test(s)) return `<span class="badge gold">${esc(v)}</span>`;
      return `<span class="badge">${esc(v)}</span>`;
    }
  };

  /* ---------- My Notes ---------- */
  Views.notes = () => {
    host.innerHTML = `
      <div class="wrap-wide">
        <div class="page-head" style="display:flex;justify-content:space-between;align-items:center">
          <div><h2>📝 My Notes</h2></div>
          <button class="btn primary" id="n-new">+ New note</button>
        </div>
        <div class="notes-layout">
          <div class="notes-list" id="n-list"></div>
          <div id="n-editor"></div>
        </div>
      </div>`;
    $("#n-new").addEventListener("click", () => {
      const n = { id: "n" + Date.now(), title: "Untitled", body: "", updated: Date.now() };
      state.notes.unshift(n); state.activeNote = n.id; save(); renderNotes();
    });
    renderNotes();
    function renderNotes() {
      const list = $("#n-list");
      if (!state.notes.length) { list.innerHTML = `<div class="empty"><p>No notes yet.</p></div>`; $("#n-editor").innerHTML = ""; return; }
      if (!state.notes.find(n => n.id === state.activeNote)) state.activeNote = state.notes[0].id;
      list.innerHTML = state.notes.map(n => `
        <div class="note-item ${n.id === state.activeNote ? "active" : ""}" data-id="${n.id}">
          <h4>${esc(n.title || "Untitled")}</h4>
          <p>${esc((n.body || "No content").slice(0, 60))}</p>
        </div>`).join("");
      $$(".note-item", list).forEach(it => it.addEventListener("click", () => { state.activeNote = it.dataset.id; save(); renderNotes(); }));
      const n = state.notes.find(x => x.id === state.activeNote);
      $("#n-editor").innerHTML = `
        <div class="note-editor">
          <input class="title" id="ne-title" value="${esc(n.title)}" placeholder="Note title" />
          <textarea class="body" id="ne-body" placeholder="Start writing…">${esc(n.body)}</textarea>
          <div class="note-toolbar">
            <button class="btn sm" data-na="summarize">📚 Summarize</button>
            <button class="btn sm" data-na="grammar">✓ Fix grammar</button>
            <button class="btn sm" data-na="continue">➡️ Continue</button>
            <button class="btn sm ghost" data-na="delete" style="margin-left:auto">🗑️ Delete</button>
          </div>
        </div>`;
      const title = $("#ne-title"), body = $("#ne-body");
      const sync = () => { n.title = title.value; n.body = body.value; n.updated = Date.now(); save(); };
      let t; const debounced = () => { clearTimeout(t); t = setTimeout(() => { sync(); $$(".note-item", list).find(x => x.dataset.id === n.id).querySelector("h4").textContent = n.title || "Untitled"; }, 400); };
      title.addEventListener("input", debounced); body.addEventListener("input", debounced);
      $$("[data-na]", host).forEach(b => b.addEventListener("click", () => {
        const a = b.dataset.na;
        if (a === "delete") { state.notes = state.notes.filter(x => x.id !== n.id); save(); renderNotes(); toast("Note deleted"); return; }
        if (!body.value.trim()) return toast("Write something first ✍️");
        if (a === "summarize") { const r = Engine.structuredSummary(body.value); body.value += `\n\n— SUMMARY —\n${r.tldr}\n\nKey points:\n${r.keyPoints.map(p => "• " + p).join("\n")}`; }
        if (a === "grammar") body.value = Engine.fixGrammar(body.value);
        if (a === "continue") body.value = Engine.continueText(body.value);
        sync(); toast("Done ✨");
      }));
    }
  };

  /* ---------- Ask My Notes (Q&A) ---------- */
  Views.qa = () => {
    host.innerHTML = `
      <div class="wrap">
        <div class="page-head"><h2>🔍 Ask My Notes</h2><p>Ask a question and ThinkForge answers from your own notes — like a personal knowledge assistant.</p></div>
        ${aiChip()}
        <div class="card">
          <label class="field"><span>Your question</span>
            <input id="q-input" placeholder="e.g. What did I plan for my project? / When is my exam?" />
          </label>
          <div class="btn-row"><button class="btn primary" id="q-run">🔍 Answer from my notes</button></div>
          <div id="q-out" class="output" style="margin-top:16px"></div>
        </div>
      </div>`;
    $("#q-input").addEventListener("keydown", e => { if (e.key === "Enter") $("#q-run").click(); });
    $("#q-run").addEventListener("click", async () => {
      const q = $("#q-input").value.trim();
      if (!q) return toast("Type a question 🔍");
      const out = $("#q-out");
      if (!state.notes.length) { out.innerHTML = `<div class="empty"><div class="big">📝</div><p>You have no notes yet. Add some in My Notes first.</p></div>`; return; }
      if (AI.connected()) {
        const corpus = state.notes.map(n => `### ${n.title || "Untitled"}\n${n.body || ""}`).join("\n\n---\n\n");
        const sys = "You are the user's personal knowledge assistant. Answer ONLY using the notes provided. If the answer isn't in the notes, say clearly that you couldn't find it in their notes. Be concise and quote relevant details. Never invent facts that aren't in the notes.";
        const user = `My notes:\n"""${corpus}"""\n\nQuestion: ${q}`;
        try { await aiInto(out, sys, user); } catch (e) { aiErr(out, e); }
        return;
      }
      think(out, () => {
        const r = Engine.askNotes(q, state.notes);
        if (!r.answer) { out.innerHTML = `<div class="qa-answer"><div class="empty"><div class="big">🤔</div><p>I couldn't find anything about that in your notes yet. Try adding more notes first.</p></div></div>`; return; }
        const hl = (txt) => esc(txt).replace(new RegExp(`\\b(${r.sources[0].qWords.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi"), "<mark>$1</mark>");
        out.innerHTML = `<div class="qa-answer">
          <h4 style="color:var(--primary-strong)">💬 Answer</h4>
          <p style="margin:6px 0 14px">${hl(r.answer)}</p>
          <div style="font-size:13px;color:var(--text-faint);font-weight:600;text-transform:uppercase;letter-spacing:.5px">From your notes</div>
          ${r.sources.map(s => `<div class="qa-source"><h4>📝 ${esc(s.title)}</h4><p>${hl(s.snippet)}</p></div>`).join("")}
        </div>`;
      });
    });
  };

  /* ---------- Reminders ---------- */
  Views.reminders = () => {
    const supported = "Notification" in window;
    const granted = supported && Notification.permission === "granted";
    const now = Date.now();
    const all = [...state.reminders].sort((a, b) => a.time - b.time);
    const isToday = ts => new Date(ts).toDateString() === new Date().toDateString();
    const overdue = all.filter(r => !r.fired && r.time <= now);
    const today = all.filter(r => !r.fired && r.time > now && isToday(r.time));
    const upcoming = all.filter(r => !r.fired && r.time > now && !isToday(r.time));
    const done = all.filter(r => r.fired).sort((a, b) => b.time - a.time);

    const item = r => `<div class="rem-item ${r.time <= now && !r.fired ? "overdue" : ""} ${r.fired ? "fired" : ""}">
      <span class="r-ico">${r.fired ? "✅" : (r.time <= now ? "⚠️" : "⏰")}</span>
      <div class="r-body"><h4>${esc(r.title)}</h4>
        <div class="when">${Rem.whenStr(r.time)}</div>
        <div class="r-src">${esc(r.source || "")}</div></div>
      <button class="btn sm ghost" data-remdel="${r.id}">🗑️</button></div>`;
    const group = (title, arr) => arr.length ? `<div class="rem-group"><h3>${title} (${arr.length})</h3>${arr.map(item).join("")}</div>` : "";

    const banner = !supported
      ? `<div class="rem-banner">⚠️ <div>This browser can't show pop-up notifications, but your reminders still appear here inside ThinkForge.</div></div>`
      : granted
        ? `<div class="rem-banner">✅ <div>Notifications are <strong>on</strong>. ThinkForge alerts you when a task is due — while the app is open in your browser.</div></div>`
        : `<div class="rem-banner">🔔 <div style="flex:1">Turn on notifications so ThinkForge can pop up an alert when a task is due.</div><button class="btn primary sm" id="rem-enable">Enable notifications</button></div>`;

    const total = overdue.length + today.length + upcoming.length + done.length;
    host.innerHTML = `<div class="wrap">
      <div class="page-head"><h2>⏰ Reminders</h2><p>Every task, study day and career step you create gets a reminder automatically. Edit times inside each tool, or remove any you don't need here.</p></div>
      ${banner}
      ${total === 0
        ? `<div class="empty"><div class="big">⏰</div><p>No reminders yet. Create a task list, study plan or career roadmap — reminders show up here automatically.</p></div>`
        : group("⚠️ Overdue", overdue) + group("📌 Today", today) + group("🗓️ Upcoming", upcoming) + group("✅ Done", done)}
    </div>`;

    $("#rem-enable")?.addEventListener("click", () => { Notification.requestPermission().then(() => Views.reminders()); });
    $$("[data-remdel]", host).forEach(b => b.addEventListener("click", () => { Rem.remove(b.dataset.remdel); Views.reminders(); }));
  };

  /* ============================================================
     ROUTER + helpers
     ============================================================ */
  const titles = { dashboard: "Dashboard", notes: "My Notes", qa: "Ask My Notes", reminders: "Reminders", writer: "AI Writer", summarizer: "Summarizer", study: "Study Planner", tasks: "Task Organizer", career: "Career Planner", systems: "System Builder" };
  function go(view) {
    if (!Views[view]) view = "dashboard";
    currentView = view;
    $$(".nav-item").forEach(n => n.classList.toggle("active", n.dataset.view === view));
    $("#crumbs").textContent = titles[view] || "ThinkForge";
    Views[view]();
    host.scrollTop = 0;
    syncAIBtn();
    $("#sidebar").classList.remove("open");
  }

  // very light markdown → html for writer output
  function mdLite(t) {
    return esc(t)
      .replace(/^# (.+)$/gm, "<h3>$1</h3>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/^- (.+)$/gm, "• $1");
  }

  function greetWord() {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  }

  /* ---------- global events ---------- */
  document.addEventListener("click", e => {
    const navItem = e.target.closest(".nav-item"); if (navItem) { go(navItem.dataset.view); return; }
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (action === "toggle-theme") {
      const b = document.body, dark = b.dataset.theme === "dark";
      b.dataset.theme = dark ? "light" : "dark";
      localStorage.setItem("thinkforge.theme", b.dataset.theme);
      e.target.closest("[data-action]").innerHTML = dark ? "🌙 <span>Dark mode</span>" : "☀️ <span>Light mode</span>";
    }
    if (action === "toggle-sidebar") $("#sidebar").classList.toggle("open");
    if (action === "open-ai") AIModal.open();
    if (action === "open-reminders") go("reminders");
    if (action === "quick-new") { go("notes"); setTimeout(() => $("#n-new")?.click(), 50); }
  });

  /* ---------- init ---------- */
  (function init() {
    const theme = localStorage.getItem("thinkforge.theme");
    if (theme) { document.body.dataset.theme = theme; if (theme === "dark") $(".theme-toggle").innerHTML = "☀️ <span>Light mode</span>"; }
    $("#greeting").textContent = greetWord() + " 👋";
    go("dashboard");
    Rem.start();
  })();
})();
