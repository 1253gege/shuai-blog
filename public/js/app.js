'use strict';

(function () {
  /* ============================== DOM 与通用工具 ============================== */
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const app = $('#app');
  const icon = (name, className = 'icon') =>
    `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;

  function escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    if (options.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const response = await fetch(path, {
      ...options,
      headers,
      credentials: 'same-origin',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      throw { error: payload?.error || `请求失败（${response.status}）`, status: response.status };
    }
    return payload;
  }

  function toast(message, type = 'success') {
    const region = $('#toast-region');
    if (!region) return;
    const item = document.createElement('div');
    item.className = `toast toast--${type}`;
    item.setAttribute('role', type === 'error' ? 'alert' : 'status');
    item.innerHTML = `<span class="toast__icon">${icon(type === 'error' ? 'x' : 'heart')}</span>` +
      `<span class="toast__message">${escapeHtml(message)}</span>` +
      `<button class="icon-button toast__close" type="button" aria-label="关闭提示">${icon('x')}</button>`;
    region.append(item);
    const remove = () => {
      item.classList.add('is-leaving');
      window.setTimeout(() => item.remove(), 220);
    };
    item.querySelector('.toast__close').addEventListener('click', remove, { once: true });
    window.setTimeout(remove, 3600);
  }

  function relativeTime(value) {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return '刚刚';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
    if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} 天前`;
    return formatDate(value);
  }

  function formatDate(value, style = 'long') {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const options = style === 'short'
      ? { year: 'numeric', month: 'short', day: 'numeric' }
      : { year: 'numeric', month: 'long', day: 'numeric' };
    return new Intl.DateTimeFormat('zh-CN', options).format(date);
  }

  function readingTime(minutes) {
    const count = Math.max(1, Number(minutes) || 1);
    return `约 ${count} 分钟`;
  }

  function debounce(callback, delay = 260) {
    let timer = 0;
    return (...args) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => callback(...args), delay);
    };
  }

  function safeImageUrl(value) {
    const url = String(value || '').trim();
    if (/^https?:\/\//i.test(url) || (/^\/(?!\/)/.test(url) && !/[\u0000-\u0020\\]/.test(url))) {
      return url;
    }
    return '';
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightedText(value, query) {
    const text = String(value ?? '');
    const keyword = String(query || '').trim();
    if (!keyword) return escapeHtml(text);
    const pattern = new RegExp(escapeRegExp(keyword), 'gi');
    let cursor = 0;
    let result = '';
    for (const match of text.matchAll(pattern)) {
      const index = match.index;
      result += escapeHtml(text.slice(cursor, index));
      result += `<mark class="search-highlight">${escapeHtml(match[0])}</mark>`;
      cursor = index + match[0].length;
    }
    return result + escapeHtml(text.slice(cursor));
  }

  const coverMap = {
    violet: 'cover-cream',
    rose: 'cover-milk',
    cyan: 'cover-apricot',
    amber: 'cover-caramel',
    cream: 'cover-cream',
    apricot: 'cover-apricot',
    caramel: 'cover-caramel',
    milk: 'cover-milk',
  };
  const coverClass = (cover) => coverMap[cover] || 'cover-cream';
  const shortDate = (post) => formatDate(post.publishedAt || post.createdAt, 'short');
  const postHref = (post) => `#/post/${encodeURIComponent(post.slug || '')}`;
  const pluralCount = (count, singular, plural = `${singular}`) => `${Number(count) || 0} ${Number(count) === 1 ? singular : plural}`;

  function debounceStore(key, fallback) {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? fallback : stored;
    } catch {
      return fallback;
    }
  }

  /* ============================== 主题、导航与全局交互 ============================== */
  const themeToggle = $('.theme-toggle');
  const mobileDrawer = $('#mobile-drawer');
  const menuToggle = $('#menu-toggle');
  const drawerBackdrop = $('#drawer-backdrop');
  const siteSearch = $('#site-search');
  const searchInput = $('#site-search-input');
  const backToTop = $('#back-to-top');
  const progressBar = $('#reading-progress-bar');
  const mediaDark = window.matchMedia('(prefers-color-scheme: dark)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let isArticleRoute = false;
  let currentRoute = { name: 'home', params: {} };
  let routeSequence = 0;
  let routeCleanups = [];
  let revealObserver = null;
  let lightboxItems = [];
  let lightboxIndex = 0;
  let lightboxReturnFocus = null;
  let siteStatsPromise = null;

  function applyTheme(theme, persist = false) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    if (themeToggle) themeToggle.setAttribute('aria-pressed', String(isDark));
    if (persist) {
      try {
        localStorage.setItem('shuai-blog-theme', isDark ? 'dark' : 'light');
      } catch {
        // Storage can be unavailable in private browsing contexts.
      }
    }
  }

  function initializeTheme() {
    const saved = debounceStore('shuai-blog-theme', '');
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (mediaDark.matches ? 'dark' : 'light'));
    themeToggle?.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
    });
    mediaDark.addEventListener?.('change', (event) => {
      if (debounceStore('shuai-blog-theme', '') === '') applyTheme(event.matches ? 'dark' : 'light');
    });
  }

  function setDrawerOpen(open) {
    if (!mobileDrawer || !menuToggle || !drawerBackdrop) return;
    const wasOpen = menuToggle.getAttribute('aria-expanded') === 'true';
    mobileDrawer.classList.toggle('is-open', open);
    mobileDrawer.setAttribute('aria-hidden', String(!open));
    mobileDrawer.inert = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
    drawerBackdrop.hidden = !open;
    drawerBackdrop.classList.toggle('is-open', open);
    document.body.classList.toggle('drawer-open', open);
    if (open) $('.drawer-close', mobileDrawer)?.focus();
    else if (wasOpen) menuToggle.focus({ preventScroll: true });
  }

  function setSearchOpen(open) {
    if (!siteSearch) return;
    siteSearch.hidden = !open;
    $('.nav-search-trigger')?.setAttribute('aria-expanded', String(open));
    if (open) searchInput?.focus();
  }

  function updateScrollChrome() {
    $('#site-header')?.classList.toggle('scrolled', window.scrollY > 18);
    backToTop?.classList.toggle('is-visible', window.scrollY > 480);
    if (!progressBar) return;
    if (!isArticleRoute) {
      progressBar.style.width = '0%';
      return;
    }
    const article = $('.markdown-body', app);
    if (!article) {
      progressBar.style.width = '0%';
      return;
    }
    const top = article.getBoundingClientRect().top + window.scrollY;
    const end = top + article.offsetHeight - window.innerHeight;
    const progress = end <= top ? 1 : Math.min(1, Math.max(0, (window.scrollY - top) / (end - top)));
    progressBar.style.width = `${Math.round(progress * 1000) / 10}%`;
  }

  function setActiveNavigation(routeName) {
    const active = routeName === 'post' ? 'home' : routeName;
    $$('.nav-link[data-route]').forEach((link) => {
      const selected = link.dataset.route === active;
      link.classList.toggle('is-active', selected);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function setFooterYear() {
    const year = $('#current-year');
    if (year) year.textContent = String(new Date().getFullYear());
    const copyright = $('.copyright');
    if (copyright && !$('#running-days', copyright)) {
      copyright.append(document.createTextNode(' · 已运行 '));
      const running = document.createElement('span');
      running.id = 'running-days';
      running.textContent = '0';
      copyright.append(running, document.createTextNode(' 天'));
    }
    const github = $('.footer-links a[aria-label="GitHub"]');
    if (github) github.href = 'https://github.com/1253gege';
  }

  async function loadSiteStats() {
    if (!siteStatsPromise) siteStatsPromise = api('/api/stats');
    try {
      const stats = await siteStatsPromise;
      const running = $('#running-days');
      if (running) running.textContent = String(stats.runningDays ?? 0);
      return stats;
    } catch {
      return null;
    }
  }

  function initializeReveals(scope = app) {
    if (!scope) return;
    const elements = $$('.reveal:not(.revealed)', scope);
    if (reducedMotion.matches || !('IntersectionObserver' in window)) {
      elements.forEach((element) => element.classList.add('revealed'));
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('revealed');
            observer.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -42px 0px', threshold: 0.08 });
    }
    elements.forEach((element) => revealObserver.observe(element));
  }

  function registerCleanup(cleanup) {
    routeCleanups.push(cleanup);
  }

  function clearRoute() {
    routeCleanups.forEach((cleanup) => cleanup());
    routeCleanups = [];
    if (revealObserver) $$('.reveal', app).forEach((element) => revealObserver.unobserve(element));
  }

  /* ============================== 首页 ============================== */
  const homeMessages = [
    '记录每一次探索，也珍藏日常里的小发现。',
    '把复杂的问题拆开，一步一步找到答案。',
    '写代码、做设计，也认真感受生活。',
  ];

  function renderHomeSkeletons(count = 6) {
    return Array.from({ length: count }, () =>
      '<article class="skeleton-card" aria-hidden="true"><div class="skeleton skeleton-card__cover"></div>' +
      '<div class="skeleton-card__body"><div class="skeleton skeleton-card__date"></div>' +
      '<div class="skeleton skeleton-card__title"></div><div class="skeleton skeleton-card__line"></div>' +
      '<div class="skeleton skeleton-card__line skeleton-card__line--short"></div>' +
      '<div class="skeleton-card__tags"><span class="skeleton skeleton-card__tag"></span>' +
      '<span class="skeleton skeleton-card__tag"></span></div></div></article>').join('');
  }

  function renderHomeShell() {
    app.innerHTML = `<div class="home-page page-transition">
      <section class="hero reveal" aria-labelledby="hero-title">
        <div class="hero__content">
          <p class="hero__greeting">你好，欢迎来坐坐</p>
          <h1 class="hero__title" id="hero-title">我是 <strong>Shuai</strong><br>这里是我的小小世界</h1>
          <p class="hero__subtitle"><span id="hero-typed-text"></span><span class="type-cursor" aria-hidden="true"></span></p>
          <div class="hero__actions"><a class="github-button" href="https://github.com/1253gege" target="_blank" rel="noopener noreferrer">${icon('github')}<span>GitHub</span>${icon('external-link', 'icon icon--small')}</a></div>
          <div class="hero__stats" id="hero-stats" aria-label="站点统计">
            ${[['文章', 'postCount'], ['评论', 'commentCount'], ['阅读', 'totalViews'], ['获赞', 'totalLikes']].map(([label, key]) =>
              `<div class="stat"><span class="stat__number" data-stat="${key}">0</span><span class="stat__label">${label}</span></div>`).join('')}
          </div>
        </div>
        <div class="hero__visual" aria-hidden="true"><div class="hero__portrait">S</div>
          <span class="hero__sparkle hero__sparkle--one">${icon('bookmark')}</span><span class="hero__sparkle hero__sparkle--two">${icon('heart')}</span>
        </div>
      </section>
      <section class="home-posts" aria-labelledby="posts-heading">
        <div class="home-toolbar">
          <div class="filter-bar" id="home-filters" aria-label="按标签筛选"><button class="filter-chip is-active" type="button" data-home-tag="">全部</button></div>
          <label class="search-box"><span class="sr-only">筛选文章</span>${icon('search')}<input id="home-search" type="search" placeholder="搜一搜文章…" autocomplete="off"><kbd>/</kbd><button class="search-clear" type="button" aria-label="清空搜索" hidden>${icon('x')}</button></label>
        </div>
        <div class="section-heading"><div><span class="eyebrow">LATEST NOTES</span><h2 id="posts-heading">最近写下的</h2><p>一些实践、观察，还有慢慢想明白的事。</p></div><a class="section-link" href="#/archive">浏览归档 ${icon('chevron-right')}</a></div>
        <div class="post-grid" id="home-post-grid" aria-live="polite">${renderHomeSkeletons()}</div>
        <p class="load-more-status" id="home-status" aria-live="polite">正在整理文章…</p>
        <div class="load-more-wrap" id="home-load-more" hidden><button class="button button--secondary" type="button" data-home-more>加载更多</button></div>
      </section>
    </div>`;
    initializeReveals();
    startTypewriter($('#hero-typed-text'));
  }

  function startTypewriter(target) {
    if (!target) return;
    if (reducedMotion.matches) {
      target.textContent = homeMessages[0];
      return;
    }
    let messageIndex = 0;
    let characterIndex = 0;
    let removing = false;
    let timer = 0;
    const tick = () => {
      const message = homeMessages[messageIndex];
      characterIndex += removing ? -1 : 1;
      target.textContent = message.slice(0, characterIndex);
      let delay = removing ? 33 : 58;
      if (!removing && characterIndex >= message.length) {
        removing = true;
        delay = 1700;
      } else if (removing && characterIndex <= 0) {
        removing = false;
        messageIndex = (messageIndex + 1) % homeMessages.length;
        delay = 280;
      }
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, 180);
    registerCleanup(() => window.clearTimeout(timer));
  }

  function animateNumber(element, targetValue) {
    const target = Math.max(0, Number(targetValue) || 0);
    if (reducedMotion.matches) {
      element.textContent = target.toLocaleString('zh-CN');
      return;
    }
    const start = performance.now();
    const duration = 760;
    const frame = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      element.textContent = Math.round(target * eased).toLocaleString('zh-CN');
      if (progress < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  function renderHomeFilters(tags, selected) {
    const filterBar = $('#home-filters');
    if (!filterBar) return;
    const items = Array.isArray(tags) ? tags : [];
    filterBar.innerHTML = `<button class="filter-chip${selected ? '' : ' is-active'}" type="button" data-home-tag="">全部</button>` +
      items.map(({ name, count }) => `<button class="filter-chip${selected === name ? ' is-active' : ''}" type="button" data-home-tag="${escapeHtml(name)}">${escapeHtml(name)} <span class="count">${Number(count) || 0}</span></button>`).join('');
  }

  function renderPostCard(post, query = '') {
    const tags = (post.tags || []).map((tag) =>
      `<button class="tag-pill" type="button" data-home-tag="${escapeHtml(tag)}" aria-label="筛选标签 ${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join('');
    const image = safeImageUrl(post.coverImage || post.coverUrl || '');
    const coverImage = image ? `<img class="post-card__cover-image" src="${escapeHtml(image)}" alt="" loading="lazy">` : '';
    const pin = post.pinned ? `<span class="pinned-badge">${icon('pin')}置顶</span>` : '';
    const title = highlightedText(post.title, query);
    return `<article class="post-card reveal${post.pinned ? ' post-card--featured' : ''}" data-post-slug="${escapeHtml(post.slug)}" tabindex="0">
      <a class="post-card__cover ${coverClass(post.cover)}" href="${escapeHtml(postHref(post))}" aria-label="阅读 ${escapeHtml(post.title)}">${coverImage}<span class="post-card__cover-kicker">NOTES / ${escapeHtml(String(post.createdAt || '').slice(0, 4))}</span><h3 class="post-card__cover-title">${title}</h3></a>
      <div class="post-card__body"><div class="post-card__topline"><time class="post-card__date" datetime="${escapeHtml(post.createdAt)}">${escapeHtml(shortDate(post))}</time>${pin}</div>
        <h3 class="post-card__title"><a href="${escapeHtml(postHref(post))}">${title}</a></h3>
        <p class="post-card__summary">${highlightedText(post.summary, query)}</p>
        <div class="post-card__footer"><div class="post-card__tags">${tags}</div>
          <div class="post-card__meta"><span class="meta-item" title="阅读时长">${icon('clock')}${escapeHtml(readingTime(post.readingMinutes))}</span><span class="meta-item" title="阅读量">${icon('eye')}${Number(post.views) || 0}</span><span class="meta-item" title="点赞数">${icon('heart')}${Number(post.likes) || 0}</span></div>
        </div>
      </div>
    </article>`;
  }

  function createHomeState(sequence) {
    return { sequence, page: 1, pageSize: 9, total: 0, posts: [], tags: [], tag: '', query: '', loading: false, request: 0 };
  }

  let homeState = null;

  function homeListUrl(state, page) {
    const params = new URLSearchParams({ page: String(page), pageSize: String(state.pageSize) });
    if (state.tag) params.set('tag', state.tag);
    if (state.query.trim()) params.set('q', state.query.trim());
    return `/api/posts?${params}`;
  }

  function renderHomeResults(state) {
    const grid = $('#home-post-grid');
    const status = $('#home-status');
    const more = $('#home-load-more');
    if (!grid || !status || !more) return;
    renderHomeFilters(state.tags, state.tag);
    if (state.posts.length) {
      grid.innerHTML = state.posts.map((post) => renderPostCard(post, state.query)).join('');
      status.textContent = state.loading ? '正在加载更多…' : `${state.posts.length} / ${state.total} 篇文章`;
      more.hidden = !state.loading && state.posts.length >= state.total;
      const button = $('[data-home-more]', more);
      if (button) {
        button.disabled = state.loading;
        button.textContent = state.loading ? '正在加载…' : '加载更多';
      }
    } else if (state.loading) {
      grid.innerHTML = renderHomeSkeletons(6);
      status.textContent = '正在整理文章…';
      more.hidden = true;
    } else {
      grid.innerHTML = `<div class="empty-state"><span class="empty-state__icon">${icon('search')}</span><h3>没有找到匹配的文章</h3><p>试试其他关键词，或清除标签筛选。</p><button class="button button--quiet" type="button" data-home-clear>清除筛选</button></div>`;
      status.textContent = '0 篇文章';
      more.hidden = true;
    }
    initializeReveals(grid);
  }

  async function fetchHomePage(state, append = false) {
    if (!state || state.sequence !== routeSequence || (append && state.loading)) return;
    state.loading = true;
    const request = ++state.request;
    const requestedPage = append ? state.page + 1 : 1;
    if (!append) {
      state.page = 1;
      state.posts = [];
      state.total = 0;
    }
    renderHomeResults(state);
    try {
      const result = await api(homeListUrl(state, requestedPage));
      if (state.sequence !== routeSequence || state.request !== request) return;
      state.tags = result.tags || [];
      state.total = Number(result.total) || 0;
      state.page = requestedPage;
      state.posts = append ? [...state.posts, ...(result.posts || [])] : (result.posts || []);
    } catch (error) {
      if (state.sequence !== routeSequence || state.request !== request) return;
      if (append) toast(error.error || '加载更多文章失败', 'error');
      else {
        const grid = $('#home-post-grid');
        if (grid) grid.innerHTML = `<div class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h3>文章暂时无法加载</h3><p>${escapeHtml(error.error || '请稍后重试。')}</p><button class="button button--secondary" type="button" data-home-retry>重新加载</button></div>`;
      }
    } finally {
      if (state.sequence === routeSequence && state.request === request) {
        state.loading = false;
        renderHomeResults(state);
      }
    }
  }

  function renderHome(sequence) {
    homeState = createHomeState(sequence);
    renderHomeShell();
    fetchHomePage(homeState);
    loadSiteStats().then((stats) => {
      if (!stats || sequence !== routeSequence || currentRoute.name !== 'home') return;
      $$('[data-stat]', app).forEach((element) => animateNumber(element, stats[element.dataset.stat]));
    });
    const input = $('#home-search');
    const updateQuery = debounce((value) => {
      if (sequence !== routeSequence || !homeState) return;
      homeState.query = value;
      fetchHomePage(homeState);
    }, 300);
    input?.addEventListener('input', () => {
      const clear = $('.search-clear', input.parentElement);
      if (clear) clear.hidden = !input.value;
      updateQuery(input.value);
    });
    $('.search-clear', input?.parentElement)?.addEventListener('click', () => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    registerCleanup(() => updateQuery.cancel?.());
  }

  /* ============================== 文章详情、TOC 与评论 ============================== */
  function readLiked(type, id) {
    try {
      const values = JSON.parse(localStorage.getItem(`shuai-liked-${type}`) || '[]');
      return Array.isArray(values) && values.includes(id);
    } catch {
      return false;
    }
  }

  function markLiked(type, id) {
    try {
      const key = `shuai-liked-${type}`;
      const values = JSON.parse(localStorage.getItem(key) || '[]');
      const ids = Array.isArray(values) ? values : [];
      if (!ids.includes(id)) localStorage.setItem(key, JSON.stringify([...ids, id]));
    } catch {
      // The API still enforces duplicate likes if storage is unavailable.
    }
  }

  function articleMeta(post) {
    return `<span class="meta-item">${icon('calendar')}<time datetime="${escapeHtml(post.createdAt)}">${escapeHtml(formatDate(post.createdAt))}</time></span>` +
      `<span class="meta-item">${icon('clock')}${escapeHtml(readingTime(post.readingMinutes))}</span>` +
      `<span class="meta-item">${icon('eye')}${Number(post.views) || 0} 次阅读</span>`;
  }

  function renderArticle(post, comments, slug) {
    const tags = (post.tags || []).map((tag) => `<a class="tag-pill" href="#/tags?tag=${encodeURIComponent(tag)}">${escapeHtml(tag)}</a>`).join('');
    const image = safeImageUrl(post.coverImage || post.coverUrl || '');
    const coverImage = image ? `<img class="article-cover__image" src="${escapeHtml(image)}" alt="" fetchpriority="high">` : '';
    const toc = (post.toc || []).map((item) => `<li class="toc-level-${Number(item.level) || 2}"><a href="#${escapeHtml(item.id)}" data-toc-id="${escapeHtml(item.id)}">${escapeHtml(item.text)}</a></li>`).join('');
    const markdown = typeof post.contentHtml === 'string'
      ? post.contentHtml
      : (window.BlogMarkdown?.renderMarkdown(post.content || '') || `<p>${escapeHtml(post.content || '')}</p>`);
    const related = (post.related || []).map((item) => renderPostCard(item)).join('');
    app.innerHTML = `<div class="article-page page-transition" data-article-slug="${escapeHtml(slug)}">
      <div class="article-topbar"><a class="back-link" href="#/">${icon('chevron-left')}回到首页</a><span class="muted">${escapeHtml(relativeTime(post.updatedAt || post.createdAt))} 更新</span></div>
      <section class="article-cover ${coverClass(post.cover)} reveal">${coverImage}<span class="post-card__cover-kicker">SHUAI / JOURNAL</span><h1 class="article-cover__title">${escapeHtml(post.title)}</h1></section>
      <header class="article-header reveal"><h1 class="article-header__title">${escapeHtml(post.title)}</h1>
        ${post.summary ? `<p class="article-header__summary">${escapeHtml(post.summary)}</p>` : ''}
        <div class="article-header__meta">${articleMeta(post)}<span class="post-card__tags">${tags}</span></div>
      </header>
      <div class="article-layout">
        <div class="article-main-column"><article class="article-content glass-card reveal"><div class="markdown-body">${markdown}</div>
          <div class="article-actions"><div class="article-actions__left"><button class="like-button${readLiked('posts', slug) ? ' is-active' : ''}" type="button" data-post-like="${escapeHtml(slug)}" aria-pressed="${readLiked('posts', slug)}">${icon('heart')}<span>喜欢</span><span class="like-count">${Number(post.likes) || 0}</span></button></div>
            <div class="article-actions__right"><button class="button button--quiet" type="button" data-share>${icon('share')}分享文章</button></div></div>
        </article>
          ${renderPostNavigation(post.prev, post.next)}
          ${related ? `<section class="related-section reveal"><div class="section-heading"><div><span class="eyebrow">KEEP READING</span><h2>你可能也喜欢</h2></div></div><div class="post-grid">${related}</div></section>` : ''}
          ${renderCommentsSection(comments)}
        </div>
        <aside class="article-sidebar"><section class="toc-card glass-card reveal"><h2 class="toc-card__title">${icon('file-text')}本文目录</h2>${toc ? `<ol class="toc-list">${toc}</ol>` : '<p class="muted">这篇文章没有目录。</p>'}</section></aside>
      </div>
    </div>`;
    initializeReveals();
    prepareCodeBlocks();
    setupTocObserver();
    isArticleRoute = true;
    updateScrollChrome();
    loadArticleImages();
    setupComments(slug, comments);
  }

  function renderPostNavigation(previous, next) {
    if (!previous && !next) return '';
    const item = (post, direction, label) => post
      ? `<a class="post-navigation__item${direction === 'next' ? ' post-navigation__item--next' : ''}" href="${escapeHtml(postHref(post))}"><span class="post-navigation__label">${direction === 'previous' ? icon('chevron-left') : ''}${label}${direction === 'next' ? icon('chevron-right') : ''}</span><span class="post-navigation__title">${escapeHtml(post.title)}</span></a>`
      : '<span></span>';
    return `<nav class="post-navigation" aria-label="相邻文章">${item(previous, 'previous', '上一篇')}${item(next, 'next', '下一篇')}</nav>`;
  }

  function renderCommentsSection(comments) {
    const total = comments.reduce((sum, comment) => sum + 1 + (comment.replies?.length || 0), 0);
    return `<section class="comments-section reveal" id="comments"><div class="comments-section__heading"><h2>留下一条评论</h2><span class="comments-section__count" id="comment-count">${total} 条评论</span></div>
      <form class="comment-form glass-card" id="comment-form" novalidate>
        <div class="form-row"><div class="field"><label for="comment-name">昵称</label><input class="input" id="comment-name" name="name" maxlength="30" required autocomplete="name" placeholder="怎么称呼你"><span class="field-error" data-error-for="name"></span></div>
          <div class="field"><span class="field-label">回复对象</span><p class="form-help" id="comment-reply-note">公开评论，友善交流。</p></div></div>
        <div class="field"><label for="comment-content">评论内容</label><textarea class="input" id="comment-content" name="content" maxlength="500" required placeholder="写下你的想法…"></textarea><span class="field-error" data-error-for="content"></span></div>
        <div class="form-actions"><span class="form-help">最多 500 字</span><div class="form-actions__end"><button class="button button--quiet" type="button" data-cancel-reply hidden>取消回复</button><button class="button button--primary" type="submit">${icon('send')}发表</button></div></div>
      </form>
      <ul class="comment-list" id="comment-list">${renderComments(comments)}</ul>
    </section>`;
  }

  function renderCommentBody(comment, rootId = comment.id, nested = false) {
    const author = escapeHtml(comment.name);
    const id = escapeHtml(comment.id);
    const parent = escapeHtml(rootId);
    return `<li class="${nested ? 'comment-reply' : 'comment-card'}" data-comment-id="${id}">
      ${nested ? '' : `<span class="avatar" aria-hidden="true">${escapeHtml(String(comment.name || '?').slice(0, 1))}</span>`}
      <div class="comment-card__content"><div class="comment-card__top"><span class="comment-card__name">${author}</span><time class="comment-card__date" datetime="${escapeHtml(comment.createdAt)}" title="${escapeHtml(formatDate(comment.createdAt))}">${escapeHtml(relativeTime(comment.createdAt))}</time></div>
        <p class="comment-card__body">${escapeHtml(comment.content)}</p><div class="comment-card__actions"><button class="text-action" type="button" data-comment-reply="${parent}" data-reply-name="${author}">${icon('message')}回复</button><button class="text-action${readLiked('comments', comment.id) ? ' is-active' : ''}" type="button" data-comment-like="${id}" aria-pressed="${readLiked('comments', comment.id)}">${icon('heart')}<span>${Number(comment.likes) || 0}</span></button></div></div>
    </li>`;
  }

  function renderComments(comments) {
    if (!comments.length) return '<li class="empty-state"><h3>还没有评论</h3><p>欢迎成为第一个分享想法的人。</p></li>';
    return comments.map((comment) => `<li class="comment-thread">${renderCommentBody(comment)}${comment.replies?.length
      ? `<ul class="comment-replies">${comment.replies.map((reply) => renderCommentBody(reply, comment.id, true)).join('')}</ul>` : ''}</li>`).join('');
  }

  let detailState = null;

  function setupComments(slug, comments) {
    detailState = { slug, comments, replyingTo: null, submitting: false };
    const form = $('#comment-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!detailState || detailState.slug !== slug || detailState.submitting) return;
      const nameInput = $('#comment-name', form);
      const contentInput = $('#comment-content', form);
      const name = nameInput.value.trim();
      const content = contentInput.value.trim();
      const nameError = $('[data-error-for="name"]', form);
      const contentError = $('[data-error-for="content"]', form);
      nameError.textContent = name ? '' : '请填写昵称。';
      contentError.textContent = content ? '' : '请填写评论内容。';
      nameInput.setAttribute('aria-invalid', String(!name));
      contentInput.setAttribute('aria-invalid', String(!content));
      if (!name || !content) return;
      detailState.submitting = true;
      const submit = $('button[type="submit"]', form);
      submit.disabled = true;
      try {
        const body = { name, content };
        if (detailState.replyingTo) body.parentId = detailState.replyingTo.id;
        const created = await api(`/api/posts/${encodeURIComponent(slug)}/comments`, { method: 'POST', body });
        if (detailState.slug !== slug) return;
        if (created.parentId) {
          const parent = detailState.comments.find((comment) => comment.id === created.parentId);
          if (parent) parent.replies = [...(parent.replies || []), created];
        } else {
          detailState.comments.unshift({ ...created, replies: [] });
        }
        $('#comment-list').innerHTML = renderComments(detailState.comments);
        $('#comment-count').textContent = `${detailState.comments.reduce((sum, comment) => sum + 1 + (comment.replies?.length || 0), 0)} 条评论`;
        contentInput.value = '';
        detailState.replyingTo = null;
        updateReplyNote();
        toast('评论已发表');
      } catch (error) {
        toast(error.error || '评论发表失败，请稍后重试。', 'error');
      } finally {
        if (detailState?.slug === slug) {
          detailState.submitting = false;
          submit.disabled = false;
        }
      }
    });
  }

  function updateReplyNote() {
    const note = $('#comment-reply-note');
    const cancel = $('[data-cancel-reply]');
    if (!detailState || !note) return;
    note.textContent = detailState.replyingTo ? `正在回复 ${detailState.replyingTo.name}` : '公开评论，友善交流。';
    if (cancel) cancel.hidden = !detailState.replyingTo;
  }

  async function loadArticle(slug, sequence) {
    isArticleRoute = true;
    app.innerHTML = `<div class="page-transition"><div class="article-cover ${coverClass('cream')} skeleton" aria-hidden="true"></div><div class="article-header"><div class="skeleton" style="height:42px;max-width:520px;margin:0 auto"></div><div class="skeleton" style="height:16px;max-width:390px;margin:18px auto"></div></div><div class="article-layout"><div class="article-content glass-card">${renderHomeSkeletons(1)}</div><aside class="article-sidebar"><div class="toc-card glass-card skeleton" style="height:220px"></div></aside></div></div>`;
    try {
      const [post, commentResult] = await Promise.allSettled([
        api(`/api/posts/${encodeURIComponent(slug)}`),
        api(`/api/posts/${encodeURIComponent(slug)}/comments`),
      ]);
      if (sequence !== routeSequence) return;
      if (post.status === 'rejected') {
        if (post.reason?.status === 404) renderNotFound('这篇文章没有找到', '文章可能已被移动或删除。');
        else renderRequestError(post.reason?.error || '文章暂时无法加载，请稍后重试。', `#/post/${encodeURIComponent(slug)}`);
        return;
      }
      const comments = commentResult.status === 'fulfilled' && Array.isArray(commentResult.value) ? commentResult.value : [];
      renderArticle(post.value, comments, slug);
      if (commentResult.status === 'rejected') toast(commentResult.reason?.error || '评论暂时无法加载。', 'error');
    } catch (error) {
      if (sequence === routeSequence) renderRequestError(error.error || '文章暂时无法加载，请稍后重试。', `#/post/${encodeURIComponent(slug)}`);
    }
  }

  function prepareCodeBlocks() {
    $$('.markdown-body pre', app).forEach((pre) => {
      if (pre.parentElement?.classList.contains('code-block')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'code-block';
      const toolbar = document.createElement('div');
      toolbar.className = 'code-toolbar';
      const language = $('code[class*="language-"]', pre)?.className.match(/language-([\w+-]+)/)?.[1] || 'code';
      const label = document.createElement('span');
      label.textContent = language;
      const button = document.createElement('button');
      button.className = 'code-copy';
      button.type = 'button';
      button.innerHTML = `${icon('copy')}复制`;
      button.addEventListener('click', async () => {
        try {
          await copyText($('code', pre)?.textContent || pre.textContent || '');
          button.lastChild.textContent = '已复制';
          toast('代码已复制');
          window.setTimeout(() => { button.lastChild.textContent = '复制'; }, 1300);
        } catch {
          toast('复制失败，请手动选择代码。', 'error');
        }
      });
      toolbar.append(label, button);
      pre.replaceWith(wrapper);
      wrapper.append(toolbar, pre);
    });
  }

  function setupTocObserver() {
    const links = $$('.toc-list [data-toc-id]', app);
    if (!links.length || !('IntersectionObserver' in window)) return;
    const byId = new Map(links.map((link) => [link.dataset.tocId, link]));
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (!visible) return;
      links.forEach((link) => link.classList.toggle('is-active', link.dataset.tocId === visible.target.id));
    }, { rootMargin: '-105px 0px -65% 0px', threshold: 0 });
    byId.forEach((link, id) => {
      const heading = document.getElementById(id);
      if (heading) observer.observe(heading);
      link.addEventListener('click', (event) => {
        event.preventDefault();
        heading?.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
        if (heading) history.replaceState(null, '', `${location.pathname}${location.search}#${id}`);
      });
    });
    registerCleanup(() => observer.disconnect());
  }

  function loadArticleImages() {
    lightboxItems = $$('.markdown-body img', app).map((image) => ({ src: image.currentSrc || image.src, alt: image.alt || '' }));
  }

  async function copyText(value) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const input = document.createElement('textarea');
    input.value = value;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    if (!copied) throw new Error('Clipboard unavailable');
  }

  function openLightbox(index) {
    const lightbox = $('#lightbox');
    if (!lightbox || !lightboxItems.length) return;
    lightboxIndex = (index + lightboxItems.length) % lightboxItems.length;
    const item = lightboxItems[lightboxIndex];
    $('.lightbox__image', lightbox).src = item.src;
    $('.lightbox__image', lightbox).alt = item.alt;
    $('.lightbox__caption', lightbox).textContent = `${item.alt}${item.alt ? ' · ' : ''}${lightboxIndex + 1} / ${lightboxItems.length}`;
    lightboxReturnFocus = document.activeElement;
    lightbox.hidden = false;
    document.body.classList.add('lightbox-open');
    $('.lightbox__close', lightbox)?.focus();
  }

  function closeLightbox() {
    const lightbox = $('#lightbox');
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.classList.remove('lightbox-open');
    lightboxReturnFocus?.focus?.({ preventScroll: true });
  }

  function stepLightbox(direction) {
    if (!lightboxItems.length) return;
    openLightbox(lightboxIndex + direction);
  }

  /* ============================== 归档、标签、留言板与关于 ============================== */
  function pageIntro(eyebrow, title, description) {
    return `<header class="page-intro reveal"><span class="eyebrow">${escapeHtml(eyebrow)}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></header>`;
  }

  function pageSkeleton(kind = 'card', count = 4) {
    if (kind === 'archive') {
      return `<div class="archive-timeline" aria-label="正在加载归档">${Array.from({ length: count }, () =>
        '<section class="archive-year"><div class="skeleton" style="height:30px;width:140px;margin-bottom:18px"></div>' +
        '<div class="skeleton" style="height:44px;max-width:560px;margin-bottom:9px"></div>' +
        '<div class="skeleton" style="height:44px;max-width:500px"></div></section>').join('')}</div>`;
    }
    if (kind === 'message') {
      return Array.from({ length: count }, () => `<li class="guestbook-card"><span class="skeleton avatar"></span><div style="width:100%"><div class="skeleton" style="height:14px;width:35%;margin:4px 0 14px"></div><div class="skeleton" style="height:48px;width:96%"></div></div></li>`).join('');
    }
    return renderHomeSkeletons(count);
  }

  async function renderArchive(route, sequence) {
    isArticleRoute = false;
    app.innerHTML = `<div class="page-transition">${pageIntro('A YEAR IN NOTES', '文章归档', '按时间回看每一篇记录。')}<div class="archive-layout"><div id="archive-content">${pageSkeleton('archive')}</div><aside class="glass-card about-card"><h2>慢慢回看</h2><p>每篇文章都留着写下它时的上下文，可以从最近的记录开始。</p></aside></div></div>`;
    initializeReveals();
    try {
      const groups = await api('/api/archive');
      if (sequence !== routeSequence) return;
      const target = $('#archive-content');
      if (!Array.isArray(groups) || !groups.length) {
        target.innerHTML = `<section class="empty-state"><span class="empty-state__icon">${icon('archive')}</span><h2>还没有归档文章</h2><p>发布的文章会按年月出现在这里。</p></section>`;
        return;
      }
      target.innerHTML = `<div class="archive-timeline">${groups.map((group) => {
        const year = Number(group.year) || 0;
        const posts = Array.isArray(group.posts) ? group.posts : [];
        return `<section class="archive-year"><h2 class="archive-year__title">${year}<span class="archive-year__count">${Number(group.count) || posts.length} 篇</span></h2>
          <div class="archive-month"><span class="archive-month__label">${String(Number(group.month) || 0).padStart(2, '0')} 月</span><ul class="archive-entry-list">${posts.map((post) => {
            const date = post.publishedAt || post.createdAt;
            return `<li><a class="archive-entry" href="${escapeHtml(postHref(post))}"><span class="archive-entry__title">${escapeHtml(post.title)}</span><time class="archive-entry__date" datetime="${escapeHtml(date)}">${escapeHtml(formatDate(date, 'short'))}</time></a></li>`;
          }).join('')}</ul></div></section>`;
      }).join('')}</div>`;
      initializeReveals($('#archive-content'));
    } catch (error) {
      if (sequence !== routeSequence) return;
      $('#archive-content').innerHTML = `<section class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h2>归档暂时无法加载</h2><p>${escapeHtml(error.error || '请稍后重试。')}</p><button class="button button--secondary" type="button" data-retry-view="archive">重新加载</button></section>`;
    }
  }

  async function renderTags(route, sequence) {
    isArticleRoute = false;
    const selected = route.params.tag || '';
    app.innerHTML = `<div class="page-transition">${pageIntro('TOPICS & TAGS', '按标签发现文章', '选择一个主题，浏览相关的实践与记录。')}<section class="glass-card about-card"><div class="tag-cloud" id="tag-cloud" aria-label="文章标签">${Array.from({ length: 8 }, () => '<span class="skeleton" style="width:90px;height:38px;border-radius:999px"></span>').join('')}</div></section><section class="tag-results" id="tag-results" ${selected ? '' : 'hidden'}></section></div>`;
    initializeReveals();
    try {
      const [tags, result] = await Promise.all([
        api('/api/tags'),
        selected ? api(`/api/posts?tag=${encodeURIComponent(selected)}&pageSize=100`) : Promise.resolve(null),
      ]);
      if (sequence !== routeSequence) return;
      const list = Array.isArray(tags) ? tags : [];
      const maximum = Math.max(1, ...list.map((tag) => Number(tag.count) || 0));
      $('#tag-cloud').innerHTML = list.length ? list.map(({ name, count }) => {
        const size = 0.82 + Math.sqrt((Number(count) || 0) / maximum) * 0.42;
        const href = `#/tags?tag=${encodeURIComponent(name)}`;
        return `<a class="tag-cloud__item${selected === name ? ' is-active' : ''}" href="${escapeHtml(href)}" style="font-size:${size.toFixed(2)}rem"${selected === name ? ' aria-current="page"' : ''}>${escapeHtml(name)}<span class="tag-cloud__count">${Number(count) || 0}</span></a>`;
      }).join('') : '<p class="muted">暂时还没有标签。</p>';
      if (!selected) return;
      const resultNode = $('#tag-results');
      const posts = Array.isArray(result?.posts) ? result.posts : [];
      resultNode.innerHTML = `<div class="tag-results__heading"><h2>${escapeHtml(selected)}</h2><span class="muted">${Number(result?.total) || posts.length} 篇文章</span></div>${posts.length
        ? `<div class="post-grid">${posts.map((post) => renderPostCard(post)).join('')}</div>`
        : `<section class="empty-state"><span class="empty-state__icon">${icon('file-text')}</span><h3>这个标签下暂时没有文章</h3><p>选择其他标签继续浏览。</p><a class="button button--quiet" href="#/tags">查看全部标签</a></section>`}`;
      initializeReveals(resultNode);
    } catch (error) {
      if (sequence !== routeSequence) return;
      $('#tag-cloud').innerHTML = `<section class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h2>标签暂时无法加载</h2><p>${escapeHtml(error.error || '请稍后重试。')}</p><button class="button button--secondary" type="button" data-retry-view="tags">重新加载</button></section>`;
    }
  }

  let guestbookState = null;

  function renderGuestbookMessages(messages, loading = false, error = '') {
    const list = $('#guestbook-list');
    if (!list) return;
    if (loading) {
      list.innerHTML = pageSkeleton('message', 4);
      return;
    }
    if (error) {
      list.innerHTML = `<li class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h3>留言暂时无法加载</h3><p>${escapeHtml(error)}</p><button class="button button--secondary" type="button" data-retry-view="guestbook">重新加载</button></li>`;
      return;
    }
    if (!messages.length) {
      list.innerHTML = `<li class="empty-state"><span class="empty-state__icon">${icon('message')}</span><h3>留言墙还空着</h3><p>欢迎留下第一条问候。</p></li>`;
      return;
    }
    list.innerHTML = messages.map((message) => {
      const liked = readLiked('messages', message.id);
      return `<li class="guestbook-card" data-message-id="${escapeHtml(message.id)}"><span class="avatar" aria-hidden="true">${escapeHtml(String(message.name || '?').slice(0, 1))}</span><div><div class="guestbook-card__top"><span class="guestbook-card__name">${escapeHtml(message.name)}</span><time class="guestbook-card__date" datetime="${escapeHtml(message.createdAt)}" title="${escapeHtml(formatDate(message.createdAt))}">${escapeHtml(relativeTime(message.createdAt))}</time></div><p class="guestbook-card__body">${escapeHtml(message.content)}</p><div class="guestbook-card__actions"><button class="guestbook-card__like like-button${liked ? ' is-active' : ''}" type="button" data-message-like="${escapeHtml(message.id)}" aria-pressed="${liked}">${icon('heart')}<span>${Number(message.likes) || 0}</span></button></div></div></li>`;
    }).join('');
  }

  async function loadGuestbook(sequence) {
    if (!guestbookState || guestbookState.sequence !== sequence) return;
    guestbookState.loading = true;
    renderGuestbookMessages(guestbookState.messages, true);
    try {
      const messages = await api('/api/messages');
      if (sequence !== routeSequence || guestbookState?.sequence !== sequence) return;
      guestbookState.messages = Array.isArray(messages) ? messages : [];
      renderGuestbookMessages(guestbookState.messages);
    } catch (error) {
      if (sequence !== routeSequence) return;
      renderGuestbookMessages([], false, error.error || '请稍后重试。');
    } finally {
      if (guestbookState?.sequence === sequence) guestbookState.loading = false;
    }
  }

  function renderGuestbook(route, sequence) {
    isArticleRoute = false;
    guestbookState = { sequence, messages: [], loading: true, submitting: false };
    app.innerHTML = `<div class="page-transition">${pageIntro('A NOTE FOR SHUAI', '留言板', '路过的话，欢迎留下问候或分享近况。')}<div class="guestbook-layout"><section class="guestbook-form-wrap glass-card about-card"><h2>写一条留言</h2><p>请保持友善交流，留言提交后会出现在留言墙上。</p><form class="message-form" id="message-form" novalidate><div class="field"><label for="message-name">昵称</label><input class="input" id="message-name" name="name" maxlength="30" required autocomplete="name" placeholder="怎么称呼你"><span class="field-error" data-message-error="name"></span></div><div class="field"><label for="message-content">留言内容</label><textarea class="input" id="message-content" name="content" maxlength="500" required placeholder="写下想说的话…"></textarea><div class="form-actions"><span class="field-error" data-message-error="content"></span><span class="form-help" id="message-count">0 / 500 字</span></div></div><p class="field-error" data-message-error="form" role="alert"></p><div class="form-actions"><span class="form-help">昵称最多 30 字</span><button class="button button--primary" type="submit">${icon('send')}发送留言</button></div></form></section><section aria-label="留言墙"><ul class="guestbook-list" id="guestbook-list">${pageSkeleton('message', 4)}</ul></section></div></div>`;
    initializeReveals();
    loadGuestbook(sequence);
  }

  async function renderAbout(route, sequence) {
    isArticleRoute = false;
    app.innerHTML = `<div class="page-transition">${pageIntro('A LITTLE ABOUT ME', '关于 Shuai', '一处记录技术实践、设计观察与生活片段的个人博客。')}<div class="about-layout"><section class="about-profile glass-card"><div class="about-profile__avatar" aria-hidden="true">S</div><h2 class="about-profile__name">Shuai</h2><p class="about-profile__role">独立创作者 · 终身学习者</p><p class="about-profile__bio">喜欢把复杂的问题拆开，认真验证，再把过程整理成容易回看的笔记。</p><div class="about-profile__socials"><a class="button button--secondary" href="https://github.com/1253gege" target="_blank" rel="noopener noreferrer">${icon('github')}GitHub ${icon('external-link', 'icon icon--small')}</a></div></section><div class="about-content"><section class="about-card glass-card"><h2>这里写些什么</h2><p>这里保存做过的尝试、遇到的难题和改过的主意，也记录值得回看的设计与日常观察。希望每篇文章都能留下足够的上下文，让后来阅读的人看见结论是怎样得出的。</p><p>如果某篇笔记刚好帮上忙，欢迎在文章下方交流，或到留言板打个招呼。</p></section><section class="about-card glass-card"><h2>关注的方向</h2><div class="skill-group"><p class="skill-group__label">技术与设计</p><div class="skill-list">${['JavaScript', 'Node.js', '前端开发', '界面设计', '可访问性', '工程实践'].map((skill) => `<span class="skill-pill">${escapeHtml(skill)}</span>`).join('')}</div></div></section><section class="about-card glass-card"><h2>站点统计</h2><div class="dashboard-stats" id="about-stats">${[['文章', 'postCount'], ['评论', 'commentCount'], ['留言', 'messageCount'], ['总阅读', 'totalViews'], ['总点赞', 'totalLikes'], ['运行天数', 'runningDays']].map(([label, key]) => `<div class="dashboard-stat"><div class="dashboard-stat__top"><span>${label}</span></div><strong class="dashboard-stat__value" data-about-stat="${key}">—</strong></div>`).join('')}</div></section><section class="about-card glass-card"><h2>继续探索</h2><div class="about-contact"><a class="button button--secondary" href="/feed.xml">${icon('rss')}RSS 订阅</a><a class="button button--quiet" href="#/guestbook">${icon('message')}留言板</a></div></section></div></div></div>`;
    initializeReveals();
    try {
      const stats = await api('/api/stats');
      if (sequence !== routeSequence) return;
      $$('[data-about-stat]', app).forEach((element) => {
        element.textContent = Number(stats[element.dataset.aboutStat] || 0).toLocaleString('zh-CN');
      });
    } catch (error) {
      if (sequence !== routeSequence) return;
      $('#about-stats').innerHTML = `<div class="empty-state"><p>${escapeHtml(error.error || '统计暂时无法加载。')}</p><button class="button button--quiet" type="button" data-retry-view="about">重试</button></div>`;
    }
  }

  /* ============================== 搜索 ============================== */
  function renderSearch(route, sequence) {
    isArticleRoute = false;
    const query = route.params.q || '';
    app.innerHTML = `<div class="page-transition">${pageIntro('FIND A NOTE', '搜索文章', '搜索标题、摘要、标签和正文内容。')}<form class="search-box" id="search-page-form" role="search"><label class="sr-only" for="search-page-input">搜索文章</label>${icon('search')}<input id="search-page-input" type="search" value="${escapeHtml(query)}" placeholder="输入关键词…" autocomplete="off"><button class="search-clear" type="button" data-search-clear aria-label="清空搜索"${query ? '' : ' hidden'}>${icon('x')}</button></form><p class="load-more-status" id="search-status" aria-live="polite">${query ? '正在搜索…' : '输入关键词开始搜索。'}</p><div class="post-grid" id="search-results">${query ? renderHomeSkeletons(6) : `<div class="empty-state"><span class="empty-state__icon">${icon('search')}</span><h2>输入关键词开始搜索</h2><p>可以搜索文章标题、标签或正文中的内容。</p></div>`}</div></div>`;
    initializeReveals();
    const input = $('#search-page-input');
    let timer = 0;
    const updateRoute = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (sequence !== routeSequence) return;
        location.hash = `#/search?q=${encodeURIComponent(input.value.trim())}`;
      }, 320);
    };
    input?.addEventListener('input', () => {
      $('[data-search-clear]', app).hidden = !input.value;
      updateRoute();
    });
    $('#search-page-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      window.clearTimeout(timer);
      location.hash = `#/search?q=${encodeURIComponent(input.value.trim())}`;
    });
    $('[data-search-clear]', app)?.addEventListener('click', () => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    registerCleanup(() => window.clearTimeout(timer));
    if (query.trim()) loadSearchResults(query.trim(), sequence);
  }

  async function loadSearchResults(query, sequence) {
    const status = $('#search-status');
    const results = $('#search-results');
    if (!status || !results) return;
    status.textContent = '正在搜索…';
    results.innerHTML = renderHomeSkeletons(6);
    try {
      const response = await api(`/api/search?q=${encodeURIComponent(query)}&pageSize=100`);
      if (sequence !== routeSequence) return;
      const posts = Array.isArray(response.posts) ? response.posts : [];
      status.textContent = `${Number(response.total) || posts.length} 篇匹配文章`;
      results.innerHTML = posts.length
        ? posts.map((post) => renderPostCard(post, query)).join('')
        : `<div class="empty-state"><span class="empty-state__icon">${icon('search')}</span><h2>没有找到匹配的文章</h2><p>试试更短的关键词，或换一个表达方式。</p></div>`;
      initializeReveals(results);
    } catch (error) {
      if (sequence !== routeSequence) return;
      status.textContent = '搜索失败';
      results.innerHTML = `<div class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h2>搜索暂时无法完成</h2><p>${escapeHtml(error.error || '请稍后重试。')}</p><button class="button button--secondary" type="button" data-retry-view="search">重新搜索</button></div>`;
    }
  }

  /* ============================== 后台 ============================== */
  let adminState = null;

  function adminViewName(route) {
    return route.params.view || 'dashboard';
  }

  function renderAdminLogin(errorMessage = '') {
    app.innerHTML = `<div class="page-transition"><section class="admin-login glass-card"><span class="admin-login__mark" aria-hidden="true">S</span><h1>管理后台</h1><p>管理员登录后可以管理文章与留言。</p><form class="admin-login__form" id="admin-login-form" novalidate><div class="field"><label for="admin-password">管理员密码</label><input class="input" id="admin-password" name="password" type="password" autocomplete="current-password" required placeholder="请输入密码"><span class="field-error" data-login-error role="alert">${escapeHtml(errorMessage)}</span></div><button class="button button--primary" type="submit">${icon('user')}登录</button></form></section></div>`;
  }

  function adminShell(view, content = '') {
    const links = [
      ['dashboard', 'layout-dashboard', '仪表盘', '#/admin'],
      ['posts', 'file-text', '文章管理', '#/admin/posts'],
      ['new', 'plus', '写文章', '#/admin/new'],
      ['comments', 'message', '评论与留言', '#/admin/comments'],
    ];
    const active = view === 'edit' ? 'new' : view;
    app.innerHTML = `<div class="page-transition admin-layout"><aside class="admin-sidebar glass-card" aria-label="后台导航"><span class="admin-sidebar__label">管理菜单</span>${links.map(([key, symbol, label, href]) => `<a class="admin-sidebar__link${active === key ? ' is-active' : ''}" href="${href}"${active === key ? ' aria-current="page"' : ''}>${icon(symbol)}${label}</a>`).join('')}<button class="admin-sidebar__link" type="button" data-admin-logout>${icon('log-out')}退出登录</button></aside><section class="admin-content" id="admin-content">${content || '<div class="admin-panel glass-card"><div class="skeleton" style="height:180px"></div></div>'}</section></div>`;
    initializeReveals();
  }

  function adminTopbar(title, description, actions = '') {
    return `<header class="admin-topbar"><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${actions ? `<div class="admin-topbar__actions">${actions}</div>` : ''}</header>`;
  }

  function adminStat(label, value, symbol, hint = '') {
    return `<article class="dashboard-stat glass-card"><div class="dashboard-stat__top"><span>${escapeHtml(label)}</span><span class="dashboard-stat__icon">${icon(symbol)}</span></div><strong class="dashboard-stat__value">${Number(value) ? Number(value).toLocaleString('zh-CN') : '0'}</strong>${hint ? `<span class="dashboard-stat__hint">${escapeHtml(hint)}</span>` : ''}</article>`;
  }

  function sortNewest(posts) {
    return [...posts].sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  }

  function adminPostRows(posts) {
    if (!posts.length) return '<tr><td colspan="8"><div class="empty-state"><h3>还没有文章</h3><p>新建一篇文章开始记录。</p><a class="button button--secondary" href="#/admin/new">写文章</a></div></td></tr>';
    return posts.map((post) => `<tr><td><div class="admin-table__title">${escapeHtml(post.title)}</div></td><td><span class="status-badge ${post.status === 'draft' ? 'is-draft' : 'is-published'}">${post.status === 'draft' ? '草稿' : '已发布'}</span></td><td>${post.pinned ? '是' : '—'}</td><td>${escapeHtml((post.tags || []).join('、') || '—')}</td><td>${Number(post.views) || 0}</td><td>${Number(post.likes) || 0}</td><td>${escapeHtml(formatDate(post.updatedAt || post.createdAt, 'short'))}</td><td><div class="table-actions"><a class="icon-button" href="#/admin/edit/${encodeURIComponent(post.slug)}" aria-label="编辑 ${escapeHtml(post.title)}" title="编辑">${icon('edit')}</a><a class="icon-button" href="${escapeHtml(postHref(post))}" aria-label="查看 ${escapeHtml(post.title)}" title="查看">${icon('external-link')}</a><button class="icon-button is-danger" type="button" data-admin-delete-post="${escapeHtml(post.slug)}" aria-label="删除 ${escapeHtml(post.title)}" title="删除">${icon('trash')}</button></div></td></tr>`).join('');
  }

  function renderAdminDashboard(stats, posts) {
    const latest = sortNewest(posts).slice(0, 6);
    const statsGrid = [
      adminStat('文章', stats.postCount, 'file-text'), adminStat('草稿', stats.draftCount, 'edit'),
      adminStat('评论', stats.commentCount, 'message'), adminStat('留言', stats.messageCount, 'user'),
      adminStat('总阅读', stats.totalViews, 'eye'), adminStat('总点赞', stats.totalLikes, 'heart'),
      adminStat('运行天数', stats.runningDays, 'calendar'),
    ].join('');
    const recentRows = latest.length ? latest.map((post) => `<tr><td><a class="admin-table__title" href="#/admin/edit/${encodeURIComponent(post.slug)}">${escapeHtml(post.title)}</a></td><td><span class="status-badge ${post.status === 'draft' ? 'is-draft' : 'is-published'}">${post.status === 'draft' ? '草稿' : '已发布'}</span></td><td>${escapeHtml(relativeTime(post.updatedAt || post.createdAt))}</td></tr>`).join('') : '<tr><td colspan="3">暂无文章</td></tr>';
    return `${adminTopbar('仪表盘', '查看站点内容与近期更新。', `<a class="button button--primary" href="#/admin/new">${icon('plus')}写文章</a>`)}<div class="dashboard-stats">${statsGrid}</div><section class="admin-panel glass-card"><div class="admin-panel__header"><h2>最近文章</h2><a class="section-link" href="#/admin/posts">管理文章 ${icon('chevron-right')}</a></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>标题</th><th>状态</th><th>更新</th></tr></thead><tbody>${recentRows}</tbody></table></div></section>`;
  }

  function renderAdminPosts(posts) {
    return `${adminTopbar('文章管理', `${posts.length} 篇文章，含草稿。`, `<a class="button button--primary" href="#/admin/new">${icon('plus')}新建文章</a>`)}<section class="admin-panel glass-card"><div class="admin-panel__header"><h2>全部文章</h2></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>标题</th><th>状态</th><th>置顶</th><th>标签</th><th>阅读</th><th>点赞</th><th>日期</th><th>操作</th></tr></thead><tbody>${adminPostRows(posts)}</tbody></table></div></section>`;
  }

  function renderAdminComment(comment, nested = false) {
    const element = nested ? 'li' : 'div';
    return `<${element} class="${nested ? 'comment-reply' : 'comment-card'}" data-admin-comment-id="${escapeHtml(comment.id)}">${nested ? '' : `<span class="avatar" aria-hidden="true">${escapeHtml(String(comment.name || '?').slice(0, 1))}</span>`}<div><div class="comment-card__top"><span class="comment-card__name">${escapeHtml(comment.name)}</span><time class="comment-card__date" datetime="${escapeHtml(comment.createdAt)}">${escapeHtml(relativeTime(comment.createdAt))}</time></div><p class="comment-card__body">${escapeHtml(comment.content)}</p><div class="comment-card__actions"><button class="text-action" type="button" data-admin-delete-comment="${escapeHtml(comment.id)}">${icon('trash')}删除评论</button></div></div></${element}>`;
  }

  function renderAdminCommentList(comments) {
    if (!comments.length) return '<div class="empty-state"><span class="empty-state__icon">' + icon('message') + '</span><h3>这篇文章还没有评论</h3></div>';
    return `<ul class="comment-list">${comments.map((comment) => `<li class="comment-thread">${renderAdminComment(comment)}${comment.replies?.length ? `<ul class="comment-replies">${comment.replies.map((reply) => renderAdminComment(reply, true)).join('')}</ul>` : ''}</li>`).join('')}</ul>`;
  }

  function renderAdminMessageList(messages) {
    if (!messages.length) return '<div class="empty-state"><h3>还没有留言</h3></div>';
    return `<ul class="guestbook-list">${messages.map((message) => `<li class="guestbook-card" data-admin-message-id="${escapeHtml(message.id)}"><span class="avatar" aria-hidden="true">${escapeHtml(String(message.name || '?').slice(0, 1))}</span><div><div class="guestbook-card__top"><span class="guestbook-card__name">${escapeHtml(message.name)}</span><time class="guestbook-card__date">${escapeHtml(relativeTime(message.createdAt))}</time></div><p class="guestbook-card__body">${escapeHtml(message.content)}</p><div class="guestbook-card__actions"><span class="form-help">${Number(message.likes) || 0} 个赞</span><button class="text-action" type="button" data-admin-delete-message="${escapeHtml(message.id)}">${icon('trash')}删除留言</button></div></div></li>`).join('')}</ul>`;
  }

  function renderAdminComments(posts, messages, slug, comments, commentsError = '') {
    const selectedPost = posts.find((post) => post.slug === slug) || posts[0];
    const selectedSlug = selectedPost?.slug || '';
    const options = posts.map((post) => `<option value="${escapeHtml(post.slug)}"${post.slug === selectedSlug ? ' selected' : ''}>${escapeHtml(post.title)}${post.status === 'draft' ? '（草稿）' : ''}</option>`).join('');
    return `${adminTopbar('评论与留言', '选择文章管理评论，也可以删除留言板内容。')}<section class="admin-panel glass-card"><div class="admin-panel__header"><h2>留言管理</h2><span class="muted">${messages.length} 条</span></div>${renderAdminMessageList(messages)}</section><section class="admin-panel glass-card"><div class="admin-panel__header"><h2>文章评论</h2><label class="field"><span class="sr-only">选择文章</span><select class="input" id="admin-comment-post" aria-label="选择文章">${options || '<option value="">暂无文章</option>'}</select></label></div><div id="admin-comment-list">${commentsError ? `<div class="empty-state"><p>${escapeHtml(commentsError)}</p><button class="button button--quiet" type="button" data-admin-retry-comments>重试</button></div>` : renderAdminCommentList(comments)}</div></section>`;
  }

  const coverOptions = ['cream', 'apricot', 'caramel', 'milk'];

  function editorDraftKey(slug) {
    return `shuai-blog-admin-editor:${slug || 'new'}`;
  }

  function editorInitialValues(post, slug) {
    const initial = {
      title: post?.title || '', slug: post?.slug || '', summary: post?.summary || '', content: post?.content || '',
      tags: (post?.tags || []).join(', '), cover: coverOptions.includes(post?.cover) ? post.cover : 'cream',
      status: post?.status || 'draft', pinned: Boolean(post?.pinned),
    };
    const key = editorDraftKey(slug);
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return { values: initial, key };
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return { values: initial, key };
      if (window.confirm(`发现${slug ? '这篇文章' : '新文章'}的本地自动保存内容，要恢复吗？`)) {
        return { values: { ...initial, ...saved, cover: coverOptions.includes(saved.cover) ? saved.cover : initial.cover }, key };
      }
      localStorage.removeItem(key);
    } catch {
      // Storage may be unavailable or contain invalid data.
    }
    return { values: initial, key };
  }

  function renderEditor(post, originalSlug = '') {
    const { values, key } = editorInitialValues(post, originalSlug);
    const coverButtons = coverOptions.map((cover) => `<button class="cover-option cover-option--${cover}${values.cover === cover ? ' is-active' : ''}" type="button" data-editor-cover="${cover}" aria-label="${cover}" aria-pressed="${values.cover === cover}"></button>`).join('');
    const tools = [
      ['bold', '粗体'], ['italic', '斜体'], ['heading', '标题'], ['link', '链接'], ['image', '图片'],
      ['code', '代码'], ['quote', '引用'], ['list', '列表'], ['table', '表格'],
    ].map(([keyName, label]) => `<button class="icon-button" type="button" data-markdown-tool="${keyName}" aria-label="插入${label}" title="${label}">${label}</button>`).join('');
    const title = post ? '编辑文章' : '写文章';
    const preview = window.BlogMarkdown?.renderMarkdown(values.content || '') || `<p>${escapeHtml(values.content || '')}</p>`;
    const tagCount = Array.from(values.content || '').length;
    return `${adminTopbar(title, post ? `正在编辑「${post.title}」。` : '写下新内容，并在保存前查看实时预览。')}
      <form class="editor" id="admin-editor-form" data-original-slug="${escapeHtml(originalSlug)}" data-draft-key="${escapeHtml(key)}" data-slug-touched="false" novalidate>
        <div class="editor__fields">
          <div class="field editor__title-field"><label for="editor-title">标题</label><input class="input" id="editor-title" name="title" maxlength="120" required value="${escapeHtml(values.title)}" placeholder="文章标题"><span class="field-error" data-editor-error="title"></span></div>
          <div class="field"><label for="editor-slug">Slug</label><input class="input" id="editor-slug" name="slug" maxlength="100" value="${escapeHtml(values.slug)}" placeholder="留空由后端生成"><span class="form-help">英文标题自动生成，也可以手动编辑。</span><span class="field-error" data-editor-error="slug"></span></div>
          <div class="field"><label for="editor-summary">摘要</label><input class="input" id="editor-summary" name="summary" maxlength="400" value="${escapeHtml(values.summary)}" placeholder="用一两句话介绍文章"></div>
          <div class="field"><label for="editor-tags">标签</label><input class="input" id="editor-tags" name="tags" maxlength="700" value="${escapeHtml(values.tags)}" placeholder="JavaScript, 随笔"><span class="form-help">以逗号分隔，最多 20 个。</span><span class="field-error" data-editor-error="tags"></span></div>
          <div class="field"><label for="editor-status">文章状态</label><select class="input" id="editor-status" name="status"><option value="draft"${values.status === 'draft' ? ' selected' : ''}>保存为草稿</option><option value="published"${values.status === 'published' ? ' selected' : ''}>发布</option></select></div>
          <div class="field"><span class="field-label">封面色</span><div class="cover-picker" role="group" aria-label="选择封面色">${coverButtons}</div><input id="editor-cover" name="cover" type="hidden" value="${escapeHtml(values.cover)}"></div>
        </div>
        <div class="checkbox-row"><label class="check-label"><input id="editor-pinned" name="pinned" type="checkbox"${values.pinned ? ' checked' : ''}>置顶文章</label></div>
        <div>
          <div class="editor-toolbar" role="toolbar" aria-label="Markdown 工具栏">${tools}</div>
          <div class="editor-split">
            <section class="editor-split__pane"><label class="editor-split__label" for="editor-content">Markdown 正文<span id="editor-char-count">${tagCount} 字</span></label><textarea id="editor-content" name="content" required placeholder="使用 Markdown 写作…">${escapeHtml(values.content)}</textarea></section>
            <section class="editor-split__pane"><div class="editor-split__label">实时预览</div><div class="editor-preview markdown-body" id="editor-preview">${preview}</div></section>
          </div>
          <span class="field-error" data-editor-error="content"></span>
        </div>
        <div class="editor-meta"><div class="editor-meta__stats"><span id="editor-word-count">${tagCount} 字</span><span>自动保存到此浏览器</span></div><div class="editor-meta__actions"><button class="button button--secondary" type="submit" data-save-status="draft">保存草稿</button><button class="button button--primary" type="submit" data-save-status="published">${icon('send')}${post ? '保存文章' : '发布文章'}</button></div></div>
      </form>`;
  }

  function renderAdminError(message) {
    const content = $('#admin-content');
    if (!content) return;
    content.innerHTML = `<section class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h2>后台数据暂时无法加载</h2><p>${escapeHtml(message)}</p><button class="button button--secondary" type="button" data-admin-retry>重新加载</button></section>`;
  }

  async function renderAdmin(route, sequence) {
    isArticleRoute = false;
    app.innerHTML = `<div class="page-transition"><div class="admin-login glass-card"><span class="admin-login__mark">S</span><div class="skeleton" style="height:28px;width:160px;margin:20px 0"></div><div class="skeleton" style="height:44px;width:100%"></div></div></div>`;
    try {
      const session = await api('/api/me');
      if (sequence !== routeSequence) return;
      if (!session?.admin) {
        renderAdminLogin();
        return;
      }
      const view = adminViewName(route);
      adminState = { sequence, view, posts: [], messages: [], comments: [] };
      adminShell(view);
      if (view === 'new') {
        $('#admin-content').innerHTML = renderEditor(null, '');
        return;
      }
      if (view === 'edit') {
        const post = await api(`/api/posts/${encodeURIComponent(route.params.slug)}`);
        if (sequence !== routeSequence) return;
        $('#admin-content').innerHTML = renderEditor(post, post.slug);
        return;
      }
      if (view === 'dashboard') {
        const [stats, result] = await Promise.all([api('/api/stats'), api('/api/posts?all=1&pageSize=100')]);
        if (sequence !== routeSequence) return;
        adminState.posts = result.posts || [];
        $('#admin-content').innerHTML = renderAdminDashboard(stats, adminState.posts);
        return;
      }
      if (view === 'posts') {
        const result = await api('/api/posts?all=1&pageSize=100');
        if (sequence !== routeSequence) return;
        adminState.posts = result.posts || [];
        $('#admin-content').innerHTML = renderAdminPosts(adminState.posts);
        return;
      }
      if (view === 'comments') {
        const [result, messages] = await Promise.all([api('/api/posts?all=1&pageSize=100'), api('/api/messages')]);
        if (sequence !== routeSequence) return;
        adminState.posts = result.posts || [];
        adminState.messages = Array.isArray(messages) ? messages : [];
        const slug = route.params.postSlug || adminState.posts[0]?.slug || '';
        let comments = [];
        let commentsError = '';
        if (slug) {
          try {
            comments = await api(`/api/posts/${encodeURIComponent(slug)}/comments`);
          } catch (error) {
            commentsError = error.error || '评论暂时无法加载。';
          }
        }
        if (sequence !== routeSequence) return;
        adminState.comments = comments;
        adminState.selectedSlug = slug;
        $('#admin-content').innerHTML = renderAdminComments(adminState.posts, adminState.messages, slug, comments, commentsError);
        return;
      }
      renderAdminError('找不到这个后台页面。');
    } catch (error) {
      if (sequence !== routeSequence) return;
      if (error.status === 401) renderAdminLogin();
      else renderRequestError(error.error || '后台暂时无法加载，请稍后重试。', '#/admin');
    }
  }

  function updateEditorPreview() {
    const content = $('#editor-content');
    const preview = $('#editor-preview');
    if (!content || !preview) return;
    const text = content.value;
    preview.innerHTML = window.BlogMarkdown?.renderMarkdown(text) || `<p>${escapeHtml(text)}</p>`;
    const count = Array.from(text).length;
    $('#editor-char-count').textContent = `${count} 字`;
    $('#editor-word-count').textContent = `${count} 字`;
  }

  function saveEditorDraft() {
    const form = $('#admin-editor-form');
    if (!form) return;
    const value = (selector) => $(selector, form)?.value || '';
    const draft = {
      title: value('#editor-title'), slug: value('#editor-slug'), summary: value('#editor-summary'),
      content: value('#editor-content'), tags: value('#editor-tags'), cover: value('#editor-cover'),
      status: value('#editor-status'), pinned: $('#editor-pinned', form)?.checked || false,
    };
    try {
      localStorage.setItem(form.dataset.draftKey, JSON.stringify(draft));
    } catch {
      // The editor remains usable if browser storage is disabled.
    }
  }

  function insertMarkdown(tool) {
    const textarea = $('#editor-content');
    if (!textarea) return;
    const templates = {
      bold: ['**', '**', '粗体文字'], italic: ['*', '*', '斜体文字'], heading: ['## ', '', '标题'],
      link: ['[', '](https://example.com)', '链接文字'], image: ['![', '](https://example.com/image.png)', '图片说明'],
      code: ['`', '`', '代码'], quote: ['> ', '', '引用文字'], list: ['- ', '', '列表项目'],
      table: ['', '', '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |'],
    };
    const [before, after, fallback] = templates[tool] || ['', '', ''];
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? start;
    const selected = textarea.value.slice(start, end) || fallback;
    textarea.setRangeText(`${before}${selected}${after}`, start, end, 'select');
    textarea.focus();
    const caret = start + before.length + selected.length;
    textarea.setSelectionRange(caret, caret);
    updateEditorPreview();
    saveEditorDraft();
  }

  function renderNotFound(title = '页面没有找到', description = '这个地址可能已经失效。') {
    isArticleRoute = false;
    app.innerHTML = `<div class="page-transition"><section class="empty-state"><span class="empty-state__icon">${icon('search')}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><a class="button button--primary" href="#/">回到首页</a></section></div>`;
  }

  function renderRequestError(message, retryHref = '#/') {
    isArticleRoute = false;
    app.innerHTML = `<div class="page-transition"><section class="empty-state"><span class="empty-state__icon">${icon('x')}</span><h1>页面暂时无法加载</h1><p>${escapeHtml(message)}</p><a class="button button--secondary" href="${escapeHtml(retryHref)}">重新尝试</a></section></div>`;
  }

  function parseRoute() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const question = raw.indexOf('?');
    const path = question < 0 ? raw : raw.slice(0, question);
    const queryPart = question < 0 ? '' : raw.slice(question + 1);
    const params = new URLSearchParams(queryPart);
    if (path === '/' || path === '') return { name: 'home', params: {} };
    if (path === '/archive') return { name: 'archive', params: {} };
    if (path === '/tags') return { name: 'tags', params: { tag: params.get('tag') || '' } };
    if (path === '/guestbook') return { name: 'guestbook', params: {} };
    if (path === '/about') return { name: 'about', params: {} };
    if (path === '/search') return { name: 'search', params: { q: params.get('q') || '' } };
    if (path === '/admin') return { name: 'admin', params: { view: params.get('view') || 'dashboard' } };
    if (path === '/admin/posts') return { name: 'admin', params: { view: 'posts' } };
    if (path === '/admin/comments') return { name: 'admin', params: { view: 'comments', postSlug: params.get('post') || '' } };
    if (path === '/admin/new') return { name: 'admin', params: { view: 'new' } };
    const editMatch = path.match(/^\/admin\/edit\/([^/]+)$/);
    if (editMatch) {
      try {
        return { name: 'admin', params: { view: 'edit', slug: decodeURIComponent(editMatch[1]) } };
      } catch {
        return { name: 'notFound', params: {} };
      }
    }
    const articleMatch = path.match(/^\/post\/([^/]+)$/);
    if (articleMatch) {
      try {
        return { name: 'post', params: { slug: decodeURIComponent(articleMatch[1]) } };
      } catch {
        return { name: 'notFound', params: {} };
      }
    }
    return { name: 'notFound', params: {} };
  }

  const routes = {
    home: (route, sequence) => renderHome(sequence),
    post: (route, sequence) => loadArticle(route.params.slug, sequence),
    archive: renderArchive,
    tags: renderTags,
    guestbook: renderGuestbook,
    about: renderAbout,
    search: renderSearch,
    admin: renderAdmin,
    notFound: () => renderNotFound(),
  };

  function navigate() {
    clearRoute();
    const route = parseRoute();
    currentRoute = route;
    routeSequence++;
    homeState = null;
    detailState = null;
    isArticleRoute = route.name === 'post';
    setActiveNavigation(route.name);
    setDrawerOpen(false);
    closeLightbox();
    const render = routes[route.name] || routes.notFound;
    render(route, routeSequence);
    updateScrollChrome();
    if (!location.hash.includes('#heading-')) window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }

  /* ============================== 事件委托与启动 ============================== */
  function bindGlobalEvents() {
    window.addEventListener('hashchange', navigate);
    window.addEventListener('scroll', updateScrollChrome, { passive: true });
    window.addEventListener('resize', updateScrollChrome, { passive: true });
    menuToggle?.addEventListener('click', () => setDrawerOpen(menuToggle.getAttribute('aria-expanded') !== 'true'));
    $('.drawer-close')?.addEventListener('click', () => setDrawerOpen(false));
    drawerBackdrop?.addEventListener('click', () => setDrawerOpen(false));
    $('.nav-search-trigger')?.addEventListener('click', () => setSearchOpen(siteSearch.hidden));
    $('.nav-search__close')?.addEventListener('click', () => setSearchOpen(false));
    siteSearch?.addEventListener('submit', (event) => {
      event.preventDefault();
      const query = searchInput.value.trim();
      setSearchOpen(false);
      location.hash = `#/search?q=${encodeURIComponent(query)}`;
    });
    backToTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }));

    document.addEventListener('keydown', (event) => {
      const lightbox = $('#lightbox');
      if (!lightbox?.hidden) {
        if (event.key === 'Escape') closeLightbox();
        if (event.key === 'ArrowLeft') stepLightbox(-1);
        if (event.key === 'ArrowRight') stepLightbox(1);
        return;
      }
      if (event.key === 'Escape') {
        if (!siteSearch.hidden) setSearchOpen(false);
        if (menuToggle?.getAttribute('aria-expanded') === 'true') setDrawerOpen(false);
      } else if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) {
        event.preventDefault();
        setSearchOpen(true);
      }
    });

    $('#lightbox')?.addEventListener('click', (event) => {
      if (event.target.id === 'lightbox' || event.target.closest('.lightbox__close')) closeLightbox();
      else if (event.target.closest('.lightbox__previous')) stepLightbox(-1);
      else if (event.target.closest('.lightbox__next')) stepLightbox(1);
    });

    app.addEventListener('click', async (event) => {
      const tagButton = event.target.closest('[data-home-tag]');
      if (tagButton && tagButton.closest('#home-filters, .post-card__tags')) {
        event.preventDefault();
        const tag = tagButton.dataset.homeTag || '';
        if (homeState) {
          homeState.tag = tag;
          fetchHomePage(homeState);
        } else {
          location.hash = tag ? `#/tags?tag=${encodeURIComponent(tag)}` : '#/tags';
        }
        return;
      }
      if (event.target.closest('[data-home-more]') && homeState) {
        fetchHomePage(homeState, true);
        return;
      }
      if (event.target.closest('[data-home-retry]') && homeState) {
        fetchHomePage(homeState);
        return;
      }
      if (event.target.closest('[data-home-clear]') && homeState) {
        homeState.tag = '';
        homeState.query = '';
        const input = $('#home-search');
        if (input) input.value = '';
        fetchHomePage(homeState);
        return;
      }
      const messageLike = event.target.closest('[data-message-like]');
      if (messageLike) {
        const id = messageLike.dataset.messageLike;
        try {
          const result = await api(`/api/messages/${encodeURIComponent(id)}/like`, { method: 'POST' });
          messageLike.classList.add('is-active', 'is-beating');
          messageLike.setAttribute('aria-pressed', 'true');
          $('span', messageLike).textContent = String(result.likes);
          markLiked('messages', id);
          window.setTimeout(() => messageLike.classList.remove('is-beating'), 600);
          toast(result.alreadyLiked ? '你已经喜欢过这条留言了。' : '已为留言点赞');
        } catch (error) {
          toast(error.error || '点赞失败，请稍后重试。', 'error');
        }
        return;
      }
      const editorTool = event.target.closest('[data-markdown-tool]');
      if (editorTool) {
        insertMarkdown(editorTool.dataset.markdownTool);
        return;
      }
      const coverButton = event.target.closest('[data-editor-cover]');
      if (coverButton) {
        const form = $('#admin-editor-form');
        if (!form) return;
        $('#editor-cover', form).value = coverButton.dataset.editorCover;
        $$('[data-editor-cover]', form).forEach((button) => {
          const active = button === coverButton;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', String(active));
        });
        saveEditorDraft();
        return;
      }
      if (event.target.closest('[data-retry-view]')) {
        const retry = currentRoute.name;
        if (retry === 'archive') renderArchive(currentRoute, routeSequence);
        else if (retry === 'tags') renderTags(currentRoute, routeSequence);
        else if (retry === 'guestbook') loadGuestbook(routeSequence);
        else if (retry === 'about') renderAbout(currentRoute, routeSequence);
        else if (retry === 'search') renderSearch(currentRoute, routeSequence);
        return;
      }
      if (event.target.closest('[data-admin-retry]')) {
        renderAdmin(currentRoute, routeSequence);
        return;
      }
      if (event.target.closest('[data-admin-retry-comments]')) {
        const slug = adminState?.selectedSlug;
        if (!slug) return;
        try {
          const comments = await api(`/api/posts/${encodeURIComponent(slug)}/comments`);
          if (adminState?.sequence !== routeSequence) return;
          adminState.comments = comments;
          $('#admin-comment-list').innerHTML = renderAdminCommentList(comments);
        } catch (error) {
          $('#admin-comment-list').innerHTML = `<div class="empty-state"><p>${escapeHtml(error.error || '评论暂时无法加载。')}</p><button class="button button--quiet" type="button" data-admin-retry-comments>重试</button></div>`;
        }
        return;
      }
      const deletePost = event.target.closest('[data-admin-delete-post]');
      if (deletePost) {
        const slug = deletePost.dataset.adminDeletePost;
        if (!window.confirm('确定删除这篇文章吗？文章下的评论也会一并删除。')) return;
        try {
          await api(`/api/posts/${encodeURIComponent(slug)}`, { method: 'DELETE' });
          toast('文章已删除');
          renderAdmin(currentRoute, routeSequence);
        } catch (error) {
          if (error.status === 401) renderAdminLogin('登录状态已失效，请重新登录。');
          else toast(error.error || '删除文章失败。', 'error');
        }
        return;
      }
      const deleteComment = event.target.closest('[data-admin-delete-comment]');
      if (deleteComment) {
        const id = deleteComment.dataset.adminDeleteComment;
        if (!window.confirm('确定删除这条评论吗？删除顶层评论会同时删除其回复。')) return;
        try {
          await api(`/api/comments/${encodeURIComponent(id)}`, { method: 'DELETE' });
          toast('评论已删除');
          const comments = await api(`/api/posts/${encodeURIComponent(adminState.selectedSlug)}/comments`);
          if (adminState?.sequence === routeSequence) {
            adminState.comments = comments;
            $('#admin-comment-list').innerHTML = renderAdminCommentList(comments);
          }
        } catch (error) {
          if (error.status === 401) renderAdminLogin('登录状态已失效，请重新登录。');
          else toast(error.error || '删除评论失败。', 'error');
        }
        return;
      }
      const deleteMessage = event.target.closest('[data-admin-delete-message]');
      if (deleteMessage) {
        const id = deleteMessage.dataset.adminDeleteMessage;
        if (!window.confirm('确定删除这条留言吗？')) return;
        try {
          await api(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
          adminState.messages = adminState.messages.filter((message) => message.id !== id);
          deleteMessage.closest('[data-admin-message-id]')?.remove();
          if (!adminState.messages.length) {
            const list = $('.guestbook-list', $('#admin-content'));
            if (list) list.outerHTML = '<div class="empty-state"><h3>还没有留言</h3></div>';
          }
          toast('留言已删除');
        } catch (error) {
          if (error.status === 401) renderAdminLogin('登录状态已失效，请重新登录。');
          else toast(error.error || '删除留言失败。', 'error');
        }
        return;
      }
      if (event.target.closest('[data-admin-logout]')) {
        try {
          await api('/api/logout', { method: 'POST' });
          adminState = null;
          toast('已退出管理后台');
          renderAdminLogin();
          if (location.hash !== '#/admin') location.hash = '#/admin';
        } catch (error) {
          toast(error.error || '退出登录失败。', 'error');
        }
        return;
      }
      const image = event.target.closest('.markdown-body img');
      if (image) {
        const imageIndex = $$('.markdown-body img', app).indexOf(image);
        if (imageIndex >= 0) openLightbox(imageIndex);
        return;
      }
      const replyButton = event.target.closest('[data-comment-reply]');
      if (replyButton && detailState) {
        detailState.replyingTo = { id: replyButton.dataset.commentReply, name: replyButton.dataset.replyName || '这条评论' };
        updateReplyNote();
        $('#comment-content')?.focus();
        return;
      }
      if (event.target.closest('[data-cancel-reply]') && detailState) {
        detailState.replyingTo = null;
        updateReplyNote();
        return;
      }
      const commentLike = event.target.closest('[data-comment-like]');
      if (commentLike) {
        const id = commentLike.dataset.commentLike;
        try {
          const result = await api(`/api/comments/${encodeURIComponent(id)}/like`, { method: 'POST' });
          commentLike.classList.toggle('is-active', true);
          commentLike.setAttribute('aria-pressed', 'true');
          $('span', commentLike).textContent = String(result.likes);
          markLiked('comments', id);
          toast(result.alreadyLiked ? '你已经喜欢过这条评论了。' : '已为评论点赞');
        } catch (error) {
          toast(error.error || '点赞失败，请稍后重试。', 'error');
        }
        return;
      }
      const postLike = event.target.closest('[data-post-like]');
      if (postLike) {
        const slug = postLike.dataset.postLike;
        try {
          const result = await api(`/api/posts/${encodeURIComponent(slug)}/like`, { method: 'POST' });
          postLike.classList.add('is-active', 'is-beating');
          postLike.setAttribute('aria-pressed', 'true');
          $('.like-count', postLike).textContent = String(result.likes);
          markLiked('posts', slug);
          window.setTimeout(() => postLike.classList.remove('is-beating'), 600);
          toast(result.alreadyLiked ? '你已经喜欢过这篇文章了。' : '已为文章点赞');
        } catch (error) {
          toast(error.error || '点赞失败，请稍后重试。', 'error');
        }
        return;
      }
      if (event.target.closest('[data-share]')) {
        try {
          await copyText(location.href);
          toast('文章链接已复制');
        } catch {
          toast('复制失败，请从地址栏复制链接。', 'error');
        }
      }
    });

    app.addEventListener('input', (event) => {
      const target = event.target;
      if (target?.id === 'message-content') {
        const count = Array.from(target.value).length;
        $('#message-count').textContent = `${count} / 500 字`;
        if (count > 0) target.setAttribute('aria-invalid', 'false');
        $('[data-message-error="content"]')?.replaceChildren();
        $('[data-message-error="form"]')?.replaceChildren();
        return;
      }
      if (target?.id === 'message-name') {
        $('[data-message-error="name"]')?.replaceChildren();
        $('[data-message-error="form"]')?.replaceChildren();
        return;
      }
      if (target?.id === 'editor-slug') {
        $('#admin-editor-form')?.setAttribute('data-slug-touched', 'true');
      }
      if (target?.id === 'editor-title' && $('#admin-editor-form')?.dataset.slugTouched !== 'true') {
        const latinSlug = target.value.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '')
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
        $('#editor-slug').value = latinSlug;
      }
      if (target?.closest('#admin-editor-form')) {
        updateEditorPreview();
        saveEditorDraft();
      }
    });

    app.addEventListener('change', async (event) => {
      if (event.target?.closest('#admin-editor-form')) {
        saveEditorDraft();
        return;
      }
      if (event.target?.id !== 'admin-comment-post' || !adminState) return;
      const slug = event.target.value;
      adminState.selectedSlug = slug;
      const target = $('#admin-comment-list');
      if (!target) return;
      target.innerHTML = pageSkeleton('card', 2);
      if (!slug) {
        target.innerHTML = '<div class="empty-state"><h3>没有可管理评论的文章</h3></div>';
        return;
      }
      try {
        const comments = await api(`/api/posts/${encodeURIComponent(slug)}/comments`);
        if (adminState?.sequence !== routeSequence || adminState.selectedSlug !== slug) return;
        adminState.comments = comments;
        target.innerHTML = renderAdminCommentList(comments);
      } catch (error) {
        if (adminState?.sequence !== routeSequence || adminState.selectedSlug !== slug) return;
        target.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.error || '评论暂时无法加载。')}</p><button class="button button--quiet" type="button" data-admin-retry-comments>重试</button></div>`;
      }
    });

    app.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.id === 'message-form') {
        event.preventDefault();
        if (!guestbookState || guestbookState.submitting) return;
        const nameInput = $('#message-name', form);
        const contentInput = $('#message-content', form);
        const name = nameInput.value.trim();
        const content = contentInput.value.trim();
        const errors = {
          name: name ? '' : '请填写昵称。',
          content: content ? '' : '请填写留言内容。',
          form: '',
        };
        $('[data-message-error="name"]', form).textContent = errors.name;
        $('[data-message-error="content"]', form).textContent = errors.content;
        nameInput.setAttribute('aria-invalid', String(Boolean(errors.name)));
        contentInput.setAttribute('aria-invalid', String(Boolean(errors.content)));
        if (Array.from(name).length > 30) errors.name = '昵称不能超过 30 字。';
        if (Array.from(content).length > 500) errors.content = '留言不能超过 500 字。';
        $('[data-message-error="name"]', form).textContent = errors.name;
        $('[data-message-error="content"]', form).textContent = errors.content;
        nameInput.setAttribute('aria-invalid', String(Boolean(errors.name)));
        contentInput.setAttribute('aria-invalid', String(Boolean(errors.content)));
        if (errors.name || errors.content) return;
        guestbookState.submitting = true;
        const submit = $('button[type="submit"]', form);
        submit.disabled = true;
        try {
          const created = await api('/api/messages', { method: 'POST', body: { name, content } });
          if (guestbookState?.sequence !== routeSequence) return;
          guestbookState.messages.unshift(created);
          renderGuestbookMessages(guestbookState.messages);
          form.reset();
          $('#message-count').textContent = '0 / 500 字';
          toast('留言已发送');
        } catch (error) {
          $('[data-message-error="form"]', form).textContent = error.error || '留言发送失败，请稍后重试。';
          if (error.status === 429) toast('请稍等片刻再提交留言。', 'error');
          else toast(error.error || '留言发送失败。', 'error');
        } finally {
          if (guestbookState) guestbookState.submitting = false;
          submit.disabled = false;
        }
        return;
      }
      if (form.id === 'admin-login-form') {
        event.preventDefault();
        const password = $('#admin-password', form).value;
        const error = $('[data-login-error]', form);
        if (!password) {
          error.textContent = '请输入管理员密码。';
          $('#admin-password', form).setAttribute('aria-invalid', 'true');
          return;
        }
        error.textContent = '';
        try {
          await api('/api/login', { method: 'POST', body: { password } });
          toast('登录成功');
          if (location.hash === '#/admin') renderAdmin(currentRoute, routeSequence);
          else location.hash = '#/admin';
        } catch (requestError) {
          error.textContent = requestError.error || '登录失败，请重试。';
          $('#admin-password', form).setAttribute('aria-invalid', 'true');
        }
        return;
      }
      if (form.id === 'admin-editor-form') {
        event.preventDefault();
        const title = $('#editor-title', form).value.trim();
        const content = $('#editor-content', form).value;
        const slug = $('#editor-slug', form).value.trim();
        const rawTags = $('#editor-tags', form).value.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean);
        const errors = {
          title: title ? '' : '请填写标题。',
          content: content.trim() ? '' : '请填写正文。',
          slug: slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? 'Slug 只允许小写英文、数字和连字符。' : '',
          tags: rawTags.length > 20 ? '标签最多 20 个。' : rawTags.some((tag) => Array.from(tag).length > 30) ? '每个标签不能超过 30 字。' : '',
        };
        Object.entries(errors).forEach(([name, message]) => {
          const field = form.querySelector(`[data-editor-error="${name}"]`);
          if (field) field.textContent = message;
        });
        $('#editor-title', form).setAttribute('aria-invalid', String(Boolean(errors.title)));
        $('#editor-content', form).setAttribute('aria-invalid', String(Boolean(errors.content)));
        if (Object.values(errors).some(Boolean)) return;
        const requestedStatus = event.submitter?.dataset.saveStatus || $('#editor-status', form).value;
        const body = {
          title, slug, summary: $('#editor-summary', form).value.trim(), content,
          tags: [...new Set(rawTags)], cover: $('#editor-cover', form).value,
          status: requestedStatus, pinned: $('#editor-pinned', form).checked,
        };
        const submitButtons = $$('button[type="submit"]', form);
        submitButtons.forEach((button) => { button.disabled = true; });
        try {
          if (requestedStatus === 'draft') $('#editor-status', form).value = 'draft';
          const originalSlug = form.dataset.originalSlug;
          await api(originalSlug ? `/api/posts/${encodeURIComponent(originalSlug)}` : '/api/posts', {
            method: originalSlug ? 'PUT' : 'POST', body,
          });
          try { localStorage.removeItem(form.dataset.draftKey); } catch { /* Storage can be unavailable. */ }
          toast(requestedStatus === 'published' ? '文章已发布' : '草稿已保存');
          location.hash = '#/admin/posts';
        } catch (error) {
          if (error.status === 401) renderAdminLogin('登录状态已失效，请重新登录。');
          else toast(error.error || '保存文章失败，请检查内容后重试。', 'error');
        } finally {
          submitButtons.forEach((button) => { button.disabled = false; });
        }
      }
    });

    app.addEventListener('keydown', (event) => {
      const card = event.target.closest('.post-card[tabindex="0"]');
      if (card && (event.key === 'Enter' || event.key === ' ')) {
        if (event.target.closest('a, button')) return;
        event.preventDefault();
        location.hash = postHref({ slug: card.dataset.postSlug });
      }
    });
  }

  initializeTheme();
  setFooterYear();
  bindGlobalEvents();
  loadSiteStats();
  navigate();
})();
