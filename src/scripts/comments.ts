// 评论区前端逻辑（由 Comments.astro 通过 <script> 引入）
export function initComments(path: string, remoteBase?: string) {
  const listEl = document.getElementById('comment-list');
  const countEl = document.getElementById('comment-count');
  const form = document.getElementById('comment-form') as HTMLFormElement | null;
  const hint = document.getElementById('comment-hint');
  const replyNotice = document.getElementById('comment-reply-notice');
  const replyCancel = document.getElementById('comment-reply-cancel');
  const parentIdInput = document.getElementById('comment-parent') as HTMLInputElement | null;

  // 本地预览（localhost / 127.0.0.1）没有 Pages Functions，改走线上接口
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(location.hostname);
  const apiBase = local && remoteBase ? remoteBase.replace(/\/$/, '') : '/api/comments';

  let replyTo: { id: string; nick: string } | null = null;

  function timeText(ts: number) {
    const d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function hueOf(s: string) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }

  function avatar(nick: string, isAdmin: boolean) {
    const span = document.createElement('span');
    span.className = 'comment__avatar' + (isAdmin ? ' comment__avatar--admin' : '');
    span.style.background = `hsl(${hueOf(nick)} ${isAdmin ? 70 : 55}% ${isAdmin ? 45 : 42}%)`;
    span.textContent = nick.slice(0, 1).toUpperCase();
    return span;
  }

  function renderItem(c: any, isChild: boolean) {
    const item = document.createElement('div');
    item.className = 'comment' + (isChild ? ' comment--child' : '');

    const head = document.createElement('div');
    head.className = 'comment__head';
    head.appendChild(avatar(c.nick, Number(c.is_admin) === 1));

    const who = document.createElement('div');
    who.className = 'comment__who';
    const nick = document.createElement('span');
    nick.className = 'comment__nick';
    nick.textContent = c.nick;
    who.appendChild(nick);
    if (Number(c.is_admin) === 1) {
      const badge = document.createElement('span');
      badge.className = 'comment__badge';
      badge.textContent = '站长';
      who.appendChild(badge);
    }
    if (c.site) {
      const a = document.createElement('a');
      a.className = 'comment__site';
      a.href = c.site;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = c.site.replace(/^https?:\/\//, '');
      who.appendChild(a);
    }
    head.appendChild(who);

    const time = document.createElement('time');
    time.className = 'comment__time';
    time.setAttribute('datetime', new Date(Number(c.created_at)).toISOString());
    time.textContent = timeText(c.created_at);
    head.appendChild(time);

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'comment__reply';
    replyBtn.dataset.id = c.id;
    replyBtn.dataset.nick = c.nick;
    replyBtn.textContent = '回复';
    head.appendChild(replyBtn);

    const body = document.createElement('div');
    body.className = 'comment__body';
    body.textContent = c.content;

    item.appendChild(head);
    item.appendChild(body);
    return item;
  }

  function setReplyTarget(target: { id: string; nick: string } | null) {
    replyTo = target;
    if (parentIdInput) parentIdInput.value = target ? target.id : '';
    if (replyNotice) {
      replyNotice.hidden = !target;
      if (target) {
        replyNotice.querySelector('[data-nick]')!.textContent = target.nick;
      }
    }
    if (target && form) {
      const ta = form.querySelector('textarea');
      if (ta) {
        ta.focus();
        ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function render(comments: any[]) {
    if (!listEl) return;
    listEl.textContent = '';
    if (!comments.length) {
      const empty = document.createElement('p');
      empty.className = 'comments__empty';
      empty.textContent = '还没有评论，来抢沙发。';
      listEl.appendChild(empty);
      if (countEl) countEl.textContent = '（0）';
      return;
    }
    const byId: Record<string, any> = {};
    comments.forEach((c) => { byId[c.id] = c; });
    const roots = comments.filter((c) => !c.parent_id || !byId[c.parent_id]);
    const children: Record<string, any[]> = {};
    comments.forEach((c) => {
      if (c.parent_id && byId[c.parent_id]) {
        (children[c.parent_id] = children[c.parent_id] || []).push(c);
      }
    });
    roots.forEach((c) => {
      listEl.appendChild(renderItem(c, false));
      (children[c.id] || []).forEach((kid) => listEl.appendChild(renderItem(kid, true)));
    });
    if (countEl) countEl.textContent = `（${comments.length}）`;
  }

  function setHint(text: string, isError: boolean) {
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.toggle('is-error', !!isError);
  }

  function load() {
    return fetch(apiBase + '?path=' + encodeURIComponent(path))
      .then((r) => r.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        render(data.comments || []);
      })
      .catch((e) => {
        if (!listEl) return;
        listEl.textContent = '';
        const p = document.createElement('p');
        p.className = 'comments__empty';
        const m = String(e?.message || e);
        p.textContent = /Unexpected token|JSON|<html/i.test(m)
          ? '评论服务暂时不可用，请稍后再试。'
          : '评论加载失败：' + m;
        listEl.appendChild(p);
      });
  }

  // 点「回复」：事件委托，避免每条注释都绑一次
  if (listEl) {
    listEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.comment__reply') as HTMLElement | null;
      if (!btn) return;
      setReplyTarget({ id: btn.dataset.id!, nick: btn.dataset.nick || '' });
    });
  }

  if (replyCancel) {
    replyCancel.addEventListener('click', () => setReplyTarget(null));
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const payload = {
        path,
        nick: String(fd.get('nick') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        site: String(fd.get('site') || '').trim(),
        content: String(fd.get('content') || '').trim(),
        parentId: replyTo ? replyTo.id : undefined,
      };
      setHint('发表中…', false);
      fetch(apiBase, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
        .then((res) => {
          if (!res.ok) throw new Error(res.data.error || '发表失败');
          form.reset();
          setReplyTarget(null);
          setHint('已发表。', false);
          return load();
        })
        .catch((err) => setHint(err.message, true));
    });
  }

  load();
}
