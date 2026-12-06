import {useState} from 'react';
import {create} from 'zustand';
import type {SongId} from '@core/schema/common/ids';
import {
  addDraftFolder,
  fileDraftSong,
  type DraftFolder,
  type FolderDraftMode,
} from './libraryFoldersDraft';

interface DraftFolders {
  readonly folders: readonly DraftFolder[];
  readonly open: ReadonlySet<string>;
  readonly collection: string | undefined;
}

const useDraftFolders = create<DraftFolders>(() => ({
  folders: [],
  open: new Set(),
  collection: undefined,
}));

function folderDraftMode(): FolderDraftMode | undefined {
  if (import.meta.env.MODE !== 'development') return undefined;
  const mode: unknown = import.meta.env['VITE_LIBRARY_FOLDER_DRAFT'];
  return mode === 'a' || mode === 'b' ? mode : undefined;
}

export function useLibraryFoldersDraft() {
  const mode = folderDraftMode();
  const {folders, open, collection} = useDraftFolders();
  const [creating, setCreating] = useState(false);
  return {
    mode,
    folders,
    open,
    collection,
    creating,
    setCreating,
    chooseCollection: (id: string | undefined): void => {
      useDraftFolders.setState({collection: id});
    },
    revealSong: (song: SongId): void => {
      if (mode === undefined) return;
      useDraftFolders.setState(state => {
        if (mode === 'a') {
          const parent = state.folders.find(folder => folder.songs.has(song));
          return parent === undefined || state.open.has(parent.id)
            ? state
            : {open: new Set([...state.open, parent.id])};
        }
        const selected = state.folders.find(
          folder => folder.id === state.collection,
        );
        return selected === undefined || selected.songs.has(song)
          ? state
          : {collection: undefined};
      });
    },
    toggleFolder: (id: string): void => {
      useDraftFolders.setState(state => {
        const next = new Set(state.open);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return {open: next};
      });
    },
    createFolder: (name: string): void => {
      if (mode === undefined) return;
      const id = `folder:${crypto.randomUUID()}`;
      const state = useDraftFolders.getState();
      const next = addDraftFolder(mode, state.folders, {id, name});
      if (next === undefined) return;
      useDraftFolders.setState(
        mode === 'a'
          ? {folders: next, open: new Set([...state.open, id])}
          : {folders: next, collection: id},
      );
      setCreating(false);
    },
    dropSong: (id: string, song: SongId): void => {
      if (mode === undefined) return;
      useDraftFolders.setState(state => {
        const next = fileDraftSong(mode, state.folders, {
          folderId: id,
          songId: song,
        });
        if (next === state.folders) return state;
        return mode === 'a'
          ? {folders: next, open: new Set([...state.open, id])}
          : {folders: next};
      });
    },
  };
}
