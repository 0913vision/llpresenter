// NOTE(0913vision): the page code needs a DOM, so this file runs under @vitest-environment jsdom.
import {beforeAll, beforeEach, expect, it, vi} from 'vitest';
import {STUDIO_DETAIL_LIMIT} from '@core/schema/youtube/studioProtocol';
import {
  inspectStudio,
  observeStudio,
  type PageRequest,
  STUDIO_LABELS,
  studioBroadcastUrl,
  studioPage,
} from '@main/youtube/studioPage';

const PATH = new URL(studioBroadcastUrl('broadcast1')).pathname;

function hiddenInTree(element: Element | null): boolean {
  if (!element) return false;
  if (element.matches('[data-hidden]')) return true;
  const root = element.getRootNode();
  return hiddenInTree(
    element.parentElement ?? (root instanceof ShadowRoot ? root.host : null),
  );
}

function request(action: PageRequest['action']): PageRequest {
  return {
    action,
    studioOrigin: location.origin,
    path: PATH,
    detailLimit: STUDIO_DETAIL_LIMIT,
    labels: STUDIO_LABELS,
  };
}

beforeAll(() => {
  // NOTE(0913vision): jsdom has no layout, so everything not marked hidden counts as drawn and innerText is its text.
  Object.defineProperty(HTMLElement.prototype, 'getClientRects', {
    value(this: HTMLElement) {
      return hiddenInTree(this) ? [] : [{}];
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {value() {}});
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
});

beforeEach(() => {
  history.replaceState(null, '', `${PATH}?hl=ko`);
  document.body.innerHTML = '';
});

it.each(['Cancel', '닫기'] as const)(
  'closes a verified Studio dialog using %s without saving again',
  label => {
    document.body.innerHTML = `
      <button>Save</button>
      <tp-yt-paper-dialog>
        <div role="tab">Customization</div>
        <button>${label}</button>
      </tp-yt-paper-dialog>`;
    const dialog = document.querySelector('tp-yt-paper-dialog');
    const close = dialog?.querySelector('button');
    close?.addEventListener('click', () => dialog?.remove());
    const save = vi.fn();
    document.querySelector('button')?.addEventListener('click', save);
    expect(inspectStudio(request('closeDialog')).state).toBe('waiting');
    expect(inspectStudio(request('closeDialog')).state).toBe('done');
    expect(save).not.toHaveBeenCalled();
  },
);

it.each(['readReplay', 'saved'] as const)(
  'keeps the observer timing for %s when evaluating in Studio',
  async action => {
    const evaluate = vi.fn().mockResolvedValue({state: 'done', document: 1});
    const mockCdp = {
      navigate: vi.fn(),
      reload: vi.fn(),
      evaluate,
      enableNetwork: vi.fn(),
      disableNetwork: vi.fn(),
      onNetworkEvent: vi.fn(),
      getRequestKeys: vi.fn(),
    };
    const studio = studioPage(mockCdp, studioBroadcastUrl('broadcast1'));
    const signal = new AbortController().signal;

    await studio.act(action, signal);

    expect(evaluate).toHaveBeenCalledWith(
      expect.stringMatching(
        /,\{"wait":1500,"shadowCheck":250,"batch":25\}\)$/u,
      ),
      signal,
    );
  },
);

it('describes the controls a failed run saw, with Studio labels and no other text', () => {
  document.body.innerHTML = `
    <p>Private channel text that must not be logged</p>
    <button aria-label="수정">수정</button>
    <tp-yt-paper-dialog>
      <div role="tab">세부정보</div><div role="tab">실시간 채팅</div>
      <div role="checkbox" aria-checked="true" aria-label="실시간 채팅 사용"></div>
    </tp-yt-paper-dialog>
    <button data-hidden aria-label="수정">수정</button>`;
  const reply = inspectStudio(request('describe'));
  expect(reply.state).toBe('done');
  expect(reply.detail).toBe(
    `page broadcast ${document.readyState} ${document.visibilityState} 1024x768; elements 9/10; edit 1; sections 세부정보/실시간 채팅; dialogs 1; checkboxes 실시간 채팅 사용=true`,
  );
  expect(reply.detail).not.toContain('Private');
});

it('describes another Studio page without naming it', () => {
  history.replaceState(null, '', '/channel/abc/videos');
  expect(inspectStudio(request('describe')).detail).toMatch(
    /^page other Studio page /u,
  );
});

it.each([
  {header: '', settings: 'absent', dialogs: 1},
  {
    header: '<button aria-expanded="false">추가 설정</button>',
    settings: 'on page; aria-expanded false',
    dialogs: 1,
  },
  {
    header:
      '<div role="dialog"><button aria-expanded="true">Additional settings</button></div>',
    settings: 'inside a dialog; aria-expanded true',
    dialogs: 2,
  },
  {
    header: '<h2 aria-expanded="private">Additional settings</h2>',
    settings: 'on page; aria-expanded unknown',
    dialogs: 1,
  },
])(
  'describes a missing replay row with the settings header $settings',
  ({header, settings, dialogs}) => {
    document.body.innerHTML = `
    <div role="tab">Stream settings</div>
    <div role="tab" data-hidden>Hidden tab</div>
    <h1>Private broadcast title</h1>
    <input value="Private description">
    <button role="switch" aria-checked="true" aria-label="Private toggle"></button>
    <button role="switch" data-hidden></button>
    <div role="dialog"><button role="switch"></button></div>
    ${header}`;
    const click = vi.fn();
    document.body.addEventListener('click', click, {once: true});
    const action = request('describeReplay');
    const detail = `replay row missing; label matches 0; state unknown; page broadcast ${document.readyState}; sections Stream settings; dialogs ${dialogs}; additional settings ${settings}; toggles 1`;
    expect(inspectStudio(action).detail).toBe(detail);
    expect(inspectStudio({...action, detailLimit: 80}).detail).toBe(
      detail.slice(0, 80),
    );
    expect(click).not.toHaveBeenCalled();
  },
);

it('describes a missing replay row away from the broadcast without logging its path', () => {
  history.replaceState(null, '', '/channel/private/videos');
  const action = request('describeReplay');
  expect(inspectStudio(action).detail).toContain(
    `page other Studio page ${document.readyState};`,
  );
  const detail = inspectStudio({
    ...action,
    studioOrigin: 'https://studio.youtube.com',
  }).detail;
  expect(detail).toContain(`page ${location.hostname} ${document.readyState};`);
  expect(detail).not.toContain('/channel/private');
});

it.each([
  {
    label: '라이브 스트림 종료 후 다시보기 일부 공개',
    panelLabel: '추가 설정',
    markup: 'div role="switch" aria-checked="false"',
    tag: 'div',
  },
  {
    label: 'Unlist live replay once stream ends',
    panelLabel: 'Additional settings',
    markup: 'button aria-pressed="false"',
    tag: 'button',
  },
  {
    label: 'Unlist live replay once stream ends',
    panelLabel: 'Additional settings',
    markup: 'tp-yt-paper-toggle-button',
    tag: 'tp-yt-paper-toggle-button',
  },
] as const)(
  'changes only the replay switch in a nested $panelLabel row using $tag',
  ({label, panelLabel, markup, tag}) => {
    document.body.innerHTML = '<div id="studio"></div><button>Save</button>';
    const studio = document
      .querySelector('#studio')
      ?.attachShadow({mode: 'open'});
    if (!studio) throw new Error('Missing Studio fixture');
    studio.innerHTML = `<section><h2>${panelLabel}</h2><div id="panel"></div><button>Save</button></section>`;
    const panel = studio.querySelector('#panel')?.attachShadow({mode: 'open'});
    if (!panel) throw new Error('Missing additional settings fixture');
    panel.innerHTML = `<div><span>DVR</span><button role="switch" aria-checked="true"></button></div>
    <div><span>${label}</span><${markup} id="replay"></${tag}></div>`;
    const toggle = panel.querySelector('#replay');
    if (!(toggle instanceof HTMLElement)) {
      throw new Error('Missing replay fixture');
    }
    const attribute = ['aria-checked', 'aria-pressed'].find(name =>
      toggle.hasAttribute(name),
    );
    let checked = false;
    if (!attribute) {
      Object.defineProperty(toggle, 'checked', {get: () => checked});
    }
    let clicks = 0;
    toggle.addEventListener('click', () => {
      clicks += 1;
      checked = !checked;
      if (attribute) toggle.setAttribute(attribute, String(checked));
    });
    let saves = 0;
    studio.querySelector('section > button')?.addEventListener('click', () => {
      saves += 1;
    });
    let outsideSaves = 0;
    document.querySelector('body > button')?.addEventListener('click', () => {
      outsideSaves += 1;
    });
    expect(settle('readReplay')).toBe('off');
    expect(settle('disableReplay')).toBe('done');
    expect(clicks).toBe(0);
    expect(settle('enableReplay')).toBe('done');
    expect(settle('readReplay')).toBe('on');
    expect(settle('enableReplay')).toBe('done');
    expect(clicks).toBe(1);
    expect(settle('disableReplay')).toBe('done');
    expect(settle('readReplay')).toBe('off');
    expect(clicks).toBe(2);
    expect(settle('saveReplay')).toBe('done');
    expect(saves).toBe(1);
    studio.querySelector('section > button')?.remove();
    expect(settle('saveReplay')).toBe('off');
    expect(outsideSaves).toBe(0);
    expect(panel.querySelector('[aria-checked="true"]')).toBeTruthy();
    toggle.remove();
    expect(settle('readReplay')).toBe('waiting');
  },
);

it('reports the replay click time only when the switch is clicked', () => {
  document.body.innerHTML = `
    <div><span>Unlist live replay once stream ends</span>
      <button role="switch" aria-checked="false"></button></div>
  `;
  expect(inspectStudio(request('disableReplay')).clickedAt).toBeUndefined();
  const click = inspectStudio(request('enableReplay'));
  expect(click.state).toBe('done');
  expect(typeof click.clickedAt).toBe('number');
});

it('diagnoses a missing replay control without using switches in neighboring rows or dialogs', () => {
  document.body.innerHTML = `
    <p>Private channel text</p>
    <section><h2>Additional settings</h2><div>
      <div><span>Unlist live replay once stream ends</span></div>
      <div><span>DVR</span><button role="switch" aria-checked="false"></button></div>
    </div></section>
    <div role="dialog"><button role="switch" aria-checked="false" aria-label="Unlist live replay once stream ends"></button></div>`;
  let clicks = 0;
  for (const control of document.querySelectorAll('[role="switch"]')) {
    control.addEventListener('click', () => {
      clicks += 1;
    });
  }
  expect(settle('readReplay')).toBe('waiting');
  expect(settle('enableReplay')).toBe('waiting');
  expect(clicks).toBe(0);
  expect(inspectStudio(request('describeReplay')).detail).toBe(
    'replay row present; controls 0; label matches 1; state unknown',
  );
});

it('reads a late replay switch from an observed shadow root before the fallback scan', async () => {
  vi.useFakeTimers();
  try {
    const panel = document.body
      .appendChild(document.createElement('div'))
      .attachShadow({mode: 'open'});
    panel.innerHTML =
      '<button aria-expanded="false">Additional settings</button>';
    panel.querySelector('button')?.addEventListener('click', event => {
      if (event.target instanceof HTMLElement) {
        event.target.setAttribute('aria-expanded', 'true');
      }
    });
    const reply = observeStudio(inspectStudio, request('readReplay'), {
      wait: 1500,
      shadowCheck: 250,
      batch: 25,
    });
    setTimeout(() => {
      panel.innerHTML =
        '<button role="switch" aria-checked="false" aria-label="Unlist live replay once stream ends"></button>';
    }, 80);
    await vi.advanceTimersByTimeAsync(110);
    expect(vi.getTimerCount()).toBe(0);
    await expect(reply).resolves.toMatchObject({state: 'off'});
  } finally {
    vi.useRealTimers();
  }
});

/**
 * The live control room's edit dialog as Studio drew it at the church in
 * December 2026: sections are menu items, the chat switch is a checkbox among
 * other "Live chat ..." ones, and Save stays disabled until something changes.
 */
function editDialog(names: {
  edit: string;
  details: string;
  customize: string;
  chat: string;
  replay: string;
  save: string;
  cancel: string;
  saved: string;
}) {
  document.body.innerHTML = `
    <ytcp-button id="edit"><button aria-label="${names.edit}">${names.edit}</button></ytcp-button>
    <tp-yt-paper-dialog role="dialog" id="dialog" data-hidden>
      <ul>
        <li role="menuitem" id="details">${names.details}</li>
        <li role="menuitem" id="customize">${names.customize}</li>
      </ul>
      <ytcp-video-metadata-editor id="details-page" class="iron-selected">
        <ytcp-checkbox-lit><div role="checkbox" aria-checked="true" aria-label="Allow embedding"></div>Allow embedding</ytcp-checkbox-lit>
        <ytcp-video-metadata-editor-advanced></ytcp-video-metadata-editor-advanced>
      </ytcp-video-metadata-editor>
      <section id="customize-page" data-hidden>
        <h3>${names.chat}</h3>
        <ytcp-checkbox-lit><div role="checkbox" id="chat" aria-checked="true" aria-label="${names.chat}"></div>${names.chat}</ytcp-checkbox-lit>
        <ytcp-checkbox-lit><div role="checkbox" id="replay" aria-checked="false" aria-label="${names.replay}"></div>${names.replay}</ytcp-checkbox-lit>
      </section>
      <ytcp-button id="cancel"><button aria-label="${names.cancel}">${names.cancel}</button></ytcp-button>
      <ytcp-button id="save" disabled><button aria-label="${names.save}" disabled>${names.save}</button></ytcp-button>
    </tp-yt-paper-dialog>`;
  const byId = (id: string) => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`No #${id}`);
    return element;
  };
  const saved: string[] = [];
  byId('edit').addEventListener('click', () => {
    byId('dialog').removeAttribute('data-hidden');
  });
  byId('cancel').addEventListener('click', () => {
    byId('dialog').setAttribute('data-hidden', '');
  });
  byId('customize').addEventListener('click', () => {
    byId('details-page').classList.remove('iron-selected');
    byId('details-page').setAttribute('data-hidden', '');
    byId('customize-page').removeAttribute('data-hidden');
  });
  byId('details').addEventListener('click', () => {
    byId('details-page').classList.add('iron-selected');
    byId('details-page').removeAttribute('data-hidden');
    byId('customize-page').setAttribute('data-hidden', '');
  });
  for (const id of ['chat', 'replay']) {
    const box = byId(id);
    box.addEventListener('click', () => {
      box.setAttribute(
        'aria-checked',
        String(box.getAttribute('aria-checked') !== 'true'),
      );
      for (const save of [byId('save'), byId('save').querySelector('button')]) {
        save?.removeAttribute('disabled');
      }
    });
  }
  byId('save')
    .querySelector('button')
    ?.addEventListener('click', () => {
      saved.push(`chat=${String(byId('chat').getAttribute('aria-checked'))}`);
      byId('dialog').setAttribute('data-hidden', '');
    });
  /** Studio shows its toast about 3 s after the dialog has closed. */
  const toast = () => {
    const element = document.createElement('tp-yt-paper-toast');
    element.innerHTML = `<span>${names.saved}</span>`;
    document.body.append(element);
  };
  return {byId, saved, toast};
}

