/**
 * Lokesh's Assistant: a floating chat bot that answers questions about Lokesh only.
 *
 *  1. Visitor question -> serverless function (/.netlify/functions/chat or /api/chat)
 *     which asks Gemini using data/lokesh.json as the ONLY knowledge source.
 *  2. If the function isn't reachable (local Live Server, offline, quota...), the bot falls
 *     back to a built-in matcher over the same data/lokesh.json, so it never goes silent.
 *
 *  The Gemini API key is NOT in this file. It lives in a server-side environment variable.
 */
(function () {
    "use strict";

    var ENDPOINTS = ["/.netlify/functions/chat", "/api/chat"];
    // Local development (e.g. VS Code Live Server on :5500): use `node dev-server.js` (port 3000) for Gemini answers
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port !== "3000") {
        ENDPOINTS.push("http://localhost:3000/api/chat");
    }
    var DATA_URL = "data/lokesh.json";
    var SECTIONS = [
        { id: "about", label: "About" },
        { id: "portfolio", label: "Projects" },
        { id: "skills", label: "Skills" },
        { id: "experience", label: "Experience" },
        { id: "contact", label: "Contact" }
    ];
    var NAV_LABELS = {
        home: "Home", about: "About Lokesh", portfolio: "View Projects", skills: "View Skills",
        experience: "View Experience", education: "Education", contact: "Contact Lokesh"
    };
    var DEFAULT_SUGGESTIONS = [
        "Who is Lokesh Wagh?", "What are his top skills?", "Show me his projects",
        "Tell me about his experience", "Is he available for hire?", "How can I contact him?"
    ];

    var ICONS = {
        bot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<rect x="4" y="8" width="16" height="12" rx="4"/><path d="M12 8V5"/><circle cx="12" cy="4" r="1.2" fill="currentColor"/>' +
            '<circle cx="9" cy="14" r="1.2" fill="currentColor"/><circle cx="15" cy="14" r="1.2" fill="currentColor"/>' +
            '<path d="M2 13v2M22 13v2"/></svg>',
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
        arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
        sparkle: '<svg class="lk-sparkle" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8z"/></svg>'
    };

    var data = null;
    var dataPromise = null;
    var history = [];
    var busy = false;
    var workingEndpoint = null;
    var welcomed = false;

    var root, launch, panel, body, input, sendBtn, chipsRow, greet, foot;
    var GREET_DELAY_MS = 1900;   // after the page loads
    var GREET_VISIBLE_MS = 10000; // greeting disappears after 10 seconds
    var greetVisible = false, greetTimer = null, chimePlayed = false, audioCtx = null;

    /* ---------------- helpers ---------------- */
    function esc(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    /** tiny, safe markdown: **bold**, "- " bullets, line breaks, auto-links */
    function render(text) {
        var lines = esc(text).split(/\r?\n/);
        var html = "", inList = false;
        function inline(t) {
            t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
            t = t.replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
            t = t.replace(/([\w.+-]+@[\w-]+\.[\w.-]+)/g, '<a href="mailto:$1">$1</a>');
            return t;
        }
        lines.forEach(function (ln) {
            var m = ln.match(/^\s*[-*]\s+(.*)$/);
            if (m) {
                if (!inList) { html += "<ul>"; inList = true; }
                html += "<li>" + inline(m[1]) + "</li>";
            } else {
                if (inList) { html += "</ul>"; inList = false; }
                if (ln.trim()) html += "<p>" + inline(ln) + "</p>";
            }
        });
        if (inList) html += "</ul>";
        return html;
    }

    function loadData() {
        if (!dataPromise) {
            dataPromise = fetch(DATA_URL, { cache: "force-cache" })
                .then(function (r) { if (!r.ok) throw new Error("data"); return r.json(); })
                .then(function (j) { data = j; return j; })
                .catch(function () { data = null; return null; });
        }
        return dataPromise;
    }

    function scrollBottom() {
        requestAnimationFrame(function () { body.scrollTop = body.scrollHeight; });
    }

    /* ---------------- DOM ---------------- */
    function build() {
        root = document.createElement("div");
        root.className = "lk-root";
        root.innerHTML =
            '<div class="lk-greet" role="status" aria-live="polite">' +
                '<button class="lk-greet-x" type="button" aria-label="Dismiss greeting">' + ICONS.close + '</button>' +
                '<p>Hi there! 👋 I\'m <strong>Lokesh\'s Assistant</strong>. Ask me anything about his skills, projects or experience.</p>' +
            '</div>' +
            '<button class="lk-launch" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="lkPanel" aria-label="Open Lokesh\'s Assistant">' +
                '<span class="lk-launch-ico">' + ICONS.bot.replace('<svg ', '<svg class="lk-ico-bot" ') + ICONS.close.replace('<svg ', '<svg class="lk-ico-close" ') + '</span>' +
            '</button>' +
            '<section class="lk-panel" id="lkPanel" role="dialog" aria-label="Lokesh\'s Assistant chat" aria-modal="false">' +
                '<header class="lk-head">' +
                    '<span class="lk-avatar">' + ICONS.bot + '</span>' +
                    '<div class="lk-head-text"><strong>Lokesh\'s Assistant</strong><span class="lk-status"><i></i>Online · Replies instantly</span></div>' +
                    '<button class="lk-x" type="button" aria-label="Close chat">' + ICONS.close + '</button>' +
                '</header>' +
                '<nav class="lk-nav" aria-label="Jump to a section"><span class="lk-nav-label">Jump to</span></nav>' +
                '<div class="lk-body" role="log" aria-live="polite" aria-relevant="additions"></div>' +
                '<div class="lk-chips" aria-label="Suggested questions"></div>' +
                '<form class="lk-form" autocomplete="off">' +
                    '<input class="lk-input" type="text" maxlength="300" placeholder="Ask about Lokesh\'s skills, projects, experience…" aria-label="Type your question" />' +
                    '<button class="lk-send" type="submit" aria-label="Send question">' + ICONS.send + '</button>' +
                '</form>' +
                '<div class="lk-foot">Ask me anything · I know Lokesh\'s portfolio best</div>' +
            '</section>';
        document.body.appendChild(root);

        launch = root.querySelector(".lk-launch");
        greet = root.querySelector(".lk-greet");
        foot = root.querySelector(".lk-foot");
        panel = root.querySelector(".lk-panel");
        body = root.querySelector(".lk-body");
        input = root.querySelector(".lk-input");
        sendBtn = root.querySelector(".lk-send");
        chipsRow = root.querySelector(".lk-chips");

        var nav = root.querySelector(".lk-nav");
        SECTIONS.forEach(function (s) {
            var a = document.createElement("a");
            a.href = "#" + s.id;
            a.textContent = s.label;
            a.addEventListener("click", onNavClick);
            nav.appendChild(a);
        });

        launch.addEventListener("click", toggle);
        root.querySelector(".lk-x").addEventListener("click", close);
        root.querySelector(".lk-form").addEventListener("submit", function (e) {
            e.preventDefault();
            var v = input.value.trim();
            if (v) { input.value = ""; ask(v); }
        });
        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && root.classList.contains("is-open")) { close(); launch.focus(); }
        });

        // animated entrance a moment after load, then the greeting
        setTimeout(function () { launch.classList.add("is-in"); }, 1200);
        setTimeout(showGreeting, GREET_DELAY_MS);

        greet.addEventListener("click", function (e) {
            if (e.target.closest(".lk-greet-x")) { hideGreeting(); return; }
            hideGreeting();
            open();
        });
        // Browsers only allow sound after the visitor clicks / taps / presses a key (scrolling does not count).
        // If the chime was blocked, play it on the first such interaction; if the greeting has already faded
        // without being heard, show it once more with the sound (only within the first minute).
        ["pointerdown", "keydown", "touchend"].forEach(function (ev) {
            window.addEventListener(ev, onFirstInteraction, { passive: true });
        });

        // any element on the page can open the bot: <button data-open-assistant>
        document.addEventListener("click", function (e) {
            var t = e.target.closest && e.target.closest("[data-open-assistant]");
            if (t) { e.preventDefault(); open(); }
        });
    }

    function onNavClick() {
        // the page's smooth-scroll handler does the scrolling; close the chat so the visitor can see the section
        close();
    }

    /* ---------------- greeting bubble + chime ---------------- */
    function showGreeting() {
        if (root.classList.contains("is-open")) return; // already chatting
        greetVisible = true;
        greet.classList.add("is-show");
        tryChime();
        clearTimeout(greetTimer);
        greetTimer = setTimeout(hideGreeting, GREET_VISIBLE_MS);
    }

    function hideGreeting() {
        greetVisible = false;
        clearTimeout(greetTimer);
        if (greet) greet.classList.remove("is-show");
    }

    function getCtx() {
        if (audioCtx) return audioCtx;
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { audioCtx = new AC(); } catch (_) { audioCtx = null; }
        return audioCtx;
    }

    /** soft two-note "ding" generated with Web Audio (no audio file needed) */
    function playNotes(ctx) {
        var t0 = ctx.currentTime + 0.02;
        [[784, 0], [1175, 0.14], [1568, 0.28]].forEach(function (n) { // G5, D6, G6 (bright "ding-ding-ding")
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = n[0];
            gain.gain.setValueAtTime(0.0001, t0 + n[1]);
            gain.gain.exponentialRampToValueAtTime(0.32, t0 + n[1] + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + 0.7);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0 + n[1]);
            osc.stop(t0 + n[1] + 0.75);
        });
    }

    var greetReplayed = false;
    var pageStart = Date.now();

    function onFirstInteraction(e) {
        if (chimePlayed) return;
        if (e && e.target && e.target.closest && e.target.closest(".lk-root")) return; // the visitor is already using the bot
        if (greetVisible) { tryChime(); return; }
        if (!greetReplayed && Date.now() - pageStart < 60000 && !root.classList.contains("is-open")) {
            greetReplayed = true;
            showGreeting(); // tryChime() runs inside this user gesture, so the sound is allowed
        }
    }

    function tryChime() {
        if (chimePlayed || !greetVisible) return;
        var ctx = getCtx();
        if (!ctx) return;
        function go() {
            if (chimePlayed || !greetVisible || ctx.state !== "running") return;
            chimePlayed = true;
            playNotes(ctx);
        }
        if (ctx.state === "running") { go(); return; }
        var p = ctx.resume();
        if (p && p.then) p.then(go).catch(function () { /* blocked until the visitor interacts */ });
    }

    /* ---------------- open / close ---------------- */
    function open() {
        if (root.classList.contains("is-open")) return;
        hideGreeting();
        root.classList.add("is-open");
        launch.classList.add("is-in");
        launch.setAttribute("aria-expanded", "true");
        launch.setAttribute("aria-label", "Close Lokesh's Assistant");
        loadData().then(function () {
            if (!welcomed) { welcomed = true; welcome(); }
            renderQuickChips();
        });
        setTimeout(function () { input.focus({ preventScroll: true }); }, 380);
    }
    function close() {
        root.classList.remove("is-open");
        launch.setAttribute("aria-expanded", "false");
        launch.setAttribute("aria-label", "Open Lokesh's Assistant");
    }
    function toggle() { root.classList.contains("is-open") ? close() : open(); }

    /* ---------------- messages ---------------- */
    function addMsg(role, html, opts) {
        opts = opts || {};
        var m = document.createElement("div");
        m.className = "lk-msg " + role + (opts.typing ? " lk-typing" : "");
        var inner = (role === "bot" ? '<span class="lk-mini">' + ICONS.bot + '</span>' : "") +
            '<div class="lk-bubble">' + html + "</div>";
        m.innerHTML = inner;
        body.appendChild(m);
        scrollBottom();
        return m;
    }

    function addNav(msgEl, nav) {
        if (!nav || !nav.length) return;
        var wrap = document.createElement("div");
        wrap.className = "lk-actions";
        nav.forEach(function (n) {
            var a = document.createElement("a");
            a.href = "#" + n.target;
            a.innerHTML = esc(n.label) + ICONS.arrow;
            a.addEventListener("click", onNavClick);
            wrap.appendChild(a);
        });
        msgEl.querySelector(".lk-bubble").appendChild(wrap);
    }

    function addChips(list, title) {
        if (title) {
            var t = document.createElement("div");
            t.className = "lk-suggest-title";
            t.textContent = title;
            body.appendChild(t);
        }
        var wrap = document.createElement("div");
        wrap.className = "lk-chips-wrap";
        list.forEach(function (q) {
            var b = document.createElement("button");
            b.type = "button";
            b.className = "lk-chip";
            b.textContent = q;
            b.addEventListener("click", function () {
                wrap.remove();
                if (title && t) t.remove();
                ask(q);
            });
            wrap.appendChild(b);
        });
        body.appendChild(wrap);
        scrollBottom();
    }

    function suggestions() {
        return (data && data.suggestedQuestions && data.suggestedQuestions.length) ? data.suggestedQuestions : DEFAULT_SUGGESTIONS;
    }

    function welcome() {
        var name = (data && data.profile && data.profile.name) || "Lokesh Wagh";
        addMsg("bot", render("Hi! I'm **Lokesh's Assistant**. Ask me anything about " + name + " - his skills, projects, experience, education or how to contact him."));
        addChips(suggestions().slice(0, 6), "Try asking");
    }

    function renderQuickChips() {
        chipsRow.innerHTML = "";
        suggestions().slice(0, 8).forEach(function (q) {
            var b = document.createElement("button");
            b.type = "button";
            b.className = "lk-chip";
            b.textContent = q;
            b.addEventListener("click", function () { ask(q); });
            chipsRow.appendChild(b);
        });
    }

    /* ---------------- asking ---------------- */
    function ask(text) {
        if (busy) return;
        busy = true;
        sendBtn.disabled = true;
        // drop any leftover welcome chips so the conversation stays tidy
        body.querySelectorAll(".lk-chips-wrap, .lk-suggest-title").forEach(function (n) { n.remove(); });

        addMsg("user", esc(text));
        var typing = addMsg("bot", "<i></i><i></i><i></i>", { typing: true });
        var started = Date.now();

        getAnswer(text).then(function (res) {
            // keep the typing animation visible for a natural feel
            var wait = Math.max(0, 550 - (Date.now() - started));
            setTimeout(function () {
                typing.remove();
                var el = addMsg("bot", render(res.answer));
                addNav(el, res.nav);
                history.push({ role: "user", text: text }, { role: "model", text: res.answer });
                history = history.slice(-8);
                busy = false;
                sendBtn.disabled = false;
                input.focus({ preventScroll: true });
            }, wait);
        });
    }

    function getAnswer(text) {
        return loadData().then(function () {
            return askServer(text).then(function (r) {
                setMode(true);
                return r;
            }).catch(function () {
                setMode(false);
                return localAnswer(text);
            });
        });
    }

    function setMode(ai) {
        if (!foot) return;
        var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
        foot.textContent = ai
            ? "AI-powered · Ask me anything"
            : (local ? "Basic mode: run  node dev-server.js  for AI answers" : "Basic mode · AI is unavailable right now");
    }

    function askServer(text) {
        var list = workingEndpoint ? [workingEndpoint] : ENDPOINTS.slice();
        var payload = JSON.stringify({ message: text, history: history.slice(-6) });

        function tryAt(i) {
            if (i >= list.length) return Promise.reject(new Error("no-endpoint"));
            var ctrl = ("AbortController" in window) ? new AbortController() : null;
            var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
            return fetch(list[i], {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                signal: ctrl ? ctrl.signal : undefined
            }).then(function (r) {
                if (timer) clearTimeout(timer);
                var type = r.headers.get("content-type") || "";
                if (!r.ok || type.indexOf("application/json") === -1) throw new Error("bad");
                return r.json();
            }).then(function (j) {
                if (!j || !j.answer) throw new Error("empty");
                workingEndpoint = list[i];
                return { answer: j.answer, nav: j.nav || [] };
            }).catch(function () {
                if (timer) clearTimeout(timer);
                return tryAt(i + 1);
            });
        }
        return tryAt(0);
    }

    /* ---------------- offline fallback (same data file) ---------------- */
    function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").replace(/\s+/g, " ").trim(); }

    function toNav(ids) {
        return (ids || []).slice(0, 2).map(function (id) { return { label: NAV_LABELS[id] || id, target: id }; });
    }

    function localAnswer(q) {
        var t = norm(q);
        var contact = "lokeshwagh675@gmail.com";

        if (/^(hi|hii|hello|hey|namaste|hola|yo)\b/.test(t) && t.split(" ").length <= 3) {
            return { answer: "Hello! 👋 I can tell you about Lokesh's **skills, projects, experience, education** and how to **contact** him. What would you like to know?", nav: [] };
        }
        if (/\b(thanks|thank you|thx|shukriya|dhanyavad)\b/.test(t)) {
            return { answer: "You're welcome! Ask me anything else about Lokesh, or head to the contact section to reach him directly.", nav: toNav(["contact"]) };
        }
        if (!data || !data.faq) {
            return {
                answer: "I'm having trouble loading my data right now. You can email Lokesh at **" + contact + "** or use the contact form.",
                nav: toNav(["contact"])
            };
        }

        var best = null, bestScore = 0;
        data.faq.forEach(function (f) {
            var s = 0;
            (f.keywords || []).forEach(function (k) {
                if (t.indexOf(k) !== -1) s += k.indexOf(" ") !== -1 ? 3 : (k.length > 4 ? 2 : 1);
            });
            if (s > bestScore) { bestScore = s; best = f; }
        });

        if (best && bestScore > 0) return { answer: best.a, nav: toNav(best.nav) };

        if (/\b(lokesh|wagh|him|his|he)\b/.test(t)) {
            var who = data.faq.filter(function (f) { return f.id === "who"; })[0];
            if (who) return { answer: who.a, nav: toNav(who.nav) };
        }

        return {
            answer: "I'm in **basic mode** right now, so I can only answer questions about Lokesh (his **skills, projects, experience, education** or **availability**). For anything else I need my AI connection - please try again shortly, or email him at **" + contact + "**.",
            nav: toNav(["contact"])
        };
    }

    /* ---------------- start ---------------- */
    function start() {
        if (document.querySelector(".lk-root")) return;
        build();
        loadData(); // warm the cache quietly
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();
