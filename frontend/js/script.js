document.addEventListener("DOMContentLoaded", () => {

    // ----------------- DEBUG AREA (visible on page) -----------------
    function ensureDebugArea() {
        if (document.getElementById('fetchDebug')) return document.getElementById('fetchDebug');
        const dbg = document.createElement('div');
        dbg.id = 'fetchDebug';
        dbg.style.cssText = 'position:fixed;right:12px;bottom:12px;background:rgba(0,0,0,0.78);color:#fff;padding:8px 10px;border-radius:6px;font-size:12px;z-index:9999;max-width:320px;line-height:1.3';
        dbg.textContent = 'debug: initializing...';
        document.body.appendChild(dbg);
        return dbg;
    }

    function debugMsg(msg) {
        try { console.debug(msg); } catch (e) { }
        const el = ensureDebugArea();
        el.textContent = typeof msg === 'string' ? msg : JSON.stringify(msg);
    }

    // Global error handlers to surface uncaught errors to the debug area
    window.addEventListener('error', (evt) => {
        try {
            console.error('Unhandled error', evt.error || evt.message);
            debugMsg('Unhandled error: ' + (evt.error && evt.error.message ? evt.error.message : evt.message || evt.error));
        } catch (e) { }
    });

    window.addEventListener('unhandledrejection', (ev) => {
        try {
            console.error('Unhandled promise rejection', ev.reason);
            debugMsg('Unhandled rejection: ' + (ev.reason && ev.reason.message ? ev.reason.message : JSON.stringify(ev.reason)));
        } catch (e) { }
    });

    // Wrap initialization in try/catch so a single error doesn't stop the app
    try {


        // -------- TEXT LABELS --------
        const t = (key) => {
            const dict = {
                "search.placeholder": "Search headlines...",
                "action.save": "Save",
                "action.saved": "Saved",
                "action.upvote": "Upvote",
                "action.downvote": "Downvote",
                "action.share": "Share"
            };
            return dict[key] ?? key;
        };

        // -------- STORAGE --------
        const LS_BOOKMARKS = "newsly_bookmarks_v1";
        const loadBookmarks = () => JSON.parse(localStorage.getItem(LS_BOOKMARKS) || "[]");
        const saveBookmarks = (list) => localStorage.setItem(LS_BOOKMARKS, JSON.stringify(list));
        const isBookmarked = id => loadBookmarks().some(x => x.id === id);
        const CUR_KEY = "newsly_current_user";
        const TOKEN_KEY = "newsly_jwt_token";

        function getCurrentUserFromStorage() {
            try {
                const u = localStorage.getItem(CUR_KEY);
                const t = localStorage.getItem(TOKEN_KEY);
                return u && t ? JSON.parse(u) : null;
            } catch (e) {
                return null;
            }
        }

        function updateAuthUI() {
            const user = getCurrentUserFromStorage();
            const loginHeader = document.getElementById('loginBtnHeader');
            const loginSidebar = document.getElementById('loginBtnSidebar');
            const userBadge = document.getElementById('userBadge');

            if (user) {
                if (loginHeader) loginHeader.style.display = 'none';
                if (loginSidebar) loginSidebar.style.display = 'none';
                if (userBadge) {
                    // Inject styles for badge once
                    if (!document.getElementById('user-badge-styles')) {
                        const s = document.createElement('style');
                        s.id = 'user-badge-styles';
                        s.textContent = `
                        #userBadge { display:inline-flex; align-items:center; gap:8px; padding:6px 8px; border-radius:18px; background:transparent; }
                        #userBadge .user-avatar { width:28px; height:28px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; background:var(--muted); color:#fff; font-weight:700; font-size:12px; }
                        #userBadge .user-name { font-weight:600; color:var(--muted); font-size:14px; }
                    `;
                        document.head.appendChild(s);
                    }

                    const displayName = (user.name || user.email || 'You');
                    const initial = (displayName || 'U').trim().charAt(0).toUpperCase();
                    userBadge.style.display = 'inline-flex';
                    userBadge.innerHTML = `<span class="user-avatar">${initial}</span><span class="user-name">${escapeHtml(displayName)}</span>`;
                    userBadge.title = 'Open profile';
                    userBadge.style.cursor = 'pointer';
                    userBadge.onclick = () => window.location.href = 'profile.html';
                }
            } else {
                if (loginHeader) loginHeader.style.display = '';
                if (loginSidebar) loginSidebar.style.display = '';
                if (userBadge) userBadge.style.display = 'none';
            }
        }

        // simple HTML escape to avoid injection if localStorage contains weird values
        function escapeHtml(str) {
            return String(str).replace(/[&<>"'`=\/]/g, function (s) {
                return ({
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;',
                    '/': '&#x2F;',
                    '`': '&#x60;',
                    '=': '&#x3D;'
                })[s];
            });
        }

        // -------- CONFIG --------
        // Make API base adaptive:
        // - If the frontend is served from the backend (same origin, port 3000), use relative paths (''),
        //   so requests go to the same origin and won't be routed to a dev server's index.html.
        // - Otherwise (e.g., Live Server on :5500), use the backend at http://localhost:3000.
        const API_BASE = ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && window.location.port === '3000') ? '' : 'http://localhost:3000';

        // -------- IMAGE HELPERS --------
        const imgUrl = seed => `https://picsum.photos/seed/${seed}/900/600`;

        // -------- SENTIMENT ANALYZER (simple client-side) --------
        // Lightweight heuristic: count positive/negative tokens in the headline/text.
        function analyzeSentiment(text) {
            try {
                if (!text || typeof text !== 'string') return { sentiment: 'Neutral', confidence: 'low', score: 0 };
                const pos = ['good', 'great', 'positive', 'gain', 'up', 'improve', 'growth', 'win', 'wins', 'success', 'benefit', 'improved', 'beat', 'beats', 'rise', 'record', 'happy', 'optimis', 'optimistic', 'upgrade'];
                const neg = ['bad', 'worse', 'negative', 'drop', 'down', 'decline', 'loss', 'lose', 'loses', 'fail', 'failures', 'fall', 'crash', 'critical', 'concern', 'angry', 'panic', 'warn', 'warning', 'declined'];
                const toks = text.toLowerCase().replace(/[\W_]+/g, ' ').split(/\s+/).filter(Boolean);
                let score = 0;
                for (const t of toks) {
                    if (pos.some(p => t.indexOf(p) !== -1)) score++;
                    if (neg.some(n => t.indexOf(n) !== -1)) score--;
                }
                let sentiment = 'Neutral';
                if (score >= 2) sentiment = 'Positive';
                if (score <= -2) sentiment = 'Negative';
                const abs = Math.abs(score);
                let confidence = 'low';
                if (abs >= 4) confidence = 'high';
                else if (abs >= 2) confidence = 'medium';
                return { sentiment, confidence, score };
            } catch (e) {
                return { sentiment: 'Neutral', confidence: 'low', score: 0 };
            }
        }

        const feed = document.getElementById("feed");
        let allItems = [];
        let currentCategory = "All";
        let currentSearch = "";

        // -------- FETCH LIVE NEWS --------
        async function loadRealNews() {
            try {
                // Use API_BASE to ensure we call the backend server
                const res = await fetch(`${API_BASE}/news`);
                debugMsg(`fetch /news -> status ${res.status}`);

                // Avoid calling res.json() directly if the server returned HTML (causes Unexpected token '<')
                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                let articles;

                if (!res.ok || !contentType.includes('application/json')) {
                    // Read as text and detect HTML or try to parse JSON safely
                    const txt = await res.text();
                    if (txt && txt.trim().startsWith('<')) {
                        debugMsg('Received HTML instead of JSON from /news (likely wrong origin)');
                        // fallback to backend absolute URL
                        try {
                            const fb = await fetch('http://localhost:3000/news');
                            debugMsg(`fallback fetch -> status ${fb.status}`);
                            if (!fb.ok) {
                                debugMsg('Fallback fetch failed with status ' + fb.status);
                                return [];
                            }
                            articles = await fb.json();
                        } catch (err) {
                            debugMsg('Fallback fetch error: ' + (err && err.message ? err.message : err));
                            return [];
                        }
                    } else {
                        // Try to parse JSON from text if possible
                        try {
                            articles = txt ? JSON.parse(txt) : [];
                        } catch (err) {
                            debugMsg('Non-JSON response from /news and cannot parse');
                            return [];
                        }
                    }
                } else {
                    // Normal JSON response
                    articles = await res.json();
                }

                console.debug("/news response:", articles);
                debugMsg({ type: Array.isArray(articles) ? 'array' : typeof articles, sample: Array.isArray(articles) ? articles.length : Object.keys(articles || {}).slice(0, 5) });

                // Detect accidental HTML (index.html) or other unexpected payloads
                if (typeof articles === 'string' && articles.trim().startsWith('<')) {
                    debugMsg('Received HTML instead of JSON from /news — likely routed to index.html');
                    // Attempt a fallback to the backend absolute URL (useful when page is served from a dev server like :5500)
                    try {
                        const fb = await fetch('http://localhost:3000/news');
                        debugMsg(`fallback fetch -> status ${fb.status}`);
                        const fbJson = await fb.json();
                        if (Array.isArray(fbJson) && fbJson.length > 0) {
                            articles = fbJson;
                        } else {
                            debugMsg('Fallback returned no articles');
                            return [];
                        }
                    } catch (err) {
                        console.warn('Fallback fetch failed', err);
                        debugMsg('Fallback fetch to http://localhost:3000/news failed: ' + (err && err.message ? err.message : err));
                        return [];
                    }
                }

                // Some responses may wrap articles in an object (e.g., { articles: [...] })
                if (!Array.isArray(articles) && articles && Array.isArray(articles.articles)) {
                    articles = articles.articles;
                }

                if (!articles || (Array.isArray(articles) && articles.length === 0)) {
                    debugMsg('No articles returned from /news (empty array) — attempting backend fallback');
                    try {
                        const alt = await fetch('http://localhost:3000/news');
                        debugMsg(`fallback fetch -> status ${alt.status}`);
                        const altJson = await alt.json();
                        if (Array.isArray(altJson) && altJson.length > 0) {
                            articles = altJson;
                        } else {
                            debugMsg('Backend fallback returned no articles');
                            return [];
                        }
                    } catch (err) {
                        debugMsg('Backend fallback failed: ' + (err && err.message ? err.message : err));
                        return [];
                    }
                }

                // Attach raw for debugging in case we need to inspect in console
                window.__lastNewsResponse = articles;

                const mapped = (articles || []).map(a => {
                    const src = a && (a.source && (a.source.name || a.source)) || a.source || 'Unknown';
                    // compute sentiment from title + description for a better signal
                    const textForSentiment = (a.title || a.name || '') + ' ' + (a.description || a.summary || '');
                    const s = analyzeSentiment(textForSentiment);
                    return {
                        id: a.url || a.id || (a.link || '') || Math.random().toString(36).slice(2),
                        url: a.url || a.link || a.id || '',
                        title: a.title || a.name || 'Untitled',
                        summary: a.description || a.summary || 'No summary available',
                        source: (typeof src === 'object' ? (src.name || JSON.stringify(src)) : src),
                        time: a.publishedAt || a.pubDate || new Date().toISOString(),
                        readTime: '2 min read',
                        sentiment: s.sentiment,
                        confidence: s.confidence,
                        sentimentScore: s.score,
                        category: a.category || 'General',
                        image: a.image || a.thumbnail || imgUrl(Math.random() * 1000),
                        raw: a
                    };
                });

                return mapped;
            } catch (e) {
                // If anything goes wrong while fetching/mapping, surface debug info and return empty list
                debugMsg('loadRealNews error: ' + (e && e.message ? e.message : e));
                console.error('loadRealNews error', e);
                return [];
            }
        }

        // Create a card DOM node for an article object
        function createCard(data) {
            const card = document.createElement('div');
            card.className = 'card';
            card.dataset.id = data.id || '';
            card.dataset.title = (data.title || '').toLowerCase();
            card.dataset.summary = (data.summary || '').toLowerCase();
            card.dataset.category = data.category || 'General';

            card.innerHTML = `<img class="thumb" src="${data.image || imgUrl(Math.random() * 1000)}" alt="news">
            <div class="content">
                <h3 class="headline">${escapeHtml(data.title)}</h3>
                <p class="summary">${escapeHtml(data.summary)}</p>
                <div class="meta-row">
                    <span class="source-name">${escapeHtml(data.source)}</span>
                    <span class="tiny">${new Date(data.time).toLocaleString()}</span>
                    <span class="tiny" style="margin-left:8px; font-weight:600;">
                        <span style="display:inline-block;padding:4px 8px;border-radius:12px;background:${data.sentiment === 'Positive' ? '#e6ffed' : data.sentiment === 'Negative' ? '#ffecec' : '#f0f4f8'};color:${data.sentiment === 'Positive' ? '#067a3f' : data.sentiment === 'Negative' ? '#a50f0f' : '#334155'};font-size:12px;margin-right:6px">${escapeHtml(data.sentiment)}</span>
                        <span style="color:var(--muted);font-size:12px">${escapeHtml(data.confidence)}</span>
                    </span>
                </div>
                <div class="action-bar">
                    <button class="action save"><span>🔖</span><span>${isBookmarked(data.id) ? t("action.saved") : t("action.save")}</span></button>
                    <button class="action"><span>👍</span><span>${t("action.upvote")}</span></button>
                    <button class="action"><span>👎</span><span>${t("action.downvote")}</span></button>
                    <button class="action share"><span>🔗</span><span>${t("action.share")}</span></button>
                </div>
            </div>`;

            // bookmark toggle
            const saveBtn = card.querySelector(".save");
            if (saveBtn) {
                saveBtn.addEventListener("click", e => {
                    e.stopPropagation();
                    const list = loadBookmarks();
                    const exists = list.find(x => x.id === data.id);
                    if (exists) {
                        // remove locally
                        const filtered = list.filter(x => x.id !== data.id);
                        saveBookmarks(filtered);
                        // remove on server (best-effort)
                        try { removeSavedFromServer(data.id); } catch (e) { }
                    } else {
                        list.push(data);
                        saveBookmarks(list);
                        // add to server (best-effort)
                        try { addSavedToServer(data); } catch (e) { }
                    }
                    updateBookmarksCount();
                    updateSaveButtons();
                });
            }

            // share
            const shareBtn = card.querySelector(".share");
            if (shareBtn) {
                shareBtn.addEventListener("click", e => {
                    e.stopPropagation();
                    if (navigator.share) {
                        navigator.share({ title: data.title, text: data.summary, url: data.url });
                    } else {
                        window.open(data.url || data.id, "_blank");
                    }
                });
            }

            // modal click
            card.addEventListener("click", () => openModal(data));
            return card;
        }

        // -------- MODAL --------
        const modal = document.getElementById("modalOverlay");
        const closeModalBtn = document.getElementById("modalClose");

        function openModal(data) {
            document.getElementById("modalThumb").src = data.image || imgUrl(Math.random() * 1000);
            document.getElementById("modalHeadline").textContent = data.title;
            document.getElementById("modalSummary").textContent = data.summary;
            document.getElementById("modalSource").textContent = data.source;
            document.getElementById("modalMeta").textContent = new Date(data.time).toLocaleString();
            modal.style.display = "flex";
            document.body.style.overflow = "hidden";

            // -------- AI SUMMARIZATION CALL --------
            const aiBox = document.getElementById("aiSummary");
            aiBox.textContent = "⏳ Generating AI summary...";

            fetch(`${API_BASE}/summarize`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: data.summary })
            })
                .then(res => res.json())
                .then(json => aiBox.textContent = "🧠 AI Summary: " + json.summary)
                .catch(() => aiBox.textContent = "⚠ AI Summary unavailable");
        }

        if (closeModalBtn) {
            closeModalBtn.addEventListener("click", () => {
                if (modal) modal.style.display = "none";
                document.body.style.overflow = "";
            });
        }

        // -------- TO TOP BUTTON --------
        const toTopBtn = document.getElementById("toTop");

        window.addEventListener("scroll", () => {
            try {
                if (toTopBtn) {
                    if (window.pageYOffset > 300) {
                        toTopBtn.classList.add("show");
                    } else {
                        toTopBtn.classList.remove("show");
                    }
                }
            } catch (e) { console.error(e); }
        });

        if (toTopBtn) {
            toTopBtn.addEventListener("click", () => {
                window.scrollTo({ top: 0, behavior: "smooth" });
            });
        }

        // -------- MODAL CLOSE ON OVERLAY CLICK --------
        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) {
                    modal.style.display = "none";
                    document.body.style.overflow = "";
                }
            });
        }

        // -------- FILTERS --------
        function applyFilters() {
            const cards = document.querySelectorAll(".card");
            cards.forEach(card => {
                const txt = (card.dataset.title + " " + card.dataset.summary).toLowerCase();
                const matchSearch = txt.includes(currentSearch);
                const matchCategory = currentCategory === "All" || card.dataset.category === currentCategory;
                card.style.display = matchSearch && matchCategory ? "" : "none";
            });
        }

        document.getElementById("search")?.addEventListener("input", e => {
            currentSearch = e.target.value.toLowerCase();
            applyFilters();
        });

        document.querySelectorAll("#categoryStrip .chip")?.forEach(chip =>
            chip.addEventListener("click", () => {
                currentCategory = chip.dataset.cat;
                document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
                chip.classList.add("active");
                applyFilters();
            })
        );

        // -------- NAV --------
        document.querySelectorAll(".nav-links a").forEach(link => {
            link.addEventListener("click", e => {
                e.preventDefault();
                const page = link.textContent.trim().toLowerCase();
                if (page === "home") render(allItems);
                if (page === "trending") render([...allItems].sort((a, b) => b.confidence.localeCompare(a.confidence)));
                if (page === "bookmarks") render(loadBookmarks());
                if (page === "profile") {
                    // If a user is signed in (saved by the login page), go to profile view,
                    // otherwise send them to the login page.
                    let cur = null;
                    try {
                        cur = JSON.parse(localStorage.getItem("newsly_current_user") || "null");
                    } catch (e) {
                        cur = null;
                    }
                    const token = localStorage.getItem("newsly_jwt_token");
                    if (cur && token) {
                        window.location.href = "profile.html";
                    } else {
                        window.location.href = "login.html";
                    }
                }
            });
        });

        // Update header/sidebar login buttons visibility based on auth state
        updateAuthUI();
        // Refresh saved count from backend so it reflects server state on page reload
        refreshSavedFromServer();

        // -------- RENDER --------
        function updateBookmarksCount() {
            const el = document.getElementById("savedCount");
            if (el) el.textContent = `${loadBookmarks().length} saved`;
        }

        // Fetch saved items from backend on load and update localStorage/UI
        async function refreshSavedFromServer() {
            try {
                const res = await fetch(`${API_BASE}/saved`);
                if (!res.ok) return;
                const items = await res.json();
                if (Array.isArray(items)) {
                    // write server-saved list into localStorage so UI reflects server state
                    saveBookmarks(items);
                    updateBookmarksCount();
                    updateSaveButtons();
                }
            } catch (err) {
                // silent fail — keep client-side saved items if server unavailable
                console.warn('refreshSavedFromServer failed', err && err.message ? err.message : err);
            }
        }

        function updateSaveButtons() {
            document.querySelectorAll(".action.save span:last-child").forEach(label => {
                const card = label.closest(".card");
                const id = card?.dataset.id;
                label.textContent = isBookmarked(id) ? t("action.saved") : t("action.save");
            });
        }

        function render(list) {
            feed.innerHTML = "";
            if (!Array.isArray(list) || list.length === 0) {
                feed.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">No articles found</div>';
                debugMsg('render: list empty or not array');
                return;
            }

            let appended = 0;
            list.forEach((item, idx) => {
                try {
                    const card = createCard(item);
                    feed.appendChild(card);
                    appended++;
                } catch (err) {
                    console.error('createCard/render error for item', idx, err);
                    debugMsg(`createCard error at index ${idx}: ${err && err.message ? err.message : err}`);
                }
            });

            updateBookmarksCount();
            debugMsg(`render: list.length=${list.length}, appended=${appended}`);
        }

        // -------- LOAD NEWS FIRST TIME --------
        const sentinel = document.getElementById("sentinel");
        loadRealNews().then(news => {
            allItems = news;
            render(allItems);
            sentinel.style.display = "none";
        }).catch(() => {
            feed.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted)">Failed to load news. Please try again later.</div>';
            sentinel.style.display = "none";
        });

        // -------- SYNC HELPERS FOR SAVED ITEMS --------
        async function addSavedToServer(item) {
            try {
                const url = `${API_BASE}/saved`;
                await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(item)
                });
            } catch (e) {
                console.warn('addSavedToServer error', e && e.message ? e.message : e);
            }
        }

        async function removeSavedFromServer(id) {
            try {
                const url = `${API_BASE}/saved/${encodeURIComponent(id)}`;
                await fetch(url, { method: 'DELETE' });
            } catch (e) {
                console.warn('removeSavedFromServer error', e && e.message ? e.message : e);
            }
        }

        // end of init try
    } catch (err) {
        console.error('App init error', err);
        try { debugMsg('App init error: ' + (err && err.message ? err.message : err)); } catch (e) { }
    }

});
