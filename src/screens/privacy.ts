/**
 * How privacy works, and how to check it yourself.
 * Plain English first, then checks anyone can run, then the technical detail.
 */
import { SOURCE_URL } from '../config';
import { h, replace } from '../ui/dom';
import { footer, topbar } from './common';

export function renderPrivacy(root: HTMLElement) {
  document.title = 'How Keyring keeps your data private, and how to check · Keyring';
  const step = (title: string, ...body: (string | Node)[]) => h('li', null, h('b', null, title), ' ', ...body);
  const code = (s: string) => h('code', null, s);

  replace(
    root,
    h(
      'main',
      { class: 'page' },
      topbar({ nav: 'privacy' }),
      h(
        'article',
        { class: 'prose' },
        h('h1', null, 'A locked box, and you hold the key'),
        h('p', { class: 'lede' }, "Keyring has no accounts, no emails and no cookies. Split groups are encrypted on your phone before they're saved, and QR codes never leave your device. Here's exactly how, and how to check it yourself."),

        h('h2', null, 'Keyring Split'),
        h('h3', null, 'The link is the key'),
        h('p', null, 'When you start a group, your phone makes a long random key. It goes in the link you share, after the # sign. Browsers never send the part after # to a server, so we never see it.'),
        h('h3', null, 'We only store a locked box'),
        h('p', null, "Your phone locks the whole group (names, costs, payments, everything) with that key before it's sent. We store the locked box and nothing else: no names, no amounts, no IP addresses, no request logs. We can't open it."),
        h('h3', null, 'When it’s deleted'),
        h(
          'ul',
          null,
          h('li', null, 'Whoever starts the group can end it. That deletes it from our server straight away.'),
          h('li', null, "Costs in another currency are converted on your phone. It fetches the European Central Bank's daily rates from our server: the same list for everyone, so the request says nothing about your group, its amounts or its currencies."),
          h('li', null, 'Groups nobody touches for 30 days delete themselves.'),
          h('li', null, "Your phone remembers which groups you're in, on this device only. You can forget a group at any time."),
        ),
        h('h3', null, 'What that means for you'),
        h('p', null, "Lose every copy of the link and the group can't be recovered, not even by us. Anyone you give the link to can open the group, so share it only with the people you're splitting with."),
        h('h3', null, 'What we can still see'),
        h(
          'ul',
          null,
          h('li', null, 'That a group exists, and roughly how big it is, rounded to the nearest 1 KiB. Not its name, people or amounts.'),
          h('li', null, 'Anyone with the full link can open the group. That’s how sharing works, so share it only with the group.'),
          h('li', null, 'Cloudflare hosts the site, so like any web host it carries the traffic. It never gets the key.'),
          h('li', null, 'If someone changed the code we serve, it could take keys. That’s why the code is public: you can check what runs.'),
        ),

        h('h2', null, 'Keyring QR'),
        h('p', null, 'QR codes are made in your browser. What you type, including Wi-Fi passwords, is never sent anywhere. The codes are static: your link goes straight into the pattern, so nothing passes through us and nothing can switch a code off or count its scans.'),

        h('h2', null, 'Check it yourself'),
        h('p', null, "You don't have to take our word for any of this."),
        h(
          'ol',
          null,
          step('QR, offline:', 'open ', h('a', { href: '/qr' }, 'keyring.site/qr'), ' and make any code. Then turn on airplane mode and make another, with a Wi-Fi password if you like. It still works and still downloads, because nothing is sent.'),
          step(
            'Split, in your browser:',
            "on a computer, open a group and your browser's developer tools (usually F12), then the Network tab. Add a cost and click the request to ",
            code('/api/blob/…'),
            '. You\'ll see only ',
            code('ciphertext'),
            ": scrambled text, with none of your names or amounts in it. The address never includes the part of your link after #.",
          ),
          SOURCE_URL
            ? step('Read the code:', 'everything that runs on this site is public at ', h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'), ', including the encryption and the tests that pin it down.')
            : null,
        ),

        h('h2', null, 'What we count'),
        h('p', null, 'We keep plain daily totals of what happens, like "12 costs added today" or "3 groups created". Each one is just the name of the action and a number. No group, person, phone, page address or IP address is attached, and nothing from inside your group is ever sent. Each batch also carries the version number of our list of counts, which is the same for everyone.'),
        h('p', null, 'When you arrive from another site, we count only which kind of site it was, from a fixed list (such as "Google", "Reddit" or "ChatGPT"), and which Keyring page you landed on. Search engines don\'t tell us what you searched for, and we never record the address you came from. A tagged link, like one ending in ?utm_source=email, is counted the same way, then the tag is removed from the address. A campaign label (utm_campaign) is only counted if it is on our fixed list; anything else counts as "other" and is never recorded. None of this runs on group links.'),
        h('p', null, 'On the homepage we also count "I want this" taps and how often the "Coming next" list is seen, so we know what to build next. Across the site we count which kind of link opened a tool (the header, the footer, a homepage tag or a guide). For QR codes we count that a code was made, downloaded or copied, which type it was and whether it passed the scan check, never what is in it. For Split we count the reason a group could not be created or a link could not be opened, from a fixed list, never an error message.'),
        h('p', null, 'If your browser sends Do Not Track or Global Privacy Control, we count nothing at all. Every name we can count is listed in the public source code, and the server rejects anything else.'),
        h('p', null, "Separately, Cloudflare Web Analytics counts visits to the homepage, the guides and the 404 page. It uses no cookies and doesn't track you across sites. It isn't loaded on Split or QR pages at all."),

        h('h2', null, 'The technical detail'),
        h(
          'ul',
          null,
          h('li', null, 'Group links hold a 128-bit random group ID and a 256-bit random key, made with your browser\'s Web Crypto.'),
          h('li', null, 'Two keys are derived from the link key with HKDF-SHA-256: one for AES-256-GCM encryption, one to prove you may save changes.'),
          h('li', null, 'Every save is encrypted with a fresh random IV, padded to the nearest 1 KiB so its exact size doesn\'t leak, and bound to its group ID.'),
          h('li', null, 'The server keeps only the ciphertext, a revision number and SHA-256 hashes of the write token and of an owner token that only the creator\'s phone holds.'),
          h('li', null, 'Cloudflare hosts the site, so like any web host it handles the network traffic. It never sees the key or the contents.'),
        ),
      ),
      footer(),
    ),
  );
}
