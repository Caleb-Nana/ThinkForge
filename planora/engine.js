/* ============================================================
   ThinkForge Engine — on-device "AI" for writing, summarizing,
   planning and roadmaps. No internet, no API key required.
   Everything runs locally so it works offline, on any device.
   ============================================================ */
const Engine = (() => {
  const STOP = new Set(("a an the of to in on at for and or but is are was were be been being this that these those " +
    "it its as by with from into about over under again then once here there all any both each few more most other " +
    "some such no nor not only own same so than too very can will just should now i you he she they we me my your our " +
    "their his her them us do does did has have had which who whom what when where why how").split(" "));

  /* ---------- text utilities ---------- */
  const sentences = (t) => (t.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || []).map(s => s.trim()).filter(Boolean);
  const words = (t) => (t.toLowerCase().match(/[a-z0-9']+/g) || []);
  const titleCase = (s) => s.replace(/\b\w/g, c => c.toUpperCase());
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  /* ---------- SUMMARIZER (extractive frequency model) ---------- */
  function summarize(text, ratio = 0.3) {
    const sents = sentences(text);
    if (sents.length <= 2) return text.trim();
    const freq = {};
    words(text).forEach(w => { if (!STOP.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1; });
    const max = Math.max(1, ...Object.values(freq));
    const scored = sents.map((s, i) => {
      const ws = words(s).filter(w => !STOP.has(w));
      let score = ws.reduce((a, w) => a + (freq[w] || 0) / max, 0) / (ws.length || 1);
      if (i === 0) score *= 1.35;                 // intros matter
      if (/\b(therefore|in conclusion|overall|importantly|key|must|should)\b/i.test(s)) score *= 1.2;
      return { s, i, score };
    });
    const keep = clamp(Math.round(sents.length * ratio), 1, sents.length);
    return scored.sort((a, b) => b.score - a.score).slice(0, keep)
      .sort((a, b) => a.i - b.i).map(x => x.s).join(" ");
  }

  function keyPoints(text, n = 5) {
    const sents = sentences(text);
    const freq = {};
    words(text).forEach(w => { if (!STOP.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1; });
    const scored = sents.map((s, i) => ({
      s: s.replace(/^[\s\-•]+/, ""), i,
      score: words(s).filter(w => !STOP.has(w)).reduce((a, w) => a + (freq[w] || 0), 0)
    }));
    return scored.sort((a, b) => b.score - a.score).slice(0, clamp(n, 1, sents.length))
      .sort((a, b) => a.i - b.i).map(x => x.s);
  }

  function structuredSummary(text) {
    const kp = keyPoints(text, 6);
    const tldr = summarize(text, 0.2);
    const topics = topKeywords(text, 6);
    return { tldr, keyPoints: kp, topics, wordCount: words(text).length };
  }

  function topKeywords(text, n = 6) {
    const freq = {};
    words(text).forEach(w => { if (!STOP.has(w) && w.length > 3) freq[w] = (freq[w] || 0) + 1; });
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => titleCase(x[0]));
  }

  /* ---------- WRITER ---------- */
  const SYNS = {
    good: "excellent", important: "crucial", big: "significant", show: "demonstrate",
    use: "utilise", help: "support", make: "create", get: "obtain", a_lot: "considerably",
    think: "believe", problem: "challenge", because: "owing to the fact that", but: "however",
    so: "therefore", also: "in addition", really: "genuinely", very: "remarkably"
  };

  function rewrite(text, tone) {
    let out = text.trim();
    if (tone === "formal") {
      out = out.replace(/\bdon't\b/gi, "do not").replace(/\bcan't\b/gi, "cannot")
        .replace(/\bI'm\b/gi, "I am").replace(/\bit's\b/gi, "it is").replace(/\bwon't\b/gi, "will not");
      Object.entries(SYNS).forEach(([k, v]) => out = out.replace(new RegExp(`\\b${k}\\b`, "gi"), v));
    } else if (tone === "simple") {
      out = out.replace(/\butili[sz]e\b/gi, "use").replace(/\bcommence\b/gi, "start")
        .replace(/\bterminate\b/gi, "end").replace(/\bsubsequently\b/gi, "then")
        .replace(/\bdemonstrate\b/gi, "show").replace(/\bhowever\b/gi, "but")
        .replace(/\btherefore\b/gi, "so");
      out = sentences(out).map(s => s.length > 140 ? s.replace(/,\s+(which|and)\b/i, ". It ") : s).join(" ");
    } else if (tone === "friendly") {
      out = "Hey! " + out.replace(/\btherefore\b/gi, "so").replace(/\bhowever\b/gi, "but");
      if (!/[😊👍🙂]$/.test(out)) out += " 😊";
    } else if (tone === "confident") {
      out = out.replace(/\bI think\b/gi, "I'm certain").replace(/\bmaybe\b/gi, "definitely")
        .replace(/\bmight\b/gi, "will").replace(/\bI guess\b/gi, "I know");
    }
    return out;
  }

  function expand(text) {
    const sents = sentences(text);
    return sents.map(s => {
      const kw = topKeywords(s, 1)[0] || "this topic";
      return s + ` In practice, this means ${kw.toLowerCase()} plays a central role, and understanding it helps you apply the idea to real situations in your studies, work and daily life.`;
    }).join(" ");
  }

  function shorten(text) { return summarize(text, 0.45); }

  function fixGrammar(text) {
    let out = text
      .replace(/\s+([,.!?;:])/g, "$1")            // space before punctuation
      .replace(/([,.!?;:])(?=[^\s])/g, "$1 ")     // missing space after
      .replace(/\bi\b/g, "I")                       // lone i
      .replace(/\s{2,}/g, " ")
      .replace(/\bteh\b/gi, "the").replace(/reciev/gi, "receiv")
      .replace(/\bdefinately\b/gi, "definitely").replace(/\balot\b/gi, "a lot")
      .replace(/\bwich\b/gi, "which").replace(/\bbcoz\b/gi, "because");
    out = out.replace(/(^|[.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase()); // capitalise sentences
    out = out.trim();
    if (out && !/[.!?]$/.test(out)) out += ".";
    return out;
  }

  function continueText(text) {
    const topic = topKeywords(text, 2).join(" and ") || "this";
    const add = [
      `Building on this, it is worth considering how ${topic.toLowerCase()} connects to your own goals.`,
      `A practical next step is to break the idea down and apply it one piece at a time.`,
      `With consistent effort, the results become clear and easier to sustain over time.`
    ];
    return text.trim() + " " + add.join(" ");
  }

  // Direct, conversational answer (offline fallback for the "ask anything" mode).
  // Real intelligence comes from a connected model; this gives a clean, non-essay reply.
  function answer(question) {
    const text = (question || "").trim();
    const topic = text
      .replace(/^(what is|what are|what's|who is|who are|why is|why are|why do|why does|why|how do i|how do you|how to|how can i|how can you|how|the importance of|importance of|tell me about|tell me|explain|describe|benefits of|advantages of|should i|can you|could you|give me|what about|when|where)\s+/i, "")
      .replace(/[?.!]+$/g, "").trim() || "this";
    const T = titleCase(topic);
    if (/^(how to|how do i|how do you|how can i|how can you|how)\b/i.test(text)) {
      return `Here's a clear, practical way to approach **${topic}**:\n\n` +
        `1. **Get clear on the goal.** Define exactly what success looks like for ${topic}.\n` +
        `2. **Break it down.** Split it into small, specific steps you can actually start.\n` +
        `3. **Start small today.** Take the first step now — momentum matters more than perfection.\n` +
        `4. **Stay consistent.** Repeating a little each day beats occasional bursts of effort.\n` +
        `5. **Review and adjust.** Check what's working each week and refine your approach.\n\n` +
        `Keep it tied to your own situation and you'll see real progress.`;
    }
    if (/(importance|matters|why|benefit|advantage|value of)/i.test(text)) {
      return `**${T}** matters more than most people realise. A few key reasons:\n\n` +
        `• **It improves your day-to-day.** ${T} has a direct, positive effect on how you feel, think and perform each day.\n` +
        `• **The benefits compound.** Small, consistent effort pays off more and more over time.\n` +
        `• **It lifts everything else.** Progress here tends to strengthen your health, focus, confidence and relationships.\n` +
        `• **It's within your control.** You don't need perfect conditions — steady effort is enough.\n\n` +
        `Bottom line: making ${topic} a priority is one of the higher-leverage things you can do for yourself.`;
    }
    if (/^(what is|what are|what's|define|explain|describe|who is|who are)\b/i.test(text)) {
      return `**${T}** — in plain terms:\n\n${T} refers to ${topic} and the core ideas and practices around it. It's worth understanding because grasping the fundamentals helps you make better decisions and apply it well in real life. Start with the main principles, then practise applying them to real situations — that's where it clicks.`;
    }
    return `Here's a direct take on **${topic}**:\n\n${T} is worth understanding clearly. The most useful approach is to focus on the essentials first, apply them consistently, and adjust as you learn. Keep it practical and connected to your own goals, and you'll get genuine value from it.\n\n*Connect Claude or ChatGPT in AI settings for a deeper, fully intelligent answer.*`;
  }

  function generate(kind, topic) {
    topic = (topic || "your topic").trim();
    const T = titleCase(topic);
    if (kind === "essay") {
      return `# ${T}\n\n` +
`**Introduction**\n${T} is a subject of growing importance for students and professionals today. This essay explores what it means, why it matters, and how it shapes our daily lives and future opportunities.\n\n` +
`**Body**\nFirst, ${topic} affects how we learn, work and plan. Understanding it gives us an advantage when making decisions. Second, it carries real benefits: it builds skills, opens doors and strengthens our communities. Of course, there are challenges to overcome, such as limited resources and access — but with the right mindset these can be managed.\n\n` +
`**Conclusion**\nIn conclusion, ${topic} deserves our attention and effort. By engaging with it seriously, anyone can turn knowledge into opportunity and make a meaningful impact.`;
    }
    if (kind === "email") {
      return `Subject: Regarding ${T}\n\nDear Sir/Madam,\n\nI hope this message finds you well. I am writing to you concerning ${topic}. I would be most grateful if you could kindly consider the points below and advise on the way forward.\n\nI look forward to your response and thank you in advance for your time and assistance.\n\nYours faithfully,\n[Your Name]`;
    }
    if (kind === "post") {
      return `🚀 Let's talk about ${topic}!\n\nHere's why it matters 👇\n\n✅ It opens new opportunities\n✅ It builds skills that last\n✅ It helps us grow together\n\nWhat's your take on ${topic}? Drop a comment 💬\n\n#ThinkForge #Growth #Productivity #Goals`;
    }
    if (kind === "ideas") {
      const angles = ["a beginner's guide", "common mistakes to avoid", "a 7-day challenge", "real-world examples",
        "tools that make it easier", "myths vs facts", "how to start with zero budget", "success stories", "a step-by-step roadmap", "frequently asked questions"];
      return `💡 10 ideas about ${T}:\n\n` + angles.map((a, i) => `${i + 1}. ${titleCase(a)} for ${topic}`).join("\n");
    }
    return topic;
  }

  /* ---------- STUDY PLANNER ---------- */
  function studyPlan({ subjects, days, hoursPerDay, exam }) {
    const subs = subjects.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    if (!subs.length) subs.push("General Revision");
    days = clamp(parseInt(days) || 7, 1, 60);
    hoursPerDay = clamp(parseFloat(hoursPerDay) || 3, 1, 14);
    const blocks = Math.max(2, Math.round(hoursPerDay / 1.5));
    const plan = [];
    let cursor = 0;
    for (let d = 1; d <= days; d++) {
      const isRevisionDay = (d % 4 === 0) || d === days;
      const items = [];
      let clock = 16 * 60; // start 4:00 PM (after school) by default
      const lunch = false;
      for (let b = 0; b < blocks; b++) {
        const start = fmtTime(clock);
        clock += 75;
        const end = fmtTime(clock);
        clock += 15; // short break
        let label;
        if (isRevisionDay) {
          label = b === 0 ? `🔁 Review all topics from this week` :
                  b === blocks - 1 ? `📝 Practice past questions (timed)` :
                  `🔁 Revise ${subs[(d + b) % subs.length]} — weak areas`;
        } else {
          const subject = subs[cursor % subs.length]; cursor++;
          label = b === blocks - 1 ? `✍️ ${subject}: solve exercises & summarise` :
                                     `📖 ${subject}: study new topic + take notes`;
        }
        items.push({ time: `${start}–${end}`, label });
      }
      items.push({ time: "🌙 Before bed", label: "Quick 10-min recap of today + flashcards" });
      plan.push({ day: d, title: isRevisionDay ? "Revision & Practice Day" : "Study Day", items });
    }
    const tips = [
      "Study in 75-minute blocks with short breaks — your brain remembers more.",
      "Teach a topic to a friend; if you can explain it, you know it.",
      "Do past exam questions under timed conditions.",
      "Sleep 7+ hours before the exam — cramming all night lowers your score.",
      "Keep your phone in another room during study blocks."
    ];
    return { exam: exam || "your exams", days, hoursPerDay, subjects: subs, plan, tips };
  }
  function fmtTime(mins) {
    let h = Math.floor(mins / 60) % 24, m = mins % 60;
    const ap = h >= 12 ? "PM" : "AM"; let hh = h % 12; if (hh === 0) hh = 12;
    return `${hh}:${String(m).padStart(2, "0")} ${ap}`;
  }

  /* ---------- TASK / GOAL BREAKDOWN ---------- */
  function breakGoal(goal) {
    const g = goal.trim();
    const low = g.toLowerCase();
    let tasks;
    if (/exam|study|test|revis/.test(low)) {
      tasks = ["List every subject and topic to cover", "Gather notes, textbooks and past questions",
        "Build a day-by-day study timetable", "Study the hardest topics first", "Do timed past-question practice",
        "Make summary sheets / flashcards", "Review weak areas", "Rest well before the exam"];
    } else if (/business|sell|shop|market|money|hustle/.test(low)) {
      tasks = ["Define exactly what you will sell or offer", "Research your customers and competitors",
        "Set a simple budget and price", "Source products or build the service", "Create a brand name & social pages",
        "Tell 20 people and get first sales", "Track income and expenses", "Reinvest and improve weekly"];
    } else if (/learn|skill|code|design|tutorial|course/.test(low)) {
      tasks = ["Pick one clear skill and a final goal", "Find 1–2 trusted free resources", "Schedule daily practice time",
        "Learn the basics with small exercises", "Build a tiny real project", "Get feedback from someone better",
        "Improve and build a bigger project", "Add it to your CV / portfolio"];
    } else {
      tasks = ["Write down the clear end goal", "Break it into 3 major milestones", "List the first 3 actions you can take today",
        "Set deadlines for each milestone", "Identify what you need (people, tools, money)", "Do the first action now",
        "Review progress every week", "Adjust the plan and keep going"];
    }
    return tasks.map((t, i) => ({ id: "t" + Date.now() + i, text: t, done: false }));
  }

  /* ---------- CAREER ROADMAPS ----------
     Each step: { tl, h, p, li:[skills/actions], courses:[{name, platform, by, free}] }
     Courses name REAL, well-known resources and exactly where to find them. */
  const ROADMAPS = {
    "software developer": {
      label: "Software Developer 💻",
      overview: "Software developers build the apps, websites and systems people use every day. It's one of the most in-demand, well-paid and remote-friendly careers — and you can break in with skills and a project portfolio, no degree required.",
      steps: [
        { tl: "Month 1–2", h: "Master programming fundamentals", p: "Before any framework, learn how code thinks — variables, logic, loops, functions and problem-solving. Pick ONE language (JavaScript or Python) and stick with it. Also learn Git & GitHub early.",
          li: ["HTML, CSS & JavaScript syntax", "Variables, loops, functions, arrays & objects", "Git & GitHub basics", "Daily small coding exercises"],
          courses: [
            { name: "Responsive Web Design + JavaScript Algorithms (full certification)", platform: "freeCodeCamp", by: "freecodecamp.org — 100% free", free: true },
            { name: "CS50x: Introduction to Computer Science", platform: "edX", by: "Harvard University — free to audit", free: true },
            { name: "The Odin Project — Foundations", platform: "Web", by: "theodinproject.com — free", free: true },
            { name: "‘JavaScript Full Course’ & ‘Python for Beginners’", platform: "YouTube", by: "freeCodeCamp.org & Programming with Mosh", free: true }
          ] },
        { tl: "Month 3–4", h: "Choose a path & a framework", p: "Pick a direction — Front-end (interfaces), Back-end (servers & databases) or Mobile — and learn its main tool. Front-end with React is the most beginner-friendly route into a first job.",
          li: ["Front-end: React + Tailwind CSS", "Back-end: Node.js, Express & SQL/MongoDB", "Mobile: Flutter or React Native", "Build a small feature every day"],
          courses: [
            { name: "Meta Front-End Developer Professional Certificate", platform: "Coursera", by: "Meta — financial aid available", free: false },
            { name: "The Web Developer Bootcamp 2024", platform: "Udemy", by: "Colt Steele — frequently on sale", free: false },
            { name: "Learn React (official interactive docs)", platform: "Web", by: "react.dev — free", free: true },
            { name: "React & Node crash courses", platform: "YouTube", by: "Traversy Media & The Net Ninja", free: true }
          ] },
        { tl: "Month 5–6", h: "Build real portfolio projects", p: "Employers care about what you can build, not certificates. Ship 3–4 real projects that solve actual problems, write clean READMEs and deploy them live.",
          li: ["Build a full-stack app + 2–3 smaller apps", "Push everything to GitHub", "Deploy free on Vercel or Netlify", "Solve LeetCode/HackerRank weekly"],
          courses: [
            { name: "Frontend Mentor — real project challenges", platform: "Web", by: "frontendmentor.io — free briefs & designs", free: true },
            { name: "JavaScript30 — 30 projects in 30 days", platform: "Web", by: "Wes Bos — free", free: true },
            { name: "Full-stack project build-alongs", platform: "YouTube", by: "JavaScript Mastery & freeCodeCamp", free: true }
          ] },
        { tl: "Month 7–9", h: "Gain experience & reputation", p: "Turn skills into proof and income. Freelance, contribute to open source, and get visible in developer communities.",
          li: ["Small freelance gigs (Upwork, Fiverr, local clients)", "Contribute to open source on GitHub", "Join Discords, dev X/Twitter & local meetups", "Write what you learn on Dev.to / LinkedIn"],
          courses: [
            { name: "How to contribute to open source", platform: "Web", by: "opensource.guide & freecodecamp.org/news — free", free: true },
            { name: "‘Fireship’, ‘CS Dojo’, ‘ForrestKnight’", platform: "YouTube", by: "Career & tech-trend advice", free: true }
          ] },
        { tl: "Month 10–12", h: "Land the job or clients", p: "Package yourself professionally and apply consistently. Interviewing is a skill you can practise and improve.",
          li: ["Focused CV + strong LinkedIn & GitHub", "Prepare technical & behavioural interviews", "Practise coding interviews regularly", "Apply to 5–10 roles weekly (remote & local)"],
          courses: [
            { name: "Tech Interview Handbook", platform: "Web", by: "techinterviewhandbook.org — free", free: true },
            { name: "Meta Coding Interview Preparation", platform: "Coursera", by: "Meta — financial aid available", free: false }
          ] }
      ]
    },
    "ui/ux designer": {
      label: "UI/UX Designer 🎨",
      overview: "UI/UX designers shape how apps and websites look and feel — making them beautiful, intuitive and enjoyable. It blends creativity, psychology and problem-solving, and demand is high across tech and startups.",
      steps: [
        { tl: "Month 1", h: "Learn core design principles", p: "Great design follows rules. Learn the foundations — colour, typography, spacing, contrast and visual hierarchy — and train your eye by studying products you love.",
          li: ["Colour theory, typography & layout", "Spacing, alignment & visual hierarchy", "Deconstruct apps you admire"],
          courses: [
            { name: "Google UX Design Professional Certificate", platform: "Coursera", by: "Google — beginner-friendly, financial aid available", free: false },
            { name: "Refactoring UI", platform: "Book", by: "Adam Wathan & Steve Schoger", free: false },
            { name: "Laws of UX", platform: "Web", by: "lawsofux.com — free", free: true }
          ] },
        { tl: "Month 2", h: "Master Figma", p: "Figma is the free, industry-standard design tool. Learn it deeply — components, auto-layout and prototyping — by recreating real app screens.",
          li: ["Frames, components & auto-layout", "Build interactive prototypes", "Recreate 5 popular app screens"],
          courses: [
            { name: "Figma for Beginners (official series)", platform: "YouTube", by: "Figma channel — free", free: true },
            { name: "UI design tutorials", platform: "YouTube", by: "‘AJ&Smart’, ‘DesignCourse’, ‘Flux Academy’", free: true },
            { name: "Figma Learn", platform: "Web", by: "help.figma.com — free", free: true }
          ] },
        { tl: "Month 3–4", h: "Learn UX thinking & research", p: "Design is solving problems, not decoration. Learn the UX process — research, user flows, wireframes and usability testing.",
          li: ["User research, personas & journey maps", "Wireframing & information architecture", "Usability testing & iteration"],
          courses: [
            { name: "Interaction Design Specialization", platform: "Coursera", by: "UC San Diego — financial aid available", free: false },
            { name: "UX articles & research methods", platform: "Web", by: "Nielsen Norman Group (nngroup.com) — free", free: true }
          ] },
        { tl: "Month 5–6", h: "Build a standout portfolio", p: "3 strong case studies that show your thinking — not just final screens — are what get you hired.",
          li: ["Design one full app end-to-end", "Write up your process as case studies", "Publish on Behance, Dribbble & a personal site"],
          courses: [
            { name: "UX portfolio & case-study guides", platform: "YouTube", by: "‘Femke (Design Domain)’, ‘CharliMarieTV’", free: true }
          ] },
        { tl: "Month 7+", h: "Get hired or freelance", p: "Apply, network and get feedback from people ahead of you.",
          li: ["Apply for junior UI/UX roles", "Freelance for startups & local businesses", "Network with designers on LinkedIn & X"],
          courses: [
            { name: "ADPList — free 1:1 mentorship with senior designers", platform: "Web", by: "adplist.org — free", free: true }
          ] }
      ]
    },
    "data analyst": {
      label: "Data Analyst 📊",
      overview: "Data analysts turn raw data into insights that drive decisions. It's a fast-growing, well-paid field you can enter without a tech degree, using mostly free tools.",
      steps: [
        { tl: "Month 1", h: "Master spreadsheets", p: "Every analyst starts with Excel or Google Sheets. Learn to clean, summarise and chart data confidently.",
          li: ["Formulas, functions & pivot tables", "Cleaning & sorting messy data", "Charts & simple dashboards"],
          courses: [
            { name: "Google Data Analytics Professional Certificate", platform: "Coursera", by: "Google — the best beginner start, financial aid available", free: false },
            { name: "Excel & Google Sheets full courses", platform: "YouTube", by: "‘ExcelIsFun’ & ‘Leila Gharani’", free: true }
          ] },
        { tl: "Month 2–3", h: "Learn SQL", p: "SQL is the #1 analyst skill — it's how you pull and join data from databases.",
          li: ["SELECT, WHERE, JOIN, GROUP BY", "Aggregations & subqueries", "Practise on real datasets"],
          courses: [
            { name: "SQLBolt & Mode SQL Tutorial", platform: "Web", by: "sqlbolt.com / mode.com — free, interactive", free: true },
            { name: "Intro to SQL & Advanced SQL", platform: "Kaggle", by: "kaggle.com/learn — free micro-courses", free: true },
            { name: "Full SQL course (4 hrs)", platform: "YouTube", by: "freeCodeCamp.org", free: true }
          ] },
        { tl: "Month 4–5", h: "Data visualisation (Power BI / Tableau)", p: "Turn numbers into clear, honest stories with interactive dashboards.",
          li: ["Build interactive dashboards", "Tell a story with data", "Design charts that don't mislead"],
          courses: [
            { name: "Power BI official learning path", platform: "Microsoft Learn", by: "learn.microsoft.com — free", free: true },
            { name: "Tableau Public training", platform: "Web", by: "public.tableau.com — free tool + tutorials", free: true },
            { name: "Data Analyst Bootcamp", platform: "YouTube", by: "‘Alex The Analyst’ — full free roadmap", free: true }
          ] },
        { tl: "Month 6–7", h: "Add Python for data", p: "Python lets you analyse and automate at scale beyond spreadsheets.",
          li: ["Pandas for data analysis", "Matplotlib / Seaborn for charts", "Automate repetitive analysis"],
          courses: [
            { name: "Python for Everybody Specialization", platform: "Coursera", by: "Dr. Chuck, University of Michigan — financial aid available", free: false },
            { name: "Python & Pandas", platform: "Kaggle", by: "kaggle.com/learn — free", free: true }
          ] },
        { tl: "Month 8+", h: "Portfolio & job hunt", p: "Prove your skills with real projects and apply.",
          li: ["3 real analysis projects", "Write up insights clearly", "Share on GitHub/Kaggle & apply"],
          courses: [
            { name: "Data portfolio & job-search tips", platform: "YouTube", by: "‘Luke Barousse’ — free", free: true }
          ] }
      ]
    },
    "digital marketer": {
      label: "Digital Marketer 📱",
      overview: "Digital marketers grow brands online through content, social media, ads, email and SEO. You can start with free industry certifications and land clients or remote roles quickly.",
      steps: [
        { tl: "Month 1", h: "Foundations of digital marketing", p: "Understand how online attention works — funnels, audiences, platforms and SEO basics.",
          li: ["How platforms & algorithms work", "Marketing funnels & audiences", "SEO fundamentals"],
          courses: [
            { name: "Fundamentals of Digital Marketing (free certificate)", platform: "Google", by: "Google Digital Garage — free", free: true },
            { name: "Google Digital Marketing & E-commerce Certificate", platform: "Coursera", by: "Google — financial aid available", free: false }
          ] },
        { tl: "Month 2", h: "Content & copywriting", p: "Words and visuals that stop the scroll and sell. Master short-form video too.",
          li: ["Write scroll-stopping hooks & captions", "Design visuals in Canva", "Short-form video (Reels / TikTok / Shorts)"],
          courses: [
            { name: "Content Marketing & Social Media (free certs)", platform: "HubSpot Academy", by: "academy.hubspot.com — free", free: true },
            { name: "Canva Design School", platform: "Canva", by: "canva.com/learn — free", free: true },
            { name: "Marketing strategy", platform: "YouTube", by: "‘Adam Erhart’ & ‘Neil Patel’", free: true }
          ] },
        { tl: "Month 3", h: "Paid ads & analytics", p: "Spend smart and measure everything. Ads skills are what clients pay most for.",
          li: ["Meta (Facebook/Instagram) Ads", "Google Ads basics", "Track ROI & run A/B tests"],
          courses: [
            { name: "Meta Blueprint (free ads training)", platform: "Meta", by: "facebook.com/business/learn — free", free: true },
            { name: "Google Ads & Analytics certifications", platform: "Google Skillshop", by: "skillshop.exceedlms.com — free", free: true }
          ] },
        { tl: "Month 4+", h: "Get clients & specialise", p: "Build proof, then pick a specialism (SEO, ads, social or email) and pitch.",
          li: ["Run a sample campaign for a real/mock brand", "Pitch local businesses & startups", "Specialise to charge more"],
          courses: [
            { name: "Inbound & Email Marketing certifications", platform: "HubSpot Academy", by: "academy.hubspot.com — free", free: true }
          ] }
      ]
    },
    "entrepreneur": {
      label: "Entrepreneur / Business Owner 💼",
      overview: "Entrepreneurs spot problems and build products or services that solve them. You don't need much money to start — you need a real problem, a simple offer and customers.",
      steps: [
        { tl: "Week 1–2", h: "Find a real problem", p: "Good businesses solve real pains people already pay to fix. Validate before you build.",
          li: ["List problems people complain about", "Pick one you can realistically solve", "Interview 10 potential customers"],
          courses: [
            { name: "Startup School (self-paced)", platform: "Y Combinator", by: "startupschool.org — free", free: true },
            { name: "How to Start a Startup (lecture series)", platform: "YouTube", by: "Y Combinator — free", free: true }
          ] },
        { tl: "Week 3–4", h: "Build a simple offer (MVP)", p: "Start small and cheap. Get one clear offer in front of real people fast.",
          li: ["Define your product/service clearly", "Set a fair price", "Create a brand name, logo & socials"],
          courses: [
            { name: "The Lean Startup", platform: "Book", by: "Eric Ries", free: false },
            { name: "Entrepreneurship Specialization", platform: "Coursera", by: "Wharton, Univ. of Pennsylvania — financial aid available", free: false }
          ] },
        { tl: "Month 2", h: "Get your first sales", p: "Sales prove the idea works. Start with your network, then widen.",
          li: ["Sell to your network first", "Use WhatsApp, Instagram & TikTok", "Collect feedback & improve fast"],
          courses: [
            { name: "Building & selling for solopreneurs", platform: "YouTube", by: "‘Ali Abdaal’ & ‘GaryVee’", free: true }
          ] },
        { tl: "Month 3–4", h: "Set up systems", p: "Track money and operations so the business can run and grow.",
          li: ["Record income & expenses", "Open a business/payment account", "Build repeat customers & referrals"],
          courses: [
            { name: "Sales & CRM (free courses)", platform: "HubSpot Academy", by: "academy.hubspot.com — free", free: true }
          ] },
        { tl: "Month 5+", h: "Grow steadily", p: "Reinvest wisely, delegate, and explore funding when ready.",
          li: ["Reinvest profit; don't overspend", "Hire help & delegate", "Explore funding & partnerships"],
          courses: [
            { name: "Financial Markets / Business foundations", platform: "Coursera", by: "Yale & others — financial aid available", free: false }
          ] }
      ]
    },
    "graphic designer": {
      label: "Graphic Designer 🖌️",
      overview: "Graphic designers create logos, branding, social media visuals, posters and marketing material. It's a flexible, creative career with strong freelance demand worldwide.",
      steps: [
        { tl: "Month 1", h: "Design principles & theory", p: "Learn the visual fundamentals — colour, typography, composition, contrast and balance.",
          li: ["Colour theory & typography", "Composition & visual hierarchy", "Train your eye on great design"],
          courses: [
            { name: "Graphic Design Specialization", platform: "Coursera", by: "CalArts — financial aid available", free: false },
            { name: "Canva Design School", platform: "Canva", by: "canva.com/learn — free", free: true },
            { name: "Graphic design basics", platform: "Web", by: "GCFGlobal (edu.gcfglobal.org) — free", free: true }
          ] },
        { tl: "Month 2–3", h: "Master your tools", p: "Learn an industry tool (Adobe Photoshop & Illustrator) or powerful free alternatives.",
          li: ["Adobe Illustrator (vectors/logos) & Photoshop", "Free options: Canva, Photopea, GIMP", "Recreate designs to practise"],
          courses: [
            { name: "Photoshop & Illustrator tutorials", platform: "YouTube", by: "‘PiXimperfect’ & ‘Satori Graphics’", free: true },
            { name: "Adobe official tutorials", platform: "Web", by: "helpx.adobe.com — free", free: true }
          ] },
        { tl: "Month 4", h: "Branding & logo design", p: "Logos and brand identity are the best-paid graphic design work.",
          li: ["Logo design process", "Build brand style guides", "Mockups & presentation"],
          courses: [
            { name: "Branding & logo design", platform: "YouTube", by: "‘The Futur’ & ‘Will Paterson’ — free", free: true }
          ] },
        { tl: "Month 5", h: "Build a portfolio", p: "Show 6–10 polished pieces across logos, social and print.",
          li: ["Design real & self-initiated projects", "Publish on Behance & Dribbble", "Create an Instagram design page"],
          courses: [
            { name: "Behance — publish & get discovered", platform: "Web", by: "behance.net — free", free: true }
          ] },
        { tl: "Month 6+", h: "Freelance & get clients", p: "Turn skills into income through freelance platforms and local businesses.",
          li: ["Set up Fiverr / Upwork profiles", "Pitch local shops, churches & brands", "Raise rates as your portfolio grows"],
          courses: [
            { name: "Freelance design business tips", platform: "YouTube", by: "‘The Futur’ — free", free: true }
          ] }
      ]
    },
    "cybersecurity analyst": {
      label: "Cybersecurity Analyst 🔐",
      overview: "Cybersecurity analysts protect organisations from hackers and data breaches. It's one of the fastest-growing, highest-paid tech fields, with a worldwide skills shortage.",
      steps: [
        { tl: "Month 1–2", h: "IT & networking fundamentals", p: "Security sits on top of IT. Learn how computers and networks actually work first.",
          li: ["How networks, IP, DNS & ports work", "Operating systems (Windows & Linux)", "The CIA triad & basic security concepts"],
          courses: [
            { name: "Google IT Support Professional Certificate", platform: "Coursera", by: "Google — financial aid available", free: false },
            { name: "CompTIA Network+ full course", platform: "YouTube", by: "‘Professor Messer’ — free", free: true }
          ] },
        { tl: "Month 3–4", h: "Security fundamentals", p: "Learn core security concepts and aim for the entry-level Security+ knowledge.",
          li: ["Threats, attacks & vulnerabilities", "Encryption & access control", "Security tools & monitoring"],
          courses: [
            { name: "Google Cybersecurity Professional Certificate", platform: "Coursera", by: "Google — financial aid available", free: false },
            { name: "CompTIA Security+ (SY0-701) full course", platform: "YouTube", by: "‘Professor Messer’ — free", free: true }
          ] },
        { tl: "Month 5–6", h: "Hands-on practical labs", p: "Employers want proof you can actually do it. Practise on guided, legal hacking labs.",
          li: ["Complete guided security rooms", "Build a small home lab", "Learn basic scripting (Python/Bash)"],
          courses: [
            { name: "TryHackMe — beginner learning paths", platform: "Web", by: "tryhackme.com — free + paid tiers", free: true },
            { name: "Hack The Box Academy", platform: "Web", by: "hackthebox.com — free + paid", free: true },
            { name: "Practical Ethical Hacking", platform: "TCM Security", by: "academy.tcm-sec.com — affordable paid", free: false }
          ] },
        { tl: "Month 7–9", h: "Specialise & certify", p: "Pick a track (defensive ‘blue team’ or offensive ‘red team’) and earn a recognised cert.",
          li: ["Choose blue team (SOC) or red team (pentest)", "Target a cert: Security+, then CySA+/CEH", "Learn SIEM tools (e.g. Splunk)"],
          courses: [
            { name: "CompTIA Security+ certification", platform: "CompTIA", by: "comptia.org — paid exam", free: false },
            { name: "Blue Team Level 1 / SOC analyst paths", platform: "Web", by: "TryHackMe SOC Level 1 — paid", free: false }
          ] },
        { tl: "Month 10+", h: "Get hired", p: "Document your labs, build a presence and apply for entry roles like SOC Analyst.",
          li: ["Write up labs on GitHub/blog", "Earn TryHackMe/HTB badges", "Apply for SOC Analyst & IT security roles"],
          courses: [
            { name: "Cybersecurity career advice", platform: "YouTube", by: "‘John Hammond’ & ‘NetworkChuck’ — free", free: true }
          ] }
      ]
    },
    "product manager": {
      label: "Product Manager 📦",
      overview: "Product managers decide what to build and why — sitting between users, business and engineering. It's a high-impact, well-paid role that values communication and judgement over coding.",
      steps: [
        { tl: "Month 1", h: "Understand the PM role", p: "Learn what product managers actually do and the language of product.",
          li: ["Product lifecycle & PM responsibilities", "Working with engineering & design", "Read foundational product writing"],
          courses: [
            { name: "Google Project Management Certificate", platform: "Coursera", by: "Google — financial aid available", free: false },
            { name: "Inspired & Empowered", platform: "Book", by: "Marty Cagan", free: false },
            { name: "Lenny's Newsletter & Podcast", platform: "Web", by: "lennysnewsletter.com — free articles", free: true }
          ] },
        { tl: "Month 2", h: "User & market research", p: "Great PMs deeply understand users and the market.",
          li: ["User interviews & problem discovery", "Market & competitor analysis", "Defining the problem to solve"],
          courses: [
            { name: "Digital Product Management Specialization", platform: "Coursera", by: "University of Virginia — financial aid available", free: false }
          ] },
        { tl: "Month 3", h: "Roadmaps, prioritisation & metrics", p: "Decide what matters most and measure success.",
          li: ["Prioritisation frameworks (RICE, MoSCoW)", "Build a product roadmap", "Define & track KPIs / North Star metric"],
          courses: [
            { name: "Product management fundamentals", platform: "YouTube", by: "‘Lenny Rachitsky’ & ‘ProductHQ’ — free", free: true }
          ] },
        { tl: "Month 4", h: "Tools & delivery", p: "Learn Agile and the everyday PM toolkit.",
          li: ["Agile & Scrum basics", "Jira / Trello / Notion", "Read & sketch in Figma"],
          courses: [
            { name: "Agile with Atlassian Jira", platform: "Coursera", by: "Atlassian — financial aid available", free: false }
          ] },
        { tl: "Month 5+", h: "Build proof & apply", p: "Show product thinking through case studies and side projects.",
          li: ["Write product teardowns & case studies", "Launch a small side project", "Apply for Associate PM (APM) roles"],
          courses: [
            { name: "PM interview prep (Exponent, free content)", platform: "YouTube", by: "‘Exponent’ — free", free: true }
          ] }
      ]
    },
    "content creator": {
      label: "Content Creator / Video Editor 🎬",
      overview: "Content creators and video editors build audiences on YouTube, TikTok and Instagram — turning storytelling and editing into income through ads, sponsorships and freelance work.",
      steps: [
        { tl: "Month 1", h: "Pick a niche & platform", p: "Choose a clear topic and main platform. Focus beats spreading thin.",
          li: ["Pick a niche you can post about for a year", "Choose YouTube, TikTok or Instagram", "Study top creators in your niche"],
          courses: [
            { name: "Content creation & growth", platform: "YouTube", by: "‘Think Media’ — free", free: true }
          ] },
        { tl: "Month 2", h: "Filming & storytelling", p: "You can start with just a phone. Hooks and story matter more than gear.",
          li: ["Strong hooks & story structure", "Lighting, framing & clear audio", "Scripting short & long videos"],
          courses: [
            { name: "Filmmaking & storytelling basics", platform: "YouTube", by: "‘Think Media’ & ‘Matti Haapoja’ — free", free: true }
          ] },
        { tl: "Month 3", h: "Video editing", p: "Editing is the most in-demand, freelanceable skill here. Start with free tools.",
          li: ["Cuts, pacing, captions & music", "Mobile: CapCut (free)", "Desktop: DaVinci Resolve (free) or Premiere Pro"],
          courses: [
            { name: "DaVinci Resolve full course", platform: "YouTube", by: "freeCodeCamp.org — free", free: true },
            { name: "CapCut & Premiere Pro tutorials", platform: "YouTube", by: "Search ‘CapCut editing tutorial’", free: true }
          ] },
        { tl: "Month 4–5", h: "Grow your audience", p: "Post consistently, learn from analytics and improve each video.",
          li: ["Post on a consistent schedule", "Optimise titles & thumbnails", "Study your analytics & iterate"],
          courses: [
            { name: "YouTube Creator Academy / Help", platform: "Web", by: "youtube.com/creators — free", free: true }
          ] },
        { tl: "Month 6+", h: "Monetise", p: "Turn attention into income across several streams.",
          li: ["Ad revenue & brand sponsorships", "Sell a product or service", "Freelance video editing (Upwork/Fiverr)"],
          courses: [
            { name: "Creator monetisation strategies", platform: "YouTube", by: "‘Ali Abdaal’ — free", free: true }
          ] }
      ]
    },
    "fashion designer": {
      label: "Fashion Designer 👗",
      overview: "Fashion designers create clothing and accessories — from first sketch to finished garment. It blends art, craft and business, with routes into brands, your own label, styling and costume design.",
      steps: [
        { tl: "Month 1–2", h: "Design & fashion fundamentals", p: "Learn the visual and material basics — sketching, colour, fabrics and fashion history — and start keeping a sketchbook of ideas.",
          li: ["Fashion illustration & croquis sketching", "Colour, texture & fabric types", "Study designers & fashion history"],
          courses: [
            { name: "Fashion as Design", platform: "Coursera", by: "The Museum of Modern Art (MoMA) — free to audit", free: true },
            { name: "Fashion design & illustration lessons", platform: "YouTube", by: "‘Zoe Hong’ — free", free: true }
          ] },
        { tl: "Month 3–4", h: "Sewing & pattern making", p: "Bring designs to life by learning to sew, draft patterns and construct garments.",
          li: ["Hand & machine sewing", "Pattern drafting & draping", "Garment construction & fitting"],
          courses: [
            { name: "Sewing & pattern-making tutorials", platform: "YouTube", by: "‘Made to Sew’ & similar — free", free: true },
            { name: "Fashion design classes", platform: "Domestika / Skillshare", by: "Affordable, project-based", free: false }
          ] },
        { tl: "Month 5–6", h: "Digital design tools", p: "Modern designers work digitally — learn the industry software.",
          li: ["Adobe Illustrator & Photoshop for fashion", "Digital flats & tech packs", "Optional: CLO 3D / Procreate"],
          courses: [
            { name: "Illustrator for fashion design", platform: "YouTube", by: "Free tutorials", free: true },
            { name: "Adobe Illustrator essentials", platform: "Udemy / Coursera", by: "Beginner courses", free: false }
          ] },
        { tl: "Month 7–9", h: "Build a collection & portfolio", p: "A cohesive mini-collection and a strong portfolio are what get you noticed.",
          li: ["Design a cohesive 5–8 piece collection", "Photograph your work professionally", "Build an online portfolio & Instagram"],
          courses: [
            { name: "Building a fashion portfolio", platform: "YouTube", by: "Designer & student channels — free", free: true }
          ] },
        { tl: "Month 10+", h: "Break into the industry", p: "Gain experience and visibility — interning, freelancing or launching your own label.",
          li: ["Intern with a designer or brand", "Sell on Instagram / markets, or start a label", "Enter competitions & network"],
          courses: [
            { name: "The business of fashion / starting a label", platform: "YouTube / Coursera", by: "Free business-of-fashion content", free: true }
          ] }
      ]
    },
    "accountant": {
      label: "Accountant 💰",
      overview: "Accountants track, analyse and report money for businesses and individuals. It's a stable, respected career with clear professional certifications and strong demand everywhere.",
      steps: [
        { tl: "Month 1–2", h: "Accounting foundations", p: "Learn the language of business — how transactions become financial statements.",
          li: ["Debits, credits & the accounting equation", "The 3 financial statements", "Bookkeeping basics"],
          courses: [
            { name: "Introduction to Financial Accounting", platform: "Coursera", by: "Wharton, Univ. of Pennsylvania — free to audit", free: true },
            { name: "Accounting Basics series", platform: "YouTube", by: "‘Accounting Stuff’ — free", free: true }
          ] },
        { tl: "Month 3–4", h: "Excel & accounting software", p: "Spreadsheets and accounting tools are your daily workspace.",
          li: ["Master Excel for accounting", "Learn QuickBooks or Sage", "Record & reconcile transactions"],
          courses: [
            { name: "Excel for accountants", platform: "YouTube", by: "‘Leila Gharani’ — free", free: true },
            { name: "QuickBooks tutorials", platform: "Web", by: "Intuit QuickBooks — free", free: true }
          ] },
        { tl: "Month 5–6", h: "Tax, audit & reporting", p: "Build the specialist knowledge employers need.",
          li: ["Tax fundamentals", "Auditing principles", "Management & financial reporting"],
          courses: [
            { name: "Taxation & auditing courses", platform: "Coursera / edX", by: "Universities — free to audit", free: true }
          ] },
        { tl: "Month 7–18", h: "Get certified", p: "A professional qualification dramatically boosts your career and pay.",
          li: ["Choose ACCA, CPA, CIMA or CFA", "Study & sit the exams", "Meet the work-experience requirement"],
          courses: [
            { name: "ACCA / CPA qualification", platform: "Official body", by: "accaglobal.com etc. — paid qualification", free: false }
          ] },
        { tl: "Ongoing", h: "Get hired & advance", p: "Turn skills and certification into a role and grow.",
          li: ["Junior accountant / audit trainee roles", "Build experience at a firm", "Specialise or move into finance leadership"],
          courses: [
            { name: "Accounting career & interview tips", platform: "YouTube / LinkedIn Learning", by: "Free", free: true }
          ] }
      ]
    },
    "nurse": {
      label: "Nurse 🩺",
      overview: "Nurses care for patients and are the backbone of healthcare. It's a regulated, in-demand and globally portable profession — you'll need accredited training and professional registration.",
      steps: [
        { tl: "Phase 1", h: "Research & prepare", p: "Nursing is regulated — understand the routes and entry requirements where you live.",
          li: ["Understand nursing roles & specialties", "Check entry requirements (science subjects)", "Choose a route: diploma or degree"],
          courses: [
            { name: "Human Anatomy & health basics", platform: "Khan Academy", by: "khanacademy.org — free", free: true },
            { name: "Vital Signs: Understanding the Body", platform: "Coursera", by: "Univ. of Pennsylvania — free to audit", free: true }
          ] },
        { tl: "Years 1–3", h: "Accredited nursing training", p: "You must train at an accredited nursing school (RN/BSN).",
          li: ["Apply to an accredited programme", "Anatomy, physiology & pharmacology", "Pass coursework & assessments"],
          courses: [
            { name: "Nursing & A&P explained", platform: "YouTube", by: "‘RegisteredNurseRN’ — free", free: true }
          ] },
        { tl: "During training", h: "Clinical skills & placements", p: "Practise real patient care under supervision.",
          li: ["Hands-on clinical placements", "Patient care & safety skills", "Practise core procedures"],
          courses: [
            { name: "Clinical skills explained", platform: "YouTube", by: "Nursing educator channels — free", free: true }
          ] },
        { tl: "Final step", h: "Get licensed / registered", p: "Pass your licensing exam and register to practise.",
          li: ["Pass the licensing exam (e.g. NCLEX / local board)", "Register with the nursing council", "Apply for your first role"],
          courses: [
            { name: "Licensing exam prep", platform: "Review courses", by: "Country-specific — often paid", free: false }
          ] },
        { tl: "Ongoing", h: "Specialise & grow", p: "Build experience and advance into specialties or leadership.",
          li: ["Gain ward experience", "Specialise (ICU, paediatrics, theatre…)", "Pursue further qualifications"],
          courses: [
            { name: "Continuing nursing education", platform: "Coursera / hospitals", by: "Many free to audit", free: true }
          ] }
      ]
    },
    "doctor": {
      label: "Medical Doctor 🩺",
      overview: "Doctors diagnose and treat illness. It's a long, highly-regulated path through medical school and licensing — demanding, but among the most respected and rewarding careers.",
      steps: [
        { tl: "Phase 1", h: "Excel in science prerequisites", p: "Build a strong science base and prepare for medical entrance exams.",
          li: ["Strong biology, chemistry & physics", "Prepare for entrance exams (MCAT/UCAT etc.)", "Get healthcare exposure / volunteering"],
          courses: [
            { name: "MCAT & pre-med foundations", platform: "Khan Academy", by: "khanacademy.org — free", free: true }
          ] },
        { tl: "Years 1–5", h: "Medical school", p: "Enrol in an accredited medical programme (MBBS/MD).",
          li: ["Get into medical school", "Pre-clinical: anatomy, physiology, biochemistry", "Clinical sciences & exams"],
          courses: [
            { name: "Anatomy & Physiology", platform: "Coursera / edX", by: "Top universities — free to audit", free: true }
          ] },
        { tl: "Clinical years", h: "Clinical rotations", p: "Learn medicine hands-on across specialties.",
          li: ["Rotate through specialties", "Build clinical & patient skills", "Pass medical licensing exams"],
          courses: [
            { name: "Clinical medicine explainers", platform: "YouTube", by: "‘Osmosis’ & ‘Armando Hasudungan’ — free", free: true }
          ] },
        { tl: "After med school", h: "Internship & licensing", p: "Complete internship/housemanship and obtain your licence.",
          li: ["Complete internship / housemanship", "Register with the medical council", "Obtain your practising licence"],
          courses: [
            { name: "Medical board exam prep", platform: "Review courses", by: "Country-specific — paid", free: false }
          ] },
        { tl: "Residency", h: "Specialise", p: "Train further to become a specialist/consultant.",
          li: ["Choose a specialty", "Complete residency training", "Become a consultant/specialist"],
          courses: [
            { name: "Specialty training resources", platform: "Medical bodies", by: "Profession-specific", free: false }
          ] }
      ]
    },
    "teacher": {
      label: "Teacher 📚",
      overview: "Teachers shape the next generation across schools and subjects. It's a stable, meaningful career — you'll usually need a relevant degree plus a teaching qualification/licence.",
      steps: [
        { tl: "Step 1", h: "Choose subject & level", p: "Decide what and who you want to teach, and the route in your country.",
          li: ["Pick a subject & age group", "Research entry routes", "Strengthen your subject knowledge"],
          courses: [
            { name: "Learning How to Learn", platform: "Coursera", by: "McMaster Univ. — free to audit", free: true }
          ] },
        { tl: "Step 2", h: "Get qualified", p: "Earn the required degree and teaching qualification.",
          li: ["Degree + teaching cert (B.Ed / PGCE)", "Study pedagogy & child development", "Meet licensing requirements"],
          courses: [
            { name: "Foundations of Teaching for Learning", platform: "Coursera", by: "Commonwealth Education Trust — free to audit", free: true }
          ] },
        { tl: "Step 3", h: "Classroom & teaching skills", p: "Master the day-to-day craft of teaching.",
          li: ["Lesson planning & curriculum", "Classroom management", "Assessment & feedback"],
          courses: [
            { name: "Teaching strategies & resources", platform: "Web / YouTube", by: "Edutopia (edutopia.org) — free", free: true }
          ] },
        { tl: "Step 4", h: "Teaching practice", p: "Get real classroom experience and feedback.",
          li: ["Complete teaching practice/practicum", "Get observed & improve", "Build a teaching portfolio"],
          courses: [
            { name: "Classroom management tips", platform: "YouTube", by: "Experienced teachers — free", free: true }
          ] },
        { tl: "Step 5", h: "Get hired & grow", p: "Land a role and keep developing.",
          li: ["Apply to schools", "Get registered/licensed", "Specialise or move into leadership"],
          courses: [
            { name: "Education career growth", platform: "LinkedIn Learning / YouTube", by: "Free", free: true }
          ] }
      ]
    },
    "lawyer": {
      label: "Lawyer ⚖️",
      overview: "Lawyers advise and represent clients on legal matters. It's a prestigious, regulated career requiring a law degree and a professional/bar qualification to practise.",
      steps: [
        { tl: "Phase 1", h: "Understand the legal system", p: "Learn how law and courts work and where your interests lie.",
          li: ["How law & courts work", "Explore areas of law", "Build reading & reasoning skills"],
          courses: [
            { name: "Introduction to English Common Law", platform: "Coursera", by: "University of London — free to audit", free: true }
          ] },
        { tl: "Years 1–4", h: "Earn a law degree (LLB)", p: "A qualifying law degree is the foundation.",
          li: ["Get into law school", "Core modules: contract, tort, criminal…", "Develop legal writing & research"],
          courses: [
            { name: "Contract & constitutional law", platform: "edX / Coursera", by: "Top universities — free to audit", free: true }
          ] },
        { tl: "After degree", h: "Professional training & bar exams", p: "Complete the professional course and qualifying exams.",
          li: ["Complete bar/professional course", "Pass the qualifying exams", "Develop advocacy skills"],
          courses: [
            { name: "Legal writing & advocacy", platform: "YouTube", by: "Law educator channels — free", free: true }
          ] },
        { tl: "Pupillage", h: "Internship / pupillage", p: "Get supervised practical experience.",
          li: ["Intern at a firm/chambers", "Complete pupillage/clerkship", "Network in the profession"],
          courses: [
            { name: "Legal career guidance", platform: "YouTube / LinkedIn", by: "Free", free: true }
          ] },
        { tl: "Ongoing", h: "Practise & specialise", p: "Qualify, then build a focused practice.",
          li: ["Get called to the bar / admitted", "Specialise (corporate, criminal, family…)", "Build your practice or join a firm"],
          courses: [
            { name: "Continuing legal education", platform: "Bar associations", by: "Profession-specific", free: false }
          ] }
      ]
    },
    "chef": {
      label: "Chef / Culinary 👨‍🍳",
      overview: "Chefs create and lead food in kitchens — from restaurants to your own business. It's a hands-on, fast-paced craft built on technique, speed and experience.",
      steps: [
        { tl: "Month 1–2", h: "Cooking fundamentals", p: "Master the building blocks every chef relies on.",
          li: ["Knife skills & kitchen safety", "Core techniques & the ‘mother sauces’", "Flavour, seasoning & timing"],
          courses: [
            { name: "Cooking technique tutorials", platform: "YouTube", by: "‘Pro Home Cooks’, ‘Babish’ — free", free: true }
          ] },
        { tl: "Month 3–9", h: "Train: school or apprenticeship", p: "Learn in a real kitchen or at a culinary school, and get food-safety certified.",
          li: ["Culinary school OR kitchen apprenticeship", "Food hygiene & safety certificate", "Practise daily; build speed"],
          courses: [
            { name: "Online culinary courses", platform: "Rouxbe / MasterClass", by: "Structured paid courses", free: false },
            { name: "Food safety basics", platform: "Local certificate", by: "Required to work in kitchens", free: false }
          ] },
        { tl: "Ongoing", h: "Specialise", p: "Develop a strength that sets you apart.",
          li: ["Pick a path (pastry, grill, etc.)", "Master a cuisine", "Plate & present professionally"],
          courses: [
            { name: "Specialised cooking tutorials", platform: "YouTube", by: "Chef channels — free", free: true }
          ] },
        { tl: "1–3 years", h: "Work the line & gain experience", p: "Rise through the kitchen brigade.",
          li: ["Start as commis/line cook", "Work up the brigade", "Master consistency & teamwork"],
          courses: [
            { name: "Kitchen & restaurant insights", platform: "YouTube", by: "Working chefs — free", free: true }
          ] },
        { tl: "Goal", h: "Lead or launch", p: "Run a kitchen or start your own food business.",
          li: ["Become sous/head chef", "Or start catering / a food business", "Manage menus, costs & a team"],
          courses: [
            { name: "Restaurant business basics", platform: "YouTube / Coursera", by: "Free hospitality content", free: true }
          ] }
      ]
    },
    "photographer": {
      label: "Photographer 📷",
      overview: "Photographers capture moments and tell stories with images — events, brands, portraits and more. Skills and a portfolio matter far more than a degree.",
      steps: [
        { tl: "Month 1", h: "Camera & exposure basics", p: "Understand your camera and take control of the image.",
          li: ["Aperture, shutter speed & ISO", "Master manual mode", "Lenses & gear basics"],
          courses: [
            { name: "Photography basics", platform: "YouTube", by: "‘Mango Street’, ‘Sean Tucker’ — free", free: true }
          ] },
        { tl: "Month 2", h: "Composition & lighting", p: "Learn what makes a photo strong.",
          li: ["Composition rules & framing", "Natural & artificial lighting", "Find your style"],
          courses: [
            { name: "Fundamentals of Photography", platform: "Coursera", by: "Michigan State / MoMA — free to audit", free: true }
          ] },
        { tl: "Month 3", h: "Editing", p: "Editing is where good photos become great.",
          li: ["Adobe Lightroom workflow", "Photoshop retouching", "A consistent edit style"],
          courses: [
            { name: "Lightroom & Photoshop tutorials", platform: "YouTube", by: "Free editing courses", free: true }
          ] },
        { tl: "Month 4–5", h: "Build a portfolio & niche", p: "Pick a focus and shoot relentlessly.",
          li: ["Choose a niche (portrait, event, product…)", "Shoot consistently", "Build a portfolio & Instagram"],
          courses: [
            { name: "Building a photography portfolio", platform: "YouTube", by: "Pro photographers — free", free: true }
          ] },
        { tl: "Month 6+", h: "Get clients & earn", p: "Turn your skill into income.",
          li: ["Shoot for friends/local businesses", "Sell prints or stock photos", "Market on social media"],
          courses: [
            { name: "Photography business tips", platform: "YouTube", by: "Free", free: true }
          ] }
      ]
    },
    "writer": {
      label: "Writer ✍️",
      overview: "Writers craft words that inform, sell or entertain — copywriting, content, journalism or fiction. It's flexible, remote-friendly and in constant demand.",
      steps: [
        { tl: "Month 1", h: "Master the craft", p: "Build the fundamentals of clear, compelling writing.",
          li: ["Grammar, clarity & structure", "Storytelling & persuasion", "Write every day"],
          courses: [
            { name: "Good with Words: Writing & Editing", platform: "Coursera", by: "University of Michigan — free to audit", free: true }
          ] },
        { tl: "Month 2", h: "Pick a niche", p: "Specialising makes you more hireable and better paid.",
          li: ["Choose: copywriting, content, journalism or fiction", "Study the best in that field", "Learn SEO for online writing"],
          courses: [
            { name: "Copywriting & content marketing", platform: "HubSpot Academy / YouTube", by: "Free", free: true }
          ] },
        { tl: "Month 3", h: "Build a portfolio", p: "Samples beat promises — publish your work.",
          li: ["Start a blog or Medium", "Write 5–10 sample pieces", "Create a simple portfolio site"],
          courses: [
            { name: "Building a writing portfolio", platform: "YouTube", by: "Freelance writers — free", free: true }
          ] },
        { tl: "Month 4", h: "Find paid work", p: "Start earning from your writing.",
          li: ["Pitch blogs & businesses", "Use Upwork, Contra & job boards", "Network on LinkedIn & X"],
          courses: [
            { name: "Freelance writing guidance", platform: "YouTube", by: "Free", free: true }
          ] },
        { tl: "Month 5+", h: "Grow & specialise", p: "Raise rates and build a sustainable income.",
          li: ["Increase your rates", "Specialise in a lucrative niche", "Build repeat clients or publish a book"],
          courses: [
            { name: "Writing business growth", platform: "YouTube / Coursera", by: "Free", free: true }
          ] }
      ]
    },
    "civil engineer": {
      label: "Civil Engineer 🏗️",
      overview: "Civil engineers design and build infrastructure — roads, bridges, buildings and water systems. It needs an accredited degree and, for senior roles, professional licensure.",
      steps: [
        { tl: "Foundation", h: "Maths & science base", p: "Engineering is built on strong maths and physics.",
          li: ["Strong maths & physics", "Understand the engineering branches", "Choose civil & explore sub-fields"],
          courses: [
            { name: "Engineering maths & mechanics", platform: "Coursera / edX", by: "Top universities — free to audit", free: true }
          ] },
        { tl: "Years 1–4", h: "Earn an accredited degree", p: "A recognised civil engineering degree is essential.",
          li: ["Get into an accredited programme", "Structures, geotechnics & hydraulics", "Pass coursework & projects"],
          courses: [
            { name: "Civil engineering concepts", platform: "YouTube", by: "‘The Efficient Engineer’, ‘Practical Engineering’ — free", free: true }
          ] },
        { tl: "During study", h: "Software & technical skills", p: "Learn the tools used on real projects.",
          li: ["AutoCAD & Civil 3D", "Structural analysis software", "BIM (Revit) basics"],
          courses: [
            { name: "AutoCAD & Revit tutorials", platform: "YouTube", by: "Free", free: true }
          ] },
        { tl: "Internships", h: "Gain experience", p: "Apply learning on site and in the design office.",
          li: ["Internships on real projects", "Site & design-office experience", "Work toward EIT status"],
          courses: [
            { name: "Engineering career guidance", platform: "YouTube / LinkedIn", by: "Free", free: true }
          ] },
        { tl: "Ongoing", h: "Get licensed & advance", p: "Become a chartered/licensed engineer and lead.",
          li: ["Gain required work experience", "Pass professional exams (PE / local)", "Specialise & lead projects"],
          courses: [
            { name: "PE / professional exam prep", platform: "Official bodies", by: "Profession-specific — paid", free: false }
          ] }
      ]
    }
  };

  // common ways people phrase each career → canonical key (matched as WHOLE WORDS, most specific wins)
  const CAREER_ALIASES = {
    "software developer": ["software developer", "developer", "programmer", "coder", "software engineer", "web developer", "web dev", "app developer", "coding", "programming", "frontend", "front-end", "backend", "back-end", "full stack", "fullstack", "software"],
    "ui/ux designer": ["ui/ux designer", "ui", "ux", "ui/ux", "uiux", "product designer", "ux designer", "ui designer", "app designer", "web designer", "ux/ui"],
    "graphic designer": ["graphic designer", "graphic", "graphics", "logo designer", "brand designer", "visual designer"],
    "fashion designer": ["fashion designer", "fashion design", "fashion", "clothing designer", "apparel designer", "costume designer"],
    "data analyst": ["data analyst", "data analysis", "data scientist", "data science", "business analyst", "data analytics"],
    "digital marketer": ["digital marketer", "digital marketing", "marketing", "marketer", "social media manager", "social media", "seo", "content marketing"],
    "entrepreneur": ["entrepreneur", "entrepreneurship", "business owner", "startup", "founder", "self employed", "self-employed", "small business", "ceo"],
    "cybersecurity analyst": ["cybersecurity analyst", "cyber", "cybersecurity", "cyber security", "ethical hacker", "hacker", "hacking", "infosec", "soc analyst", "penetration tester", "pentester", "pentest"],
    "product manager": ["product manager", "product management", "product owner", "apm"],
    "content creator": ["content creator", "youtuber", "video editor", "video editing", "videographer", "vlogger", "influencer", "tiktoker"],
    "accountant": ["accountant", "accounting", "accounts", "bookkeeper", "bookkeeping", "acca", "cpa", "auditor"],
    "nurse": ["nurse", "nursing", "midwife", "midwifery"],
    "doctor": ["doctor", "medical doctor", "physician", "mbbs", "surgeon", "medicine", "medical school"],
    "teacher": ["teacher", "teaching", "tutor", "educator", "lecturer", "professor"],
    "lawyer": ["lawyer", "attorney", "barrister", "solicitor", "legal practitioner", "law", "law school", "paralegal"],
    "chef": ["chef", "cook", "culinary", "cooking", "baker", "catering", "caterer"],
    "photographer": ["photographer", "photography", "photo"],
    "writer": ["writer", "author", "copywriter", "content writer", "journalist", "blogger", "novelist", "screenwriter"],
    "civil engineer": ["civil engineer", "civil engineering", "structural engineer", "structural engineering"]
  };

  // category profiles power the generic builder so ANY profession gets a tailored, resource-rich roadmap
  const CAT_PROFILES = [
    { k: "healthcare", emoji: "🩺", kw: ["nurse", "nursing", "doctor", "medical", "medicine", "physician", "surgeon", "pharmac", "dentist", "dental", "physio", "midwif", "therapist", "psycholog", "radiograph", "optometr", "veterin", "paramedic", "nutrition", "dietitian", "health"],
      req: "This is a regulated profession — you'll typically need an accredited degree/diploma and professional registration or a licence to practise.",
      res: [{ name: "Anatomy, physiology & medical foundations", platform: "Coursera / edX", by: "Top universities — free to audit", free: true }, { name: "Health & Medicine lessons", platform: "Khan Academy", by: "khanacademy.org — free", free: true }] },
    { k: "law", emoji: "⚖️", kw: ["lawyer", "attorney", "legal", "barrister", "solicitor", "law", "paralegal", "judge", "advocate"],
      req: "Law is regulated — you'll typically need a law degree (LLB), professional/bar exams and licensing to practise.",
      res: [{ name: "Introduction to Law & Contract Law", platform: "Coursera / edX", by: "Top universities — free to audit", free: true }, { name: "Legal concepts explained", platform: "YouTube", by: "Search the topic + ‘explained’", free: true }] },
    { k: "engineering", emoji: "🛠️", kw: ["engineer", "engineering", "mechanical", "electrical", "chemical", "aerospace", "mechatronic", "petroleum", "biomedical engineer"],
      req: "Most engineering roles need an accredited engineering degree; many require professional certification or licensure (e.g. EIT/PE).",
      res: [{ name: "Engineering & maths foundations", platform: "Coursera / edX", by: "Top universities — free to audit", free: true }, { name: "Engineering concepts", platform: "YouTube", by: "‘The Efficient Engineer’, ‘Practical Engineering’", free: true }] },
    { k: "skilled trade", emoji: "🔧", kw: ["electrician", "plumber", "carpenter", "welder", "mechanic", "mason", "tailor", "seamstress", "barber", "hairdress", "beautician", "makeup", "fitter", "technician", "auto", "construction", "artisan"],
      req: "Skilled trades are best learned hands-on — through an apprenticeship, technical/vocational (TVET) college and a recognised trade certificate or licence.",
      res: [{ name: "Trade skills & technique tutorials", platform: "YouTube", by: "Channels dedicated to your trade — free", free: true }, { name: "Vocational courses & certificates", platform: "Local TVET / Udemy", by: "Hands-on training near you", free: false }] },
    { k: "education", emoji: "📚", kw: ["teacher", "teaching", "lecturer", "tutor", "professor", "educator", "instructor"],
      req: "Teaching usually needs a relevant degree plus a teaching qualification/licence (e.g. B.Ed, PGCE or local certification).",
      res: [{ name: "Foundations of Teaching / Learning How to Learn", platform: "Coursera", by: "Free to audit", free: true }, { name: "Teaching strategies & classroom tips", platform: "YouTube", by: "Educator channels — free", free: true }] },
    { k: "creative", emoji: "🎨", kw: ["design", "designer", "artist", "art", "photograph", "music", "musician", "writer", "author", "actor", "acting", "film", "animator", "animation", "illustrat", "jewel", "craft", "interior", "architect", "dancer", "producer"],
      req: "Creative careers are portfolio-driven — formal study helps, but a strong body of work is what gets you hired or commissioned.",
      res: [{ name: "Creative skills classes", platform: "Skillshare / Domestika", by: "Affordable, project-based", free: false }, { name: "Technique tutorials & breakdowns", platform: "YouTube", by: "Top creators in your craft — free", free: true }] },
    { k: "finance", emoji: "💰", kw: ["account", "finance", "financial", "bank", "audit", "tax", "invest", "actuary", "bookkeep", "insurance"],
      req: "Finance roles value recognised qualifications (e.g. ACCA, CFA, CPA) alongside a relevant degree.",
      res: [{ name: "Introduction to Finance & Accounting", platform: "Coursera", by: "Top universities — free to audit", free: true }, { name: "Finance & accounting basics", platform: "YouTube", by: "‘Accounting Stuff’, Khan Academy — free", free: true }] },
    { k: "aviation", emoji: "✈️", kw: ["pilot", "aviation", "cabin crew", "air host", "flight attendant", "aircraft", "aeronaut"],
      req: "Aviation is highly regulated — you'll need certified training (e.g. a flight school and licences) from approved authorities.",
      res: [{ name: "Aviation fundamentals", platform: "YouTube", by: "Pilot & aviation channels — free", free: true }, { name: "Accredited flight / cabin-crew training", platform: "Certified academy", by: "Required for licensing", free: false }] },
    { k: "hospitality", emoji: "🏨", kw: ["hotel", "hospitality", "tourism", "travel", "event", "catering", "restaurant", "barista"],
      req: "Hospitality blends short courses, certificates and plenty of on-the-job experience.",
      res: [{ name: "Hospitality & tourism courses", platform: "Coursera / edX", by: "Free to audit", free: true }, { name: "Industry tips", platform: "YouTube", by: "Hospitality professionals — free", free: true }] },
    { k: "tech", emoji: "💻", kw: ["developer", "software", "data", "cloud", "devops", "ai", "machine learning", "cyber", "network", "it support", "qa", "game", "blockchain", "database", "web"],
      req: "Tech is skills-first — courses, real projects and a portfolio matter more than a degree.",
      res: [{ name: "Free full courses", platform: "freeCodeCamp / YouTube", by: "freecodecamp.org — free", free: true }, { name: "Professional certificates", platform: "Coursera", by: "Google, Meta, IBM — financial aid available", free: false }] },
    { k: "business", emoji: "💼", kw: ["manager", "management", "sales", "marketing", "hr", "human resource", "admin", "consultant", "real estate", "logistics", "supply", "operations", "procurement", "analyst", "entrepreneur"],
      req: "Many business roles are open to motivated people with the right skills; certifications (PMP, CIPD, Google certs) strengthen your CV.",
      res: [{ name: "Business & management courses", platform: "Coursera", by: "Google & universities — financial aid available", free: false }, { name: "Career-specific strategy", platform: "YouTube / LinkedIn Learning", by: "Free overviews & tutorials", free: true }] }
  ];
  function detectCategory(low) {
    for (const cat of CAT_PROFILES) for (const k of cat.kw) if (low.includes(k)) return cat;
    return null;
  }
  function genericRoadmap(career) {
    const c = (career || "your goal").trim();
    const T = titleCase(c);
    const cat = detectCategory(c.toLowerCase());
    const emoji = cat ? cat.emoji : "🚀";
    const req = cat ? cat.req : "Research exactly what qualifications, skills or licences this career requires in your country.";
    const catRes = cat ? cat.res : [{ name: "Beginner-friendly courses", platform: "Coursera / edX", by: "Most free to audit; certificate optional", free: true }, { name: "Free full courses on almost anything", platform: "YouTube", by: "Search the skill + ‘full course’", free: true }];
    return {
      label: `${T} ${emoji}`, generic: true, category: cat ? cat.k : null,
      overview: `Here's a structured path toward becoming a ${c}. ${req} Follow each phase in order and use the trusted resources below.`,
      steps: [
        { tl: "Phase 1", h: "Research the profession", p: `Understand what a ${c} really does day-to-day, the skills and qualifications needed, and the typical entry routes where you live.`,
          li: ["Read role guides & job descriptions", "Follow 3 professionals in the field", "Note the exact requirements (degree, licence, skills)"],
          courses: [
            { name: `Search “${c} roadmap” & “day in the life of a ${c}”`, platform: "YouTube", by: "Free first-hand overviews", free: true },
            { name: `Beginner courses for ${c}`, platform: "Coursera / edX", by: "Most free to audit", free: true }
          ] },
        { tl: "Phase 2", h: "Get the right skills & qualifications", p: req,
          li: ["Map the formal requirements (if any)", "Enrol in a course, programme or training", "Build the core knowledge step by step"],
          courses: catRes },
        { tl: "Phase 3", h: "Build proof & practical skills", p: "Apply what you learn and create evidence of your ability.",
          li: ["Practise with real or simulated work", "Document your projects / experience", "Build a portfolio, CV or record of work"],
          courses: [{ name: `Hands-on tutorials for ${c}`, platform: "YouTube", by: "Search specific tasks + ‘tutorial’ — free", free: true }] },
        { tl: "Phase 4", h: "Gain real experience", p: "Get into the field through entry roles, internships, apprenticeships or volunteering.",
          li: ["Apply for internships / apprenticeships", "Volunteer or take junior roles", "Find a mentor & network in the industry"],
          courses: [{ name: "Networking & job platforms", platform: "LinkedIn", by: "Connect with people in the field — free", free: true }] },
        { tl: "Phase 5", h: "Launch & grow your career", p: "Turn your skills and experience into a job or business — then keep advancing.",
          li: ["Apply for roles or clients", "Pursue advanced certifications", "Keep learning & mentor others"],
          courses: [{ name: "Interview & career-growth prep", platform: "YouTube / LinkedIn Learning", by: "Free guidance", free: true }] }
      ]
    };
  }
  function careerRoadmap(career) {
    const q = (career || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!q) return genericRoadmap("your goal");
    if (ROADMAPS[q]) return ROADMAPS[q];
    // whole-word alias match; the longest (most specific) matching alias wins
    const hasWord = (text, phrase) => new RegExp("(^|\\W)" + phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\W|$)").test(text);
    let best = null, bestLen = 0;
    for (const key in CAREER_ALIASES) {
      for (const a of CAREER_ALIASES[key]) {
        if ((q === a || hasWord(q, a)) && a.length > bestLen) { best = key; bestLen = a.length; }
      }
    }
    if (best) return ROADMAPS[best];
    return genericRoadmap(career);
  }

  /* ---------- SYSTEM / TABLE BUILDER ----------
     Each builder returns { title, intro, cols, rows, summary?, tips? } */
  function buildSystem(kind, topic) {
    topic = (topic || "").trim();
    const T = topic ? titleCase(topic) : "";
    const subj = topic || "your project";
    const builders = {
      content: contentCalendar, project: projectPlan, budget: budgetPlanner, goals: goalTracker,
      study: studyTracker, weekly: weeklySchedule, crm: clientTracker, habits: habitTracker,
      meeting: meetingNotes, job: jobTracker, inventory: inventoryTracker, event: eventPlanner,
      fitness: fitnessPlan, meal: mealPlan, savings: savingsTracker, roadmap: productRoadmap, bug: bugTracker
    };
    return (builders[kind] || projectPlan)(subj, T);
  }

  function contentCalendar(subj, T) {
    const rows = [
      ["Monday", "Instagram / Facebook", "Educational tip", `One quick tip about ${subj}`, "Carousel", "Reach & save", "Planned"],
      ["Tuesday", "TikTok / Reels", "Behind the scenes", `How ${subj} actually works`, "Short video", "Engagement", "Planned"],
      ["Wednesday", "LinkedIn / X", "Story / opinion", `A lesson you learned about ${subj}`, "Text post", "Authority", "Planned"],
      ["Thursday", "Instagram", "Question / poll", `Ask your audience about ${subj}`, "Story", "Engagement", "Planned"],
      ["Friday", "All platforms", "Promotion / offer", `Your product or service for ${subj}`, "Post + Story", "Conversions", "Planned"],
      ["Saturday", "TikTok / Reels", "Fun / relatable", `A relatable moment about ${subj}`, "Short video", "Reach", "Planned"],
      ["Sunday", "Newsletter / X", "Recap & plan", `This week in ${subj} + what's next`, "Thread/Email", "Loyalty", "Planned"]
    ];
    return {
      title: `📆 7-Day Content Calendar${T ? " — " + T : ""}`,
      intro: "A full week of post ideas across platforms and formats. Plan ahead, batch-create, and tick each one off as you publish.",
      cols: ["Day", "Platform", "Content Type", "Hook / Idea", "Format", "Goal", "Status"],
      rows,
      tips: ["Batch-create a whole week in one sitting to save time.", "Reuse one idea across platforms in different formats.", "Track which posts perform best and make more like them.", "Post consistently — a steady rhythm beats occasional bursts."]
    };
  }

  function projectPlan(subj, T) {
    return {
      title: `📋 Project Plan${T ? " — " + T : ""}`,
      intro: "A phased plan from kickoff to launch. Assign an owner and deadline to every task, and move each from To do → In progress → Done.",
      cols: ["Phase", "Task", "Owner", "Priority", "Deadline", "Status"],
      rows: [
        ["1 · Plan", `Define goals & success criteria for ${subj}`, "You", "High", "Day 1", "To do"],
        ["1 · Plan", "Research, scope & list requirements", "You", "High", "Day 2", "To do"],
        ["1 · Plan", "Break work into milestones & set deadlines", "You", "Medium", "Day 3", "To do"],
        ["2 · Build", "Gather resources, tools & people", "Team", "Medium", "Week 1", "To do"],
        ["2 · Build", "Do the core work (the main deliverable)", "Team", "High", "Week 1–2", "To do"],
        ["3 · Review", "Test, get feedback & fix issues", "You", "High", "Week 3", "To do"],
        ["3 · Review", "Polish & prepare final version", "You", "Medium", "Week 3", "To do"],
        ["4 · Launch", "Launch / submit / deliver", "You", "High", "Week 4", "To do"],
        ["4 · Launch", "Review what worked & document lessons", "You", "Low", "Week 4", "To do"]
      ],
      tips: ["Keep exactly one owner per task — shared ownership means no ownership.", "Review progress every week and re-prioritise.", "Break any task longer than a day into smaller subtasks."]
    };
  }

  function budgetPlanner() {
    const rows = [
      ["Income", "Allowance / salary", "1500", "1500", "Income"],
      ["Income", "Side hustle / freelance", "500", "450", "Income"],
      ["Essentials", "Rent / accommodation", "600", "600", "Need"],
      ["Essentials", "Food & groceries", "400", "430", "Need"],
      ["Essentials", "Transport", "200", "180", "Need"],
      ["Essentials", "Data / airtime", "100", "100", "Need"],
      ["Growth", "Books / courses / tools", "150", "120", "Need"],
      ["Savings", "Emergency fund & goals", "300", "250", "Saving"],
      ["Lifestyle", "Entertainment & eating out", "150", "200", "Want"],
      ["Lifestyle", "Subscriptions", "80", "80", "Want"]
    ];
    const num = v => parseFloat(v) || 0;
    const income = rows.filter(r => r[4] === "Income").reduce((a, r) => a + num(r[2]), 0);
    const saving = rows.filter(r => r[4] === "Saving").reduce((a, r) => a + num(r[2]), 0);
    const spend = rows.filter(r => r[4] === "Need" || r[4] === "Want").reduce((a, r) => a + num(r[2]), 0);
    const balance = income - spend - saving;
    return {
      title: "💰 Monthly Budget Planner",
      intro: "Plan your income, spending and savings — then fill in ‘Actual’ through the month to see where your money really goes. Amounts are in your local currency.",
      cols: ["Category", "Item", "Estimated", "Actual", "Type"],
      rows,
      summary: [
        { label: "Total income", value: income },
        { label: "Planned spending", value: spend },
        { label: "Savings", value: saving },
        { label: "Left over", value: balance, accent: true }
      ],
      tips: ["Pay yourself first — budget savings before wants.", "Track ‘Actual’ for one month to find hidden leaks.", "Try the 50/30/20 rule: 50% needs, 30% wants, 20% savings.", "Keep ‘wants’ honest — small subscriptions add up fast."]
    };
  }

  function goalTracker(subj, T) {
    return {
      title: `🎯 Goal & OKR Tracker${T ? " — " + T : ""}`,
      intro: "Turn big ambitions into measurable objectives and key results. Each objective gets 2–3 key results you can actually measure.",
      cols: ["Objective", "Key Result (measurable)", "Deadline", "Progress", "Status"],
      rows: [
        [`Make real progress on ${subj}`, "Complete the first major milestone", "Month 1", "0%", "Not started"],
        [`Make real progress on ${subj}`, "Spend 5+ focused hours per week", "Weekly", "0%", "Not started"],
        ["Build the right skills", "Finish 1 course or book on the topic", "Month 1", "0%", "Not started"],
        ["Build the right skills", "Apply the skill in 1 real project", "Month 2", "0%", "Not started"],
        ["Get visible results", "Share / ship 3 pieces of work", "Month 2", "0%", "Not started"],
        ["Get visible results", "Get feedback from 3 people", "Month 2", "0%", "Not started"]
      ],
      tips: ["Keep objectives ambitious but key results measurable.", "Update progress every week — momentum compounds.", "3–5 objectives at a time is plenty; focus beats spreading thin."]
    };
  }

  function studyTracker(subj, T) {
    return {
      title: `📚 Study Tracker${T ? " — " + T : ""}`,
      intro: "Track every subject and topic, what resource you'll use, how long it needs, and your progress — so nothing slips through the cracks.",
      cols: ["Subject / Topic", "Resource", "Est. Hours", "Priority", "Status"],
      rows: [
        [`${subj}: core concepts`, "Notes + textbook", "4", "High", "Not started"],
        [`${subj}: practice questions`, "Past papers", "3", "High", "Not started"],
        [`${subj}: weak areas`, "YouTube + notes", "3", "High", "Not started"],
        [`${subj}: summary sheets`, "Your own notes", "2", "Medium", "Not started"],
        [`${subj}: timed mock test`, "Past paper (timed)", "2", "Medium", "Not started"],
        [`${subj}: final review`, "Flashcards", "1", "Low", "Not started"]
      ],
      tips: ["Tackle high-priority and weak topics first.", "Study in focused blocks, then test yourself.", "Mark a topic ‘Done’ only after you can explain it from memory."]
    };
  }

  function weeklySchedule() {
    return {
      title: "🗓️ Weekly Schedule / Time Blocks",
      intro: "A repeatable weekly routine built from time blocks. Adapt the blocks to your life, then protect them like appointments.",
      cols: ["Time", "Mon", "Tue", "Wed", "Thu", "Fri"],
      rows: [
        ["Early AM", "Routine & exercise", "Routine & exercise", "Routine & exercise", "Routine & exercise", "Routine & exercise"],
        ["Morning", "Deep work / study", "Deep work / study", "Deep work / study", "Deep work / study", "Deep work / study"],
        ["Midday", "Lunch & admin", "Lunch & admin", "Lunch & admin", "Lunch & admin", "Lunch & admin"],
        ["Afternoon", "Classes / meetings", "Project work", "Classes / meetings", "Project work", "Catch-up & review"],
        ["Evening", "Skill learning", "Rest / social", "Skill learning", "Rest / social", "Plan next week"]
      ],
      tips: ["Schedule your hardest work when your energy is highest.", "Protect deep-work blocks — no phone, no notifications.", "Leave buffer time; back-to-back plans always overrun.", "Review and reset the schedule every Sunday."]
    };
  }

  function clientTracker(subj, T) {
    return {
      title: `🤝 Client / Sales Tracker${T ? " — " + T : ""}`,
      intro: "A simple CRM to track every lead and client through your pipeline — so no opportunity goes cold. Always fill in the ‘Next action’.",
      cols: ["Client", "Contact", "Stage", "Value", "Next Action", "Status"],
      rows: [
        ["Example Client A", "WhatsApp / email", "Lead", "—", "Send intro message", "Active"],
        ["Example Client B", "Phone", "Contacted", "1000", "Follow up in 3 days", "Active"],
        ["Example Client C", "Email", "Proposal sent", "2500", "Chase decision", "Active"],
        ["Example Client D", "In person", "Won", "1800", "Deliver & ask for referral", "Active"],
        ["Example Client E", "Instagram DM", "Lost", "—", "Re-engage next quarter", "On hold"]
      ],
      tips: ["Every contact should have a clear next action & date.", "Follow up — most sales happen after several touches.", "Ask happy clients for referrals and testimonials."]
    };
  }

  function habitTracker() {
    return {
      title: "✅ Habit Tracker",
      intro: "Build the habits behind your goals. Keep it small and specific, track your streak, and don't break the chain.",
      cols: ["Habit", "Why it matters", "Frequency", "Target", "Status"],
      rows: [
        ["Wake up at a fixed time", "Sets up a productive day", "Daily", "7 days/week", "Not started"],
        ["Focused study / deep work", "Real progress on goals", "Daily", "2 hours/day", "Not started"],
        ["Exercise / move", "Energy & health", "Daily", "30 min/day", "Not started"],
        ["Read / learn", "Compounding knowledge", "Daily", "20 pages/day", "Not started"],
        ["Plan tomorrow", "Clarity & less stress", "Daily", "Every evening", "Not started"],
        ["Review the week", "Stay on track", "Weekly", "Every Sunday", "Not started"]
      ],
      tips: ["Start tiny — make habits so small they're hard to skip.", "Stack a new habit onto an existing one (‘after X, I'll Y’).", "Track visibly; a growing streak is powerful motivation."]
    };
  }

  function meetingNotes(subj, T) {
    return {
      title: `📝 Meeting Notes & Action Items${T ? " — " + T : ""}`,
      intro: "Capture decisions and turn talk into action. Every action item needs an owner and a due date — that's what makes meetings worth having.",
      cols: ["Item", "Type", "Owner", "Due", "Status"],
      rows: [
        ["Align on the goal of this meeting", "Discussion", "All", "—", "Done"],
        ["Agree the scope for this phase", "Decision", "Lead", "—", "Done"],
        ["Draft the plan & share it", "Action", "You", "This week", "To do"],
        ["Send over the needed resources", "Action", "Teammate", "Tomorrow", "To do"],
        ["Book the next check-in", "Action", "You", "Friday", "To do"],
        ["Ideas to revisit later", "Note", "—", "—", "On hold"]
      ],
      tips: ["Write the decision AND who owns the follow-up.", "Share notes within 24 hours while it's fresh.", "Start the next meeting by reviewing open action items."]
    };
  }

  function jobTracker(subj, T) {
    return {
      title: `💼 Job Application Tracker${T ? " — " + T : ""}`,
      intro: "Track every application from applied to offer so nothing slips through. Always record the next action and date.",
      cols: ["Company", "Role", "Applied", "Stage", "Next Action", "Status"],
      rows: [
        ["Company A", "Junior Developer", "Day 1", "Applied", "Follow up in 1 week", "Active"],
        ["Company B", "Intern", "Day 3", "Interview", "Prepare & research them", "Active"],
        ["Company C", "Analyst", "Day 5", "Assessment", "Complete test by Friday", "Active"],
        ["Company D", "Designer", "Day 6", "Offer", "Review & negotiate", "Active"],
        ["Company E", "Support", "Day 7", "Rejected", "Ask for feedback", "On hold"]
      ],
      tips: ["Tailor your CV to each role — generic applications rarely land.", "Follow up politely about a week after applying.", "Keep applying while interviewing; never rely on one option."]
    };
  }

  function inventoryTracker(subj, T) {
    return {
      title: `📦 Inventory / Stock Tracker${T ? " — " + T : ""}`,
      intro: "Know what you have, what it cost, what it sells for, and when to restock. Update stock as you sell or use items.",
      cols: ["Product", "SKU / Code", "Cost", "Price", "Stock", "Status"],
      rows: [
        ["Example item 1", "P-001", "20", "35", "12", "Active"],
        ["Example item 2", "P-002", "50", "80", "3", "Low stock"],
        ["Example item 3", "P-003", "15", "25", "0", "Out of stock"],
        ["Example item 4", "P-004", "100", "160", "8", "Active"],
        ["Example item 5", "P-005", "8", "15", "40", "Active"]
      ],
      tips: ["Set a ‘reorder level’ so you restock before running out.", "Track cost vs price to know your real margin.", "Review your slowest and fastest movers monthly."]
    };
  }

  function eventPlanner(subj, T) {
    return {
      title: `🎉 Event Planning Checklist${T ? " — " + T : ""}`,
      intro: "Plan any event from idea to wrap-up. Work backwards from the date and assign an owner to every task.",
      cols: ["Category", "Task", "Owner", "Deadline", "Status"],
      rows: [
        ["Logistics", "Set date, venue & budget", "You", "6 weeks before", "To do"],
        ["Guests", "Build guest list & send invites", "You", "4 weeks before", "To do"],
        ["Vendors", "Book catering, sound & decor", "Team", "3 weeks before", "To do"],
        ["Promotion", "Promote the event & remind guests", "You", "2 weeks before", "To do"],
        ["Run sheet", "Plan the schedule for the day", "You", "1 week before", "To do"],
        ["On the day", "Coordinate setup & manage", "Team", "Event day", "To do"],
        ["After", "Thank guests & review what worked", "You", "Day after", "To do"]
      ],
      tips: ["Build the timeline backwards from the event date.", "Always have a plan B for weather and no-shows.", "Confirm every vendor again 2–3 days before."]
    };
  }

  function fitnessPlan(subj, T) {
    return {
      title: "🏋️ Fitness / Workout Plan",
      intro: "A balanced weekly training split. Adjust the intensity to your level and log what you actually complete.",
      cols: ["Day", "Focus", "Workout", "Duration", "Status"],
      rows: [
        ["Monday", "Upper body", "Push: chest, shoulders, triceps", "45 min", "Planned"],
        ["Tuesday", "Cardio", "Run, cycle or HIIT", "30 min", "Planned"],
        ["Wednesday", "Lower body", "Squats, lunges & core", "45 min", "Planned"],
        ["Thursday", "Recovery", "Mobility, stretching & a walk", "20 min", "Planned"],
        ["Friday", "Upper body", "Pull: back & biceps", "45 min", "Planned"],
        ["Saturday", "Full body", "Functional circuit", "40 min", "Planned"],
        ["Sunday", "Rest", "Sleep & recovery", "—", "Planned"]
      ],
      tips: ["Progressive overload — add a little each week.", "Warm up first; protect yourself from injury.", "Consistency beats intensity — show up most days."]
    };
  }

  function mealPlan(subj, T) {
    return {
      title: "🍽️ Weekly Meal Plan",
      intro: "Plan your meals for the week to eat better, save money and remove daily ‘what should I eat?’ decisions.",
      cols: ["Day", "Breakfast", "Lunch", "Dinner", "Snack"],
      rows: [
        ["Monday", "Oats & fruit", "Rice, beans & veg", "Grilled protein & salad", "Nuts"],
        ["Tuesday", "Eggs & toast", "Leftovers", "Stir-fry & rice", "Fruit"],
        ["Wednesday", "Smoothie", "Wrap & salad", "Soup & bread", "Yoghurt"],
        ["Thursday", "Oats & fruit", "Rice & stew", "Pasta & veg", "Nuts"],
        ["Friday", "Eggs & toast", "Salad bowl", "Grilled fish & veg", "Fruit"],
        ["Saturday", "Pancakes", "Home-cooked special", "Eat out / treat", "Popcorn"],
        ["Sunday", "Big breakfast", "Light lunch", "Meal-prep for the week", "Fruit"]
      ],
      tips: ["Prep ingredients on one day to save time all week.", "Build each meal around a protein + veg + carb.", "Make a shopping list straight from this plan."]
    };
  }

  function savingsTracker(subj, T) {
    const rows = [
      ["Emergency fund", "5000", "1500", "500 / month", "In progress"],
      ["New laptop", "4000", "800", "400 / month", "In progress"],
      ["Course / tuition", "3000", "3000", "Complete", "Done"],
      ["Travel", "6000", "600", "300 / month", "In progress"]
    ];
    const num = v => parseFloat(v) || 0;
    const target = rows.reduce((a, r) => a + num(r[1]), 0);
    const saved = rows.reduce((a, r) => a + num(r[2]), 0);
    return {
      title: "💵 Savings Goal Tracker",
      intro: "Break big savings goals into monthly targets and watch your progress grow. Amounts are in your local currency.",
      cols: ["Goal", "Target", "Saved", "Monthly Plan", "Status"],
      rows,
      summary: [
        { label: "Total target", value: target },
        { label: "Saved so far", value: saved },
        { label: "Still to go", value: target - saved, accent: true }
      ],
      tips: ["Automate savings on the day you get paid.", "Name each goal — it makes you more likely to hit it.", "Celebrate milestones (25%, 50%, 75%) to stay motivated."]
    };
  }

  function productRoadmap(subj, T) {
    return {
      title: `🚀 Product / Project Roadmap${T ? " — " + T : ""}`,
      intro: "A quarter-by-quarter view of what you'll build and, crucially, the outcome each thing should achieve. Keep it focused on results, not just features.",
      cols: ["Quarter", "Initiative", "Goal / Outcome", "Priority", "Status"],
      rows: [
        ["Q1", "Launch the MVP", "Get the first 100 users", "High", "Planned"],
        ["Q1", "Nail the core feature", "Solve the main problem well", "High", "Planned"],
        ["Q2", "Feedback & polish", "Improve retention", "Medium", "Planned"],
        ["Q2", "Awareness push", "Grow the audience", "Medium", "Planned"],
        ["Q3", "Expand features", "Serve more use cases", "Medium", "Planned"],
        ["Q4", "Scale & monetise", "Reach sustainable growth", "High", "Planned"]
      ],
      tips: ["Tie every initiative to a measurable outcome.", "Say no to good ideas that don't serve this quarter's goal.", "Revisit the roadmap monthly — it should breathe, not freeze."]
    };
  }

  function bugTracker(subj, T) {
    return {
      title: `🐞 Bug / Issue Tracker${T ? " — " + T : ""}`,
      intro: "Log, prioritise and resolve issues. Clear reproduction steps mean anyone can pick up and fix the bug.",
      cols: ["ID", "Issue", "Severity", "Steps to reproduce", "Assignee", "Status"],
      rows: [
        ["BUG-1", "App crashes on login", "High", "Open app → log in → crash", "You", "To do"],
        ["BUG-2", "Slow dashboard load", "Medium", "Open dashboard → wait 10s+", "Team", "In progress"],
        ["BUG-3", "Button misaligned on mobile", "Low", "Open on phone → view header", "You", "To do"],
        ["BUG-4", "Typo on homepage", "Low", "Visit home → read the banner", "You", "Done"]
      ],
      tips: ["Capture exact steps, expected vs actual result.", "Fix high-severity bugs before adding new features.", "Close a bug only after re-testing the fix."]
    };
  }

  /* ---------- Q&A OVER NOTES ---------- */
  function askNotes(question, notes) {
    const qWords = words(question).filter(w => !STOP.has(w) && w.length > 2);
    if (!qWords.length || !notes.length) return { answer: null, sources: [] };
    const scored = notes.map(n => {
      const hay = (n.title + " " + n.body).toLowerCase();
      const score = qWords.reduce((a, w) => a + (hay.split(w).length - 1), 0);
      return { n, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    if (!scored.length) return { answer: null, sources: [] };
    const sources = scored.map(({ n }) => {
      const sents = sentences(n.body);
      const best = sents.map(s => ({ s, sc: qWords.reduce((a, w) => a + (s.toLowerCase().includes(w) ? 1 : 0), 0) }))
        .sort((a, b) => b.sc - a.sc).slice(0, 2).map(x => x.s).join(" ");
      return { title: n.title || "Untitled", snippet: best || n.body.slice(0, 160), qWords };
    });
    return { answer: sources[0].snippet, sources };
  }

  return {
    summarize, keyPoints, structuredSummary, topKeywords,
    rewrite, expand, shorten, fixGrammar, continueText, generate, answer,
    studyPlan, breakGoal, careerRoadmap, buildSystem, askNotes,
    availableCareers: Object.values(ROADMAPS).map(r => r.label)
  };
})();
