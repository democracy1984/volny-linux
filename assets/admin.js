(() => {
  const REPO = 'democracy1984/volny-linux';
  const BRANCH = 'main';
  const FILE = 'cards.json';
  const API_URL = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
  const TOKEN_KEY = 'volny_gh_token';

  const tokenPanel = document.getElementById('token-panel');
  const tokenInput = document.getElementById('token');
  const saveTokenBtn = document.getElementById('save-token');
  const clearTokenBtn = document.getElementById('clear-token');
  const tokenStatus = document.getElementById('token-status');

  const form = document.getElementById('card-form');
  const titleInput = document.getElementById('title');
  const textInput = document.getElementById('text');
  const tagInput = document.getElementById('tag');
  const linkInput = document.getElementById('link');
  const imageInput = document.getElementById('image');
  const submitBtn = document.getElementById('submit-card');
  const formStatus = document.getElementById('form-status');

  const list = document.getElementById('card-list');
  const adminEmpty = document.getElementById('admin-empty');
  const adminError = document.getElementById('admin-error');
  const refreshBtn = document.getElementById('refresh');

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function updateTokenUI() {
    const hasToken = Boolean(getToken());
    tokenStatus.textContent = hasToken ? 'Токен сохранён' : 'Токен не задан';
    tokenStatus.className = `status${hasToken ? ' ok' : ''}`;
    tokenInput.placeholder = hasToken ? 'Токен сохранён — вставьте новый, чтобы заменить' : 'github_pat_...';
    if (!hasToken) tokenPanel.open = true;
  }

  function setStatus(node, message, kind = '') {
    node.textContent = message;
    node.className = `status${kind ? ` ${kind}` : ''}`;
  }

  function authHeaders(requireToken = false) {
    const token = getToken();
    if (requireToken && !token) {
      throw new Error('Сначала сохраните GitHub token в разделе «Доступ к GitHub».');
    }
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  function encodeBase64Utf8(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function decodeBase64Utf8(value) {
    const binary = atob(value.replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  }

  function githubErrorMessage(status, data) {
    const detail = data && typeof data.message === 'string' ? data.message : '';
    if (status === 401) return 'Токен недействителен или истёк.';
    if (status === 403) return 'Недостаточно прав у токена или превышен лимит GitHub.';
    if (status === 404) return 'Репозиторий или файл не найдены. Проверьте, что токену дан доступ к democracy1984/volny-linux.';
    if (status === 409 || status === 422) return 'Конфликт версий: файл изменился во время сохранения. Попробуйте ещё раз.';
    return `Ошибка GitHub (${status})${detail ? `: ${detail}` : ''}`;
  }

  async function readCards() {
    const response = await fetch(`${API_URL}?ref=${encodeURIComponent(BRANCH)}&t=${Date.now()}`, {
      headers: authHeaders(),
      cache: 'no-store',
    });

    if (response.status === 404) {
      return { cards: [], sha: null };
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
        throw new Error('Превышен лимит запросов GitHub. Подождите немного и повторите.');
      }
      throw new Error(githubErrorMessage(response.status, data));
    }

    if (!data || typeof data.content !== 'string') {
      throw new Error('GitHub вернул неожиданный ответ при чтении cards.json.');
    }

    let cards;
    try {
      cards = JSON.parse(decodeBase64Utf8(data.content));
    } catch {
      throw new Error('Файл cards.json повреждён: не удалось разобрать JSON.');
    }

    if (!Array.isArray(cards)) {
      throw new Error('Файл cards.json должен содержать массив карточек.');
    }

    return { cards, sha: data.sha };
  }

  async function putCards(cards, message, sha) {
    const content = `${JSON.stringify(cards, null, 2)}\n`;
    const payload = {
      message,
      content: encodeBase64Utf8(content),
      branch: BRANCH,
    };
    if (sha) payload.sha = sha;

    const response = await fetch(API_URL, {
      method: 'PUT',
      headers: {
        ...authHeaders(true),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      throw new Error(githubErrorMessage(response.status, data));
    }
  }

  async function mutateCards(mutator, message) {
    const { cards, sha } = await readCards();
    const next = mutator(cards);
    await putCards(next, message, sha);
    return next;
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

  function renderList(cards) {
    const items = cards.map((card) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      info.className = 'existing-info';

      const title = document.createElement('div');
      title.className = 'existing-title';
      title.textContent = typeof card.title === 'string' && card.title.trim() ? card.title.trim() : 'Без названия';
      info.append(title);

      const text = typeof card.text === 'string' ? card.text.trim() : '';
      if (text) {
        const description = document.createElement('div');
        description.className = 'existing-text';
        description.textContent = text;
        info.append(description);
      }

      const tag = typeof card.tag === 'string' ? card.tag.trim() : '';
      if (tag) {
        const tagNode = document.createElement('span');
        tagNode.className = 'existing-tag';
        tagNode.textContent = tag;
        info.append(tagNode);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'delete-button';
      removeBtn.textContent = 'Удалить';
      removeBtn.addEventListener('click', async () => {
        const label = title.textContent;
        if (!window.confirm(`Удалить карточку «${label}»?`)) return;
        removeBtn.disabled = true;
        removeBtn.textContent = 'Удаляем…';
        try {
          const next = await mutateCards(
            (current) => current.filter((item) => item.id !== card.id),
            `card: remove «${label}»`
          );
          renderList(next);
          setStatus(formStatus, 'Карточка удалена.', 'ok');
        } catch (err) {
          removeBtn.disabled = false;
          removeBtn.textContent = 'Удалить';
          setStatus(formStatus, err.message, 'err');
        }
      });

      li.append(info, removeBtn);
      return li;
    });

    list.replaceChildren(...items);
    adminEmpty.hidden = cards.length > 0;
  }

  async function loadAdminCards() {
    adminError.hidden = true;
    adminError.textContent = '';
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Загрузка…';

    try {
      const { cards } = await readCards();
      renderList(cards);
    } catch (err) {
      list.replaceChildren();
      adminEmpty.hidden = true;
      adminError.textContent = err.message;
      adminError.hidden = false;
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Обновить';
    }
  }

  saveTokenBtn.addEventListener('click', () => {
    const value = tokenInput.value.trim();
    if (!value) {
      setStatus(tokenStatus, 'Вставьте токен.', 'err');
      return;
    }
    localStorage.setItem(TOKEN_KEY, value);
    tokenInput.value = '';
    updateTokenUI();
    setStatus(tokenStatus, 'Токен сохранён в этом браузере.', 'ok');
    loadAdminCards();
  });

  clearTokenBtn.addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    tokenInput.value = '';
    updateTokenUI();
    setStatus(tokenStatus, 'Токен удалён из браузера.', '');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const title = titleInput.value.trim();
    const text = textInput.value.trim();
    const tag = tagInput.value.trim();
    const link = linkInput.value.trim();
    const image = imageInput.value.trim();

    if (!title) {
      setStatus(formStatus, 'Укажите заголовок.', 'err');
      titleInput.focus();
      return;
    }
    if (!text) {
      setStatus(formStatus, 'Добавьте текст карточки.', 'err');
      textInput.focus();
      return;
    }
    if (!isHttpUrl(link)) {
      setStatus(formStatus, 'Ссылка должна начинаться с http:// или https://.', 'err');
      linkInput.focus();
      return;
    }
    if (!isHttpUrl(image)) {
      setStatus(formStatus, 'Ссылка на изображение должна начинаться с http:// или https://.', 'err');
      imageInput.focus();
      return;
    }

    const card = {
      id: typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `card-${Date.now()}`,
      title,
      text,
      link,
      image,
      tag,
      createdAt: new Date().toISOString(),
    };

    submitBtn.disabled = true;
    submitBtn.textContent = 'Публикуем…';
    setStatus(formStatus, 'Сохраняем в GitHub…');

    try {
      const next = await mutateCards((cards) => [card, ...cards], `card: add «${title}»`);
      form.reset();
      renderList(next);
      setStatus(formStatus, 'Карточка опубликована. Vercel обновит сайт в течение минуты.', 'ok');
    } catch (err) {
      setStatus(formStatus, err.message, 'err');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Опубликовать';
    }
  });

  refreshBtn.addEventListener('click', loadAdminCards);

  updateTokenUI();
  loadAdminCards();
})();
