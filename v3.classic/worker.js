/* global checkEmails, repeater, sound, offscreen, Resolved */

if (typeof importScripts !== 'undefined') {
  self.importScripts('/core/utils/log.js');
  self.importScripts('/core/open.js');
  self.importScripts('/core/offscreen.js');
  self.importScripts('/core/context.js');
  self.importScripts('/core/button.js');
  self.importScripts('/core/sound.js');
  self.importScripts('/core/check.js');
  self.importScripts('/core/repeater.js');
  self.importScripts('/core/watch.js');
  self.importScripts('/core/inbox.js');
}

const toast = (message = 'Unknown Error') => chrome.notifications.create({
  type: 'basic',
  iconUrl: '/data/icons/notification/48.png',
  title: chrome.i18n.getMessage('gmail'),
  message
}, id => setTimeout(chrome.notifications.clear, 5000, id));

const onClicked = link => {
  if (link) {
    self.openLink(link);
    return;
  }
  chrome.storage.local.get({
    'url': 'https://mail.google.com/mail/u/0/',
    'smartOpen': true
  }, async prefs => {
    if (prefs.smartOpen) {
      try {
        // accounts unchecked under "Included Accounts" are not opened from the toolbar
        // also drop resolved entries and accounts left without a listed entry
        const objs = Resolved.apply(
          await checkEmails.getCached(),
          await Resolved.read()
        ).filter(o => o.meta?.ignored !== true && o.xml?.entries?.length);
        if (objs && objs.length) {
          // Selected account
          const unreadEntries = [].concat([], ...objs.map(obj => obj.xml.entries));
          // selecting the correct account
          if (unreadEntries.length) {
            const newestEntry = unreadEntries.sort(Resolved.newestFirst)[0];
            if (newestEntry) {
              self.checkEmails.opened(newestEntry.link);
              return self.openLink(newestEntry.link);
            }
          }
          try {
            const link = objs[0].xml.entries[0].link;
            self.checkEmails.opened(link);
            return self.openLink(link);
          }
          catch (e) {}
        }
      }
      catch (e) {}
    }
    return self.openLink(prefs.url);
  });
};

// user interactions
chrome.action.onClicked.addListener(() => onClicked());
chrome.commands.onCommand.addListener(command => {
  if (command === 'refresh') {
    repeater.reset('user.request');
  }
  else if (command === 'compose') {
    chrome.storage.local.get({
      compose: 'https://mail.google.com/mail/?ui=2&view=cm'
    }, prefs => self.openLink(prefs.compose));
  }
});

// messaging
chrome.runtime.onMessage.addListener((request, sender, response) => {
  const method = request.method;

  if (method === 'update' && request.forced) {
    repeater.reset('popup.forced');
  }
  else if (method === 'update') {
    repeater.reset('popup', 500);
  }
  else if (method === 'open') {
    const url = request.url;
    if (typeof url === 'string') {
      self.openLink(url);
    }
    else if (url.button === 2 || !url.link) {
      return;
    }
    else {
      // opening a mail marks it as read
      if (url.isPrivate !== true) {
        self.checkEmails.opened(url.link);
      }
      if (url.button === 1 || (url.button === 0 && (url.ctrlKey || url.metaKey))) {
        self.openLink(url.link, true, null, url.isPrivate);
      }
      else {
        self.openLink(url.link, null, null, url.isPrivate);
      }
    }
  }
  else if (method === 'test-play') {
    sound.play().catch(e => toast(e.message));
  }
  else if (method === 'gmail.action') {
    const {cmd, links} = request;
    chrome.storage.local.get({
      doReadOnArchive: true
    }, prefs => {
      request.prefs = prefs;
      offscreen.command({
        cmd: 'gmail.action',
        request
      }).then(e => {
        if (e === true) {
          response();
          // the feed cannot report it yet; store the links and let the panel
          // and the badge hide them until it does
          if (cmd !== 'st' && cmd !== 'xst') {
            Resolved.record(links).then(() => self.checkEmails.refresh());
          }
        }
        else {
          console.error(e);
          // do we have access to the basic HTML view?
          if (e.details && e.details.links && e.details.links.length) {
            self.openLink(e.details.links[0]);
            toast(chrome.i18n.getMessage('msg_6'));
          }
          else {
            toast(e.message || 'Unknown Error - 1');
          }
          response(e);
        }
      }).finally(() => repeater.reset('popup.action', 500));
    });

    return true;
  }
  else if (method === 'gmail.search') {
    offscreen.command({
      cmd: 'gmail.search',
      request
    }).then(r => {
      if (!r) {
        response();
        console.error('Empty response from offscreen');
      }
      else if (r.message) {
        // do we have access to the basic HTML view?
        // opening the link here would interrupt the user when the preview panel is displayed;
        // the panel offers it on the star button instead (gmail.permission)
        if (r.details && r.details.links && r.details.links.length) {
          response({permission: r.details.links[0]});
        }
        else {
          response();
        }
        console.error(r);
      }
      else {
        response(r.entries);
      }
    });
    return true;
  }
  else if (method === 'gmail.permission') {
    self.openLink(request.url);
    toast(chrome.i18n.getMessage('msg_6'));
  }
  else if (method === 'stop-sound') {
    sound.stop();
  }
  else if (method === 'get-at') {
    // the cookie lives on "/mail/u/N/" (and "/mail/u/N/s/"); without the trailing
    // slash the path does not match and the lookup comes back empty
    chrome.cookies.get({name: 'GMAIL_AT', url: 'https://mail.google.com/mail/u/' + request.n + '/'}, o => {
      response(o?.value);
    });
    return true;
  }
});

/* FAQs & Feedback */
{
  const {management, runtime: {onInstalled, setUninstallURL, getManifest}, storage, tabs} = chrome;
  if (navigator.webdriver !== true) {
    const {homepage_url: page, name, version} = getManifest();
    onInstalled.addListener(({reason, previousVersion}) => {
      management.getSelf(({installType}) => installType === 'normal' && storage.local.get({
        'faqs': true,
        'last-update': 0
      }, prefs => {
        if (reason === 'install' || (prefs.faqs && reason === 'update')) {
          const doUpdate = (Date.now() - prefs['last-update']) / 1000 / 60 / 60 / 24 > 45;
          if (doUpdate && previousVersion !== version) {
            tabs.query({active: true, lastFocusedWindow: true}, tbs => tabs.create({
              url: page + '?version=' + version + (previousVersion ? '&p=' + previousVersion : '') + '&type=' + reason,
              active: reason === 'install',
              ...(tbs && tbs.length && {index: tbs[0].index + 1})
            }));
            storage.local.set({'last-update': Date.now()});
          }
        }
      }));
    });
    setUninstallURL(page + '?rd=feedback&name=' + encodeURIComponent(name) + '&version=' + version);
  }
}