/** Asks the page like the step machine does, a few times, until it is not waiting. */
function settle(action: PageRequest['action']) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reply = inspectStudio(request(action));
    if (reply.state !== 'waiting') return reply.state;
  }
  return 'waiting';
}

it.each([
  {
    edit: 'Edit',
    details: 'Details',
    customize: 'Customization',
    chat: 'Live chat',
    replay: 'Live chat replay',
    save: 'Save',
    cancel: 'Cancel',
    saved: 'Changes saved',
  },
  {
    edit: '수정',
    details: '세부정보',
    customize: '맞춤설정',
    chat: '실시간 채팅',
    replay: '실시간 채팅 다시보기',
    save: '저장',
    cancel: '취소',
    saved: '변경사항이 저장됨',
  },
])(
  'turns off only the live chat checkbox in the $customize section and waits for "$saved"',
  async names => {
    const {byId, saved, toast} = editDialog(names);
    expect(settle('ready')).toBe('done');
    expect(settle('open')).toBe('done');
    expect(settle('customize')).toBe('done');
    expect(settle('customize')).toBe('done');
    expect(settle('read')).toBe('on');
    expect(settle('save')).toBe('waiting');
    expect(settle('disable')).toBe('done');
    expect(settle('read')).toBe('off');
    toast();
    const save = inspectStudio(request('save'));
    expect(save.state).toBe('done');
    expect(typeof save.clickedAt).toBe('number');
    expect(byId('dialog').hasAttribute('data-hidden')).toBe(true);
    byId('dialog').removeAttribute('data-hidden');
    expect(settle('saved')).toBe('waiting');
    expect(byId('dialog').hasAttribute('data-hidden')).toBe(false);
    byId('dialog').setAttribute('data-hidden', '');
    expect(settle('saved')).toBe('waiting');
    vi.useFakeTimers();
    try {
      const timing = {wait: 150, shadowCheck: 250, batch: 0};
      const stale = observeStudio(inspectStudio, request('saved'), timing);
      await vi.advanceTimersByTimeAsync(150);
      await expect(stale).resolves.toMatchObject({state: 'waiting'});
      expect(settle('open')).toBe('done');
      const savedAfterClose = observeStudio(
        inspectStudio,
        request('saved'),
        timing,
      );
      setTimeout(toast, 60);
      await vi.advanceTimersByTimeAsync(100);
      expect(settle('dialog')).toBe('done');
      expect(settle('saved')).toBe('waiting');
      byId('dialog').setAttribute('data-hidden', '');
      expect(settle('dialog')).toBe('waiting');
      expect(settle('saved')).toBe('done');
      await vi.advanceTimersByTimeAsync(49);
      expect(vi.getTimerCount()).toBe(0);
      await expect(savedAfterClose).resolves.toMatchObject({state: 'done'});
    } finally {
      vi.useRealTimers();
    }
    expect(saved).toEqual(['chat=false']);
    expect(byId('replay').getAttribute('aria-checked')).toBe('false');
  },
);

