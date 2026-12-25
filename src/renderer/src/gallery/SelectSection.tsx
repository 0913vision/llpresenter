import type {JSX} from 'react';
import {FontPicker} from '@renderer/features/screens/fonts/FontPicker';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {Select, type SelectProps} from '@renderer/ui/choices/Select';
import {MissingReference} from '@renderer/ui/choices/MissingReference';
import {Section, SpecGroup, SpecItem, Stateful} from './Spec';
import warmLight from '../../../../design/system/upload/Media/warm-light.jpg';

function Dropdown(
  props: Omit<SelectProps, 'expanded' | 'onExpandedChange'> & {
    readonly expanded?: boolean;
  },
): JSX.Element {
  return (
    <Stateful initial={props.expanded ?? false}>
      {(expanded, setExpanded) => (
        <Select {...props} expanded={expanded} onExpandedChange={setExpanded} />
      )}
    </Stateful>
  );
}

const media = {kind: 'media', src: warmLight} as const;
const MISSING_ARRANGEMENT_REASON = '선택한 화면을 사용할 수 없습니다.';

export function SelectSection(): JSX.Element {
  return (
    <Section title="Select">
      <SpecGroup title="Sizes" surface="panel">
        <SpecItem label="sm 26, 14px, panel header">
          <Dropdown size="sm" value="청중 화면" />
        </SpecItem>
        <SpecItem label="md 30, 16px, Preferences, property fields" width={240}>
          <Dropdown block value="한국어" />
        </SpecItem>
        <SpecItem label="md, extra info on the right text-2" width={300}>
          <Dropdown block value="모니터 2" meta="EPSON 프로젝터" />
        </SpecItem>
      </SpecGroup>
      <SpecGroup title="Leading image and leading icon" surface="panel">
        <SpecItem label="sm, media 36×20, default background">
          <Dropdown
            size="sm"
            aria-label="기본 배경 따뜻한 빛"
            value="따뜻한 빛"
            lead={media}
          />
        </SpecItem>
        <SpecItem label="md, media, background in item settings" width={300}>
          <Dropdown block value="따뜻한 빛" meta="곡 기본값" lead={media} />
        </SpecItem>
        <SpecItem label="Service item scope and live impact in the tooltip">
          <Dropdown
            size="sm"
            aria-label="배경 선택"
            value="따뜻한 빛"
            meta="곡 기본값"
            lead={media}
          />
        </SpecItem>
        <SpecItem label="md, macro color tile 20, 시작할 때" width={300}>
          <Dropdown
            block
            value="찬양"
            meta="매크로"
            lead={{kind: 'tile', color: 'teal', icon: 'song'}}
          />
        </SpecItem>
        <SpecItem label="md, leading icon 16, date">
          <Dropdown
            value="11월 1일 일요일"
            numeric
            popup="dialog"
            lead={{kind: 'icon', icon: 'cal'}}
          />
        </SpecItem>
        <SpecItem label="md, time">
          <Dropdown
            value="오전 11:00"
            numeric
            lead={{kind: 'icon', icon: 'clock'}}
          />
        </SpecItem>
        <SpecItem label="sm, leading icon 14, Bible version">
          <Dropdown
            size="sm"
            aria-label="역본 개역한글"
            value="개역한글"
            lead={{kind: 'icon', icon: 'translate'}}
          />
        </SpecItem>
      </SpecGroup>
      <SpecGroup title="States" surface="panel">
        <SpecItem label="Missing saved reference, effective fallback">
          <MissingReference reason={MISSING_ARRANGEMENT_REASON}>
            <Dropdown
              size="sm"
              aria-label="화면"
              aria-description={MISSING_ARRANGEMENT_REASON}
              value="기본"
              title={MISSING_ARRANGEMENT_REASON}
            />
          </MissingReference>
        </SpecItem>
        <SpecItem label="Default" width={150}>
          <Dropdown block value="1분마다" />
        </SpecItem>
        <SpecItem label="Hover" pin="hover" width={150}>
          <Dropdown block value="1분마다" />
        </SpecItem>
        <SpecItem label="Joined list" width={150}>
          <Stateful initial="5분마다">
            {(value, setValue) => (
              <SelectMenu
                block
                aria-label="자동 백업"
                value={value}
                options={['1분마다', '5분마다', '10분마다'].map(label => ({
                  label,
                  value: label,
                }))}
                onChange={setValue}
              />
            )}
          </Stateful>
        </SpecItem>
        <SpecItem label="Searchable list" width={240}>
          <Stateful initial="Malgun Gothic">
            {(font, setFont) => (
              <FontPicker
                id="gallery-font"
                font={font}
                state={{
                  status: 'ready',
                  verified: true,
                  families: [
                    'Arial',
                    'Calibri',
                    'Cambria',
                    'Consolas',
                    'Georgia',
                    'Malgun Gothic',
                    'Segoe UI',
                    'Tahoma',
                    'Verdana',
                    'Yu Gothic',
                  ].map(family => ({
                    family,
                    label: family,
                    aliases: [],
                    weights: [400],
                  })),
                }}
                reason={undefined}
                problem={undefined}
                onChange={setFont}
              />
            )}
          </Stateful>
        </SpecItem>
        <SpecItem label="Focus" pin="focus" width={150}>
          <Dropdown block value="1분마다" />
        </SpecItem>
        <SpecItem label="Disabled" width={150}>
          <Dropdown block value="1920×1080" numeric disabled />
        </SpecItem>
      </SpecGroup>
    </Section>
  );
}
