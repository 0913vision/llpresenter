import {RenameField} from '@renderer/ui/fields/RenameField';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {useRef, useState, type JSX} from 'react';
import type {Macro} from '@core/schema/tools/macros';
import type {Notice} from '@renderer/ui/popups/notices';
import {MacroView} from './MacroView';
import {MacroPalette} from './actions/MacroPalette';
import {MacroMenu} from './menu/MacroMenu';
import {MacroEditors} from './editor/MacroEditors';
import {macroDuplicateReason} from './menu/macroMenuEntries';
import {useMacroTargets} from './actions/useMacroTargets';
import {useMacroPanel} from './useMacroPanel';
import styles from './MacroPanel.module.css';

/** The 매크로 panel of the 진행 tools; `lastRunId` marks the macro that ran last. */
export function MacroPanel({
  lastRunId,
  onProblem,
}: {
  readonly lastRunId?: Macro['id'] | undefined;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const model = useMacroPanel({onProblem, root});
  const targets = useMacroTargets(onProblem, model.macros);
  const {
    macros,
    collections,
    currentCollection,
    mode,
    selectedId,
    menu,
    palette,
    locked,
    lockReason,
    newDisabledReason,
    createCollection,
    askDeleteCollection,
    selectCollection,
    changeMode,
    start,
    openMenu,
    dropAction,
    create,
    editMacro,
    choosePaletteAction,
    closeMenu,
    menuHandlers,
  } = model;
  const [paletteDragging, setPaletteDragging] = useState(false);
  return (
    <>
      <div className={styles.panel} ref={root} tabIndex={-1}>
        <MacroView
          loaded={model.loaded}
          macros={macros}
          warnings={targets?.warnings}
          collections={collections}
          collectionId={currentCollection}
          mode={mode}
          selectedId={selectedId}
          nameEditor={item =>
            model.editor?.kind === 'rename' &&
            model.editor.item.id === item.id ? (
              <RenameField
                inline
                name={item.name}
                label="매크로 이름"
                locked={locked}
                rename={{
                  maxLength: NAME_LIMIT,
                  onClose: model.close,
                  onCommit: model.rename,
                }}
              />
            ) : undefined
          }
          lastRunId={lastRunId}
          collectionLocked={locked}
          onNewCollection={createCollection}
          onCollectionDelete={askDeleteCollection}
          onProblem={onProblem}
          onCollection={selectCollection}
          onMode={changeMode}
          onRun={start}
          onEdit={editMacro}
          onMenu={openMenu}
          onDropAction={dropAction}
          onNew={create}
          newDisabledReason={newDisabledReason}
          onDuplicate={item => menuHandlers(item).duplicate()}
          onDelete={item => menuHandlers(item).remove()}
          duplicateReason={macroDuplicateReason({
            locked,
            lockReason,
            macroCount: macros.length,
          })}
        />
        {palette.open ? (
          <div
            className={styles.palette}
            data-dragging={paletteDragging || undefined}
            onDragStart={() => setPaletteDragging(true)}
            onDragEnd={() => setPaletteDragging(false)}
          >
            <MacroPalette
              disabledReason={
                palette.target === undefined ? newDisabledReason : undefined
              }
              onClose={palette.close}
              onChoose={choosePaletteAction}
            />
          </div>
        ) : null}
      </div>
      {menu ? (
        <MacroMenu
          anchor={menu.anchor}
          onClose={closeMenu}
          onProblem={onProblem}
          input={{
            item: macros.find(item => item.id === menu.item.id) ?? menu.item,
            collections,
            shown: currentCollection,
            macroCount: macros.length,
            locked,
            lockReason,
          }}
          handlersFor={menuHandlers}
        />
      ) : null}
      <MacroEditors model={model} />
    </>
  );
}