it('waits instead of clicking when Studio names the controls differently', () => {
  editDialog({
    edit: 'Modifier',
    details: 'Détails',
    customize: 'Personnalisation',
    chat: 'Chat en direct',
    replay: 'Revoir le chat',
    save: 'Enregistrer',
    cancel: 'Annuler',
    saved: 'Modifications enregistrées',
  });
  expect(settle('open')).toBe('waiting');
  expect(inspectStudio(request('describe')).detail).toContain('edit 0');
});

function addComments(
  editor: Element,
  names: {label: string; on: string; off: string; paused: string},
) {
  const advanced = editor.querySelector('ytcp-video-metadata-editor-advanced');
  if (!advanced) throw new Error('Missing advanced settings');
  const settings = advanced.attachShadow({mode: 'open'});
  settings.innerHTML = `
    <ytcp-comment-moderation-settings>
      <ytcp-select id="moderation-type-select"></ytcp-select>
      <ytcp-select id="enablement-state-select"></ytcp-select>
    </ytcp-comment-moderation-settings>`;
  const select = settings.querySelector('ytcp-select#enablement-state-select');
  if (!select) throw new Error('Missing comments control');
  const shadow = select.attachShadow({mode: 'open'});
  shadow.innerHTML = `
    <ytcp-text-dropdown-trigger id="trigger">
      <ytcp-dropdown-trigger role="button" class="has-label">${names.label}
        <span class="dropdown-trigger-text">${names.paused}</span>
      </ytcp-dropdown-trigger>
    </ytcp-text-dropdown-trigger>
    <ytcp-text-menu id="select-menu-for-enablement-state-select">
      <tp-yt-paper-dialog id="dialog" role="dialog" data-hidden>
        <tp-yt-paper-listbox id="paper-list" role="listbox">
          <tp-yt-paper-item role="option" test-id="COMMENTS_ENABLEMENT_STATE_ON" aria-selected="false">${names.on}</tp-yt-paper-item>
          <tp-yt-paper-item role="option" test-id="COMMENTS_ENABLEMENT_STATE_PAUSED" aria-selected="true">${names.paused}</tp-yt-paper-item>
          <tp-yt-paper-item role="option" test-id="COMMENTS_ENABLEMENT_STATE_OFF" aria-selected="false">${names.off}</tp-yt-paper-item>
        </tp-yt-paper-listbox>
      </tp-yt-paper-dialog>
    </ytcp-text-menu>`;
  const menu = shadow.querySelector('[role="dialog"]');
  const list = shadow.querySelector('[role="listbox"]');
  const value = shadow.querySelector('.dropdown-trigger-text');
  const options = [...shadow.querySelectorAll('[role="option"]')];
  const close = () => {
    menu?.setAttribute('data-hidden', '');
    list?.replaceChildren();
  };
  close();
  shadow
    .querySelector('ytcp-dropdown-trigger')
    ?.addEventListener('click', () => {
      list?.append(...options);
      menu?.removeAttribute('data-hidden');
    });
  menu?.addEventListener('keydown', event => {
    if (event instanceof KeyboardEvent && event.key === 'Escape') {
      close();
    }
  });
  for (const option of options) {
    option.addEventListener('click', () => {
      for (const item of options) {
        item.setAttribute('aria-selected', String(item === option));
      }
      if (value) value.textContent = option.textContent;
      close();
    });
  }
  return {shadow, value};
}

