// NOTE(0913vision): the page code needs a DOM, so this file runs under @vitest-environment jsdom.
import {beforeAll, beforeEach, expect, it} from 'vitest';
import {STUDIO_DETAIL_LIMIT} from '@core/schema/youtube/studioProtocol';
import {
  inspectStudio,
  type PageRequest,
  STUDIO_LABELS,
  studioBroadcastUrl,
} from '@main/youtube/studioPage';

const PATH = new URL(studioBroadcastUrl('broadcast1')).pathname;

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
      return this.closest('[data-hidden]') ? [] : [{}];
    },
  });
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
      <section id="details-page">
        <ytcp-checkbox-lit><div role="checkbox" aria-checked="true" aria-label="Allow embedding"></div>Allow embedding</ytcp-checkbox-lit>
      </section>
      <section id="customize-page" data-hidden>
        <h3>${names.chat}</h3>
        <ytcp-checkbox-lit><div role="checkbox" id="chat" aria-checked="true" aria-label="${names.chat}"></div>${names.chat}</ytcp-checkbox-lit>
        <ytcp-checkbox-lit><div role="checkbox" id="replay" aria-checked="false" aria-label="${names.replay}"></div>${names.replay}</ytcp-checkbox-lit>
      </section>
      <ytcp-button><button aria-label="${names.cancel}">${names.cancel}</button></ytcp-button>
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
  byId('customize').addEventListener('click', () => {
    byId('details-page').setAttribute('data-hidden', '');
    byId('customize-page').removeAttribute('data-hidden');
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
  names => {
    const {byId, saved, toast} = editDialog(names);
    expect(settle('ready')).toBe('done');
    expect(settle('open')).toBe('done');
    expect(settle('customize')).toBe('done');
    expect(settle('customize')).toBe('done');
    expect(settle('read')).toBe('on');
    expect(settle('save')).toBe('waiting');
    expect(settle('disable')).toBe('done');
    expect(settle('read')).toBe('off');
    expect(settle('save')).toBe('done');
    expect(byId('dialog').hasAttribute('data-hidden')).toBe(true);
    expect(settle('saved')).toBe('waiting');
    toast();
    expect(settle('saved')).toBe('done');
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
