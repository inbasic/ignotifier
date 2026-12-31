/* global api, gmail, action, selected, locale */
'use strict';

{
  const hiddens = ['STARRED', 'Inbox', 'INBOX'];

  let response;
  let root;
  let query;
  let inprogress = '';
  // accounts without access to the basic HTML view -> the link to allow it
  const denied = new Map();

  const star = url => {
    const id = gmail.get.id(url);

    const o = response.filter(o => o.thread === id).shift();
    if (o) {
      document.body.dataset.star = o.labels.some(s => s === 'STARRED');
    }
    else {
      document.body.dataset.star = 'hide';
    }
  };

  const labels = url => {
    return;
    const id = gmail.get.id(url);
    const o = response.filter(o => o.thread === id).shift();
    if (o) {
      const parent = document.getElementById('labels');
      const t = document.getElementById('label-template');
      parent.textContent = '';
      o.labels.map(s => s === '^i' ? 'Inbox' : s).filter(s => s.startsWith('^') === false && hiddens.indexOf(s) === -1).forEach(label => {
        const clone = document.importNode(t.content, true);
        clone.querySelector('span').textContent = label;
        clone.querySelector('div').dataset.value = label;
        parent.appendChild(clone);
      });

      document.body.dataset.labels = true;
    }
    else {
      document.body.dataset.labels = false;
    }
  };

  const update = (q = query, callback = () => {}) => {
    // the user may select another account before the response
    const {rootLink} = selected.parent.xml;

    chrome.runtime.sendMessage({
      method: 'gmail.search',
      url: rootLink,
      query: q
    }, r => {
      if (r && r.permission) {
        denied.set(rootLink, r.permission);
      }
      else if (!r || r instanceof Error) {
        console.error(r);
      }
      else {
        response = r;
        query = q;
        root = rootLink;
      }
      callback(r);
    });
  };

  const fetch = (url = selected.entry.link) => {
    const {rootLink, label} = selected.parent.xml;

    document.body.dataset.labels = false;
    document.body.dataset.star = 'hide';
    document.getElementById('star').title = '';

    const q = 'in:' + (label || 'inbox') + ' is:unread';
    if (denied.has(rootLink)) {
      document.body.dataset.star = 'permission';
      document.getElementById('star').title = locale.get('popup_star_permission');
    }
    else if (q === query && root === rootLink && response) {
      star(url);
      labels(url);
    }
    else {
      const id = rootLink + ' ' + q;
      if (inprogress === id) {
        console.info('update is rejected; duplicated');
      }
      else {
        inprogress = id;
        update(q, r => {
          // a failed lookup must not block the next one
          if (inprogress === id) {
            inprogress = '';
          }
          // display the result for the email that is selected now
          if (r) {
            fetch();
          }
        });
      }
    }
  };

  api.on('update-full-content', fetch);

  document.getElementById('star').addEventListener('click', () => {
    if (document.body.dataset.star === 'permission') {
      chrome.runtime.sendMessage({
        method: 'gmail.permission',
        url: denied.get(selected.parent.xml.rootLink)
      });
      return;
    }
    const cmd = document.body.dataset.star === 'true' ? 'xst' : 'st';
    action(cmd, selected.entry.link, update);
    document.body.dataset.star = cmd === 'xst' ? 'false' : 'true';
  });
  document.getElementById('labels').addEventListener('click', ({target}) => {
    const cmd = target.dataset.cmd;
    if (cmd === 'remove-label') {
      const div = target.closest('div');
      const label = div.dataset.value;
      action('rc_' + label, selected.entry.link, update);
      div.remove();
    }
  });
}