it.each([
  {
    edit: 'Edit',
    details: 'Details',
    customize: 'Customization',
    chat: 'Live chat',
    replay: 'Live chat replay',
    save: 'Save',
    cancel: 'Cancel',
    saved: 'Changes saved',
    label: 'Comments',
    on: 'On',
    off: 'Off',
    paused: 'Pause',
  },
  {
    edit: '수정',
    details: '세부정보',
    customize: '맞춤설정',
    chat: '실시간 채팅',
    replay: '실시간 채팅 다시보기',
    save: '저장',
    cancel: '취소',
    saved: '변경사항이 저장됨',
    label: '댓글',
    on: '켜짐',
    off: '꺼짐',
    paused: '일시중지',
  },
])('reads and changes only the comments dropdown for $details', names => {
  const {byId} = editDialog(names);
  const {shadow, value} = addComments(byId('details-page'), names);
  expect(settle('open')).toBe('done');
  expect(settle('customize')).toBe('done');
  expect(settle('readComments')).toBe('waiting');
  expect(settle('details')).toBe('done');
  expect(inspectStudio(request('describe')).detail).toContain(
    `comment lists 0; comment value ${names.paused}`,
  );
  expect(settle('readComments')).toBe('paused');
  expect(settle('disableComments')).toBe('done');
  expect(value?.textContent).toBe(names.off);
  expect(settle('readComments')).toBe('off');
  expect(settle('enableComments')).toBe('done');
  expect(value?.textContent).toBe(names.on);
  expect(settle('readComments')).toBe('on');
  expect(byId('chat').getAttribute('aria-checked')).toBe('true');
  shadow
    .querySelector('[aria-selected="true"]')
    ?.removeAttribute('aria-selected');
  expect(settle('readComments')).toBe('waiting');
  expect(settle('closeComments')).toBe('done');
});
