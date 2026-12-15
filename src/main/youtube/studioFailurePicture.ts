import {readdir, rm, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {InTurn} from '@core/common/inTurn';
import type {StudioChatStep} from '@core/schema/youtube/youtubeIpc';
import {writeFileAtomically} from '../base/files/atomicWrite';
import type {Logger} from '../base/log';
import type {StudioCdp} from './studioCdp';

const KEEP_PICTURES = 5;
const VIDEO_ID = /^[A-Za-z0-9_-]+$/u;
const PICTURE_NAME =
  /^studio-[A-Za-z0-9_-]+-(?:browser|load|edit|customize|chat|details|comments|replay|save|reload|verify)(?:-[0-9]{6})?\.jpg$/u;

function localTime(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(part => String(part).padStart(2, '0'))
    .join('');
}

async function prunePictures(directory: string, newest: string): Promise<void> {
  const pictures = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    if (!entry.isFile() || !PICTURE_NAME.test(entry.name)) continue;
    const path = join(directory, entry.name);
    const {mtimeMs} = await stat(path);
    pictures.push({path, mtimeMs, justWritten: entry.name === newest});
  }
  pictures.sort(
    (first, second) =>
      second.mtimeMs - first.mtimeMs ||
      Number(second.justWritten) - Number(first.justWritten),
  );
  for (const {path} of pictures.slice(KEEP_PICTURES)) {
    await rm(path, {force: true});
  }
}

/** Captures each tab independently and serializes writes and pruning. */
export class StudioFailurePictures {
  private readonly writes = new InTurn();

  constructor(
    private readonly directory: string,
    private readonly log: Pick<Logger, 'warn'>,
  ) {}

  async capture(
    cdp: Pick<StudioCdp, 'captureScreenshot'>,
    {
      videoId,
      step,
      tab,
    }: {
      videoId: string;
      step: StudioChatStep;
      tab?: 'dialog' | 'replay' | undefined;
    },
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const subject = tab ? `${videoId}-${tab}` : videoId;
    const name = `studio-${subject}-${step}-${localTime(new Date())}.jpg`;
    try {
      if (!VIDEO_ID.test(videoId)) throw new Error('Invalid video ID');
      const jpeg = await cdp.captureScreenshot(signal);
      await this.writes.run(async () => {
        const saved = await writeFileAtomically(
          join(this.directory, name),
          jpeg,
        );
        if (!saved.ok) throw new Error('Could not write screenshot');
        try {
          await prunePictures(this.directory, name);
        } catch {
          this.log.warn('Could not remove old Studio failure screenshots');
        }
      });
    } catch {
      this.log.warn(`Could not save Studio failure screenshot at step ${step}`);
      return undefined;
    }
    return name;
  }
}
