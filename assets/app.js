(() => {
  const STORAGE_KEY = 'vl_my_proposals';
  const EDIT_WINDOW_MS = 60 * 60 * 1000;
  const CHAPTERS = {
    pending: { title: 'Вынесено на рассмотрение', label: 'На рассмотрении' },
    approved: { title: 'Утверждено и взято в работу', label: 'В работе' },
    done: { title: 'Выполненные', label: 'Выполнено' },
  };

  const grid = document.getElementById('proposals-grid');
  const chapterTitle = document.getElementById('chapter-title');
  const chapterCount = document.getElementById('chapter-count');
  const chapterPanel = document.getElementById('chapter-panel');
  const chapterEmpty = document.getElementById('chapter-empty');
  const errorBox = document.getElementById('proposals-error');
  const retryBtn = document.getElementById('retry-proposals');
  const refreshBtn = document.getElementById('refresh-proposals');

  const tabs = [...document.querySelectorAll('[role="tab"]')];

  const form = document.getElementById('proposal-form');
  const authorInput = document.getElementById('author');
  const titleInput = document.getElementById('title');
  const textInput = document.getElementById('text');
  const imageInput = document.getElementById('image');
  const honeypotInput = document.getElementById('website');
  const submitBtn = document.getElementById('submit-proposal');
  const formStatus = document.getElementById('form-status');
  const editBanner = document.getElementById('edit-banner');
  const cancelEditBtn = document.getElementById('cancel-edit');

  let proposals = [];
  let activeTab = 'pending';
  let editState = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function isHttpUrl(value) {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function pluralize(n, forms) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
    return forms[2];
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function initials(author) {
    const text = typeof author === 'string' ? author.trim() : '';
    return text ? text[0].toUpperCase() : '?';
  }

  function setStatus(node, message, kind = '') {
    node.textContent = message;
    node.className = `status${kind ? ` ${kind}` : ''}`;
  }

  function loadMyProposals() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveMyProposals(map) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // localStorage may be unavailable
    }
  }

  function cleanupMyProposals() {
    const my = loadMyProposals();
    const now = Date.now();
    let changed = false;
    for (const [id, entry] of Object.entries(my)) {
      if (!entry || typeof entry.expiresAt !== 'number' || now > entry.expiresAt + 7 * 24 * 60 * 60 * 1000) {
        delete my[id];
        changed = true;
      }
    }
    if (changed) saveMyProposals(my);
    return my;
  }

  function renderCounts() {
    const counts = { pending: 0, approved: 0, done: 0 };
    for (const proposal of proposals) {
      if (Object.prototype.hasOwnProperty.call(counts, proposal.status)) counts[proposal.status] += 1;
    }
    for (const [status, count] of Object.entries(counts)) {
      document.querySelectorAll(`[data-count="${status}"]`).forEach((node) => { node.textContent = String(count); });
      document.querySelectorAll(`[data-stat="${status}"]`).forEach((node) => { node.textContent = String(count); });
    }
  }

  function startEdit(proposal, editToken) {
    editState = { id: proposal.id, editToken };
    authorInput.value = proposal.author && proposal.author !== 'Аноним' ? proposal.author : '';
    titleInput.value = proposal.title || '';
    textInput.value = proposal.text || '';
    imageInput.value = proposal.image || '';
    editBanner.hidden = false;
    submitBtn.textContent = 'Сохранить изменения';
    setStatus(formStatus, 'Можно изменить обращение в течение часа после отправки.', '');
    document.getElementById('submit').scrollIntoView({ behavior: 'smooth', block: 'start' });
    titleInput.focus({ preventScroll: true });
  }

  function exitEditMode(resetForm = true) {
    editState = null;
    editBanner.hidden = true;
    if (resetForm) form.reset();
    submitBtn.textContent = 'Отправить предложение';
  }

  function renderProposalCard(proposal, index, myProposals) {
    const card = el('article', 'proposal-card');

    const top = el('div', 'proposal-top');
    top.append(el('span', 'proposal-id', `№ ${String(index + 1).padStart(2, '0')}`));
    const badge = el('span', `status-badge status-${proposal.status}`, CHAPTERS[proposal.status] ? CHAPTERS[proposal.status].label : proposal.status);
    top.append(badge);
    card.append(top);

    const author = el('div', 'proposal-author');
    author.append(el('span', 'author-mark', initials(proposal.author)));
    const authorText = el('span', '', 'Автор: ');
    authorText.append(el('strong', '', proposal.author || 'Аноним'));
    author.append(authorText);
    card.append(author);

    card.append(el('h4', '', proposal.title || 'Без названия'));
    if (proposal.text) card.append(el('p', 'proposal-text', proposal.text));

    if (isHttpUrl(proposal.image) && proposal.image) {
      const img = document.createElement('img');
      img.className = 'proposal-image';
      img.src = proposal.image;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      card.append(img);
    }

    const footer = el('div', 'proposal-footer');
    const created = Date.parse(proposal.createdAt);
    const updated = Date.parse(proposal.updatedAt);
    const edited = Number.isFinite(created) && Number.isFinite(updated) && updated - created > 1000;
    footer.append(el('span', 'proposal-date', `${formatDate(proposal.createdAt)}${edited ? ' · изменено' : ''}`));

    const own = myProposals[proposal.id];
    if (own) {
      const now = Date.now();
      if (proposal.status === 'pending' && now < own.expiresAt) {
        const ownWrap = el('div', 'own-wrap');
        ownWrap.append(el('span', 'own-note', `Ваше · до ${formatTime(own.expiresAt)}`));
        const editBtn = el('button', 'button button-gold button-small', 'Редактировать');
        editBtn.type = 'button';
        editBtn.addEventListener('click', () => startEdit(proposal, own.editToken));
        ownWrap.append(editBtn);
        footer.append(ownWrap);
      } else if (proposal.status === 'pending') {
        footer.append(el('span', 'own-note', 'Ваше · срок правки истёк'));
      } else {
        footer.append(el('span', 'own-note', 'Ваше предложение'));
      }
    }

    card.append(footer);
    return card;
  }

  function renderChapter() {
    const list = proposals
      .filter((proposal) => proposal.status === activeTab)
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    const myProposals = cleanupMyProposals();

    grid.setAttribute('aria-busy', 'false');
    if (!list.length) {
      grid.replaceChildren();
      chapterEmpty.hidden = false;
      chapterCount.textContent = '0';
      return;
    }

    chapterEmpty.hidden = true;
    chapterCount.textContent = `${list.length} ${pluralize(list.length, ['предложение', 'предложения', 'предложений'])}`;
    grid.replaceChildren(...list.map((proposal, index) => renderProposalCard(proposal, index, myProposals)));
  }

  function activateTab(tabName) {
    if (!CHAPTERS[tabName]) return;
    activeTab = tabName;
    for (const tab of tabs) {
      const selected = tab.dataset.tab === tabName;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
    }
    chapterTitle.textContent = CHAPTERS[tabName].title;
    const selectedTab = tabs.find((tab) => tab.dataset.tab === tabName);
    if (chapterPanel && selectedTab) chapterPanel.setAttribute('aria-labelledby', selectedTab.id);
    renderChapter();
  }

  async function loadProposals() {
    grid.setAttribute('aria-busy', 'true');
    errorBox.hidden = true;
    refreshBtn.disabled = true;
    try {
      const response = await fetch('/api/proposals', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      proposals = Array.isArray(data.proposals) ? data.proposals : [];
      renderCounts();
      renderChapter();
    } catch (err) {
      console.error('Failed to load proposals:', err);
      grid.replaceChildren();
      chapterEmpty.hidden = true;
      errorBox.hidden = false;
    } finally {
      grid.setAttribute('aria-busy', 'false');
      refreshBtn.disabled = false;
    }
  }

  async function fetchChallenge() {
    const response = await fetch('/api/challenge', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Не удалось получить задание для проверки.');
    return response.json();
  }

  function hasLeadingZeroBits(bytes, bits) {
    const full = Math.floor(bits / 8);
    for (let i = 0; i < full; i += 1) if (bytes[i] !== 0) return false;
    const rem = bits % 8;
    if (!rem) return true;
    const mask = (0xff << (8 - rem)) & 0xff;
    return (bytes[full] & mask) === 0;
  }

  async function solvePow(challenge) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Браузер не поддерживает проверку отправки. Откройте сайт по HTTPS.');
    }
    const encoder = new TextEncoder();
    const { challenge: c, difficulty, token } = challenge;
    for (let nonce = 0; nonce < 2000000; nonce += 1) {
      const digest = new Uint8Array(await window.crypto.subtle.digest('SHA-256', encoder.encode(`${c}:${nonce}`)));
      if (hasLeadingZeroBits(digest, difficulty)) return { token, nonce: String(nonce) };
    }
    throw new Error('Не удалось пройти проверку. Попробуйте ещё раз.');
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const nextIndex = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      const nextTab = tabs[nextIndex];
      activateTab(nextTab.dataset.tab);
      nextTab.focus();
    });
  });

  refreshBtn.addEventListener('click', loadProposals);
  retryBtn.addEventListener('click', loadProposals);
  cancelEditBtn.addEventListener('click', () => {
    exitEditMode(true);
    setStatus(formStatus, '', '');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const payload = {
      author: authorInput.value.trim(),
      title: titleInput.value.trim(),
      text: textInput.value.trim(),
      image: imageInput.value.trim(),
    };

    if (payload.title.length < 3) {
      setStatus(formStatus, 'Укажите заголовок (минимум 3 символа).', 'err');
      titleInput.focus();
      return;
    }
    if (payload.text.length < 10) {
      setStatus(formStatus, 'Опишите предложение подробнее (минимум 10 символов).', 'err');
      textInput.focus();
      return;
    }
    if (!isHttpUrl(payload.image)) {
      setStatus(formStatus, 'Ссылка на изображение должна начинаться с http:// или https://.', 'err');
      imageInput.focus();
      return;
    }

    submitBtn.disabled = true;
    try {
      if (editState) {
        submitBtn.textContent = 'Сохраняем…';
        setStatus(formStatus, 'Сохраняем изменения…');
        const response = await fetch('/api/proposals', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ ...payload, id: editState.id, editToken: editState.editToken }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error((data && data.error) || `Ошибка запроса (${response.status})`);
        exitEditMode(true);
        setStatus(formStatus, 'Изменения сохранены.', 'ok');
        await loadProposals();
      } else {
        submitBtn.textContent = 'Проверка…';
        setStatus(formStatus, 'Проверяем, что вы не робот…');
        const challenge = await fetchChallenge();
        const pow = await solvePow(challenge);
        submitBtn.textContent = 'Отправляем…';
        setStatus(formStatus, 'Отправляем предложение…');

        const response = await fetch('/api/proposals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ ...payload, hp: honeypotInput.value, pow }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error((data && data.error) || `Ошибка запроса (${response.status})`);

        if (data && data.proposal && data.editToken) {
          const my = loadMyProposals();
          my[data.proposal.id] = {
            editToken: data.editToken,
            createdAt: Date.parse(data.proposal.createdAt),
            expiresAt: Date.parse(data.editExpiresAt),
          };
          saveMyProposals(my);
        }

        form.reset();
        activateTab('pending');
        setStatus(formStatus, 'Предложение опубликовано. В течение часа его можно изменить.', 'ok');
        await loadProposals();
      }
    } catch (err) {
      setStatus(formStatus, err.message, 'err');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = editState ? 'Сохранить изменения' : 'Отправить предложение';
    }
  });

  activateTab('pending');
  loadProposals();
})();
