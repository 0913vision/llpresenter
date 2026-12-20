import {themeOfFile, type ThemeFile} from '@core/schema/screens/theme';
import blank from './blank.json';
import creed from './creed.json';
import hymnTitle from './hymn-title.json';
import hymnTitleLight from './hymn-title-light.json';
import lyrics from './lyrics.json';
import lyricsLight from './lyrics-light.json';
import media from './media.json';
import mediaBroadcast from './media-broadcast.json';
import mediaStage from './media-stage.json';
import notice from './notice.json';
import picture from './picture.json';
import preparation from './preparation.json';
import scripture from './scripture.json';
import scoreAudienceStage from './score-audience-stage.json';
import scoreAudience from './score-audience.json';
import sermonTitle from './sermon-title.json';
import songTitle from './song-title.json';
import songTitleLight from './song-title-light.json';
import standby from './standby.json';
import title from './title.json';

/** The themes that come with the app, in the order the editor lists them. */
export const BUILT_IN_THEMES: readonly ThemeFile[] = [
  songTitle,
  hymnTitle,
  lyrics,
  songTitleLight,
  hymnTitleLight,
  lyricsLight,
  scoreAudienceStage,
  scoreAudience,
  sermonTitle,
  scripture,
  notice,
  title,
  creed,
  preparation,
  standby,
  blank,
  picture,
  media,
  mediaBroadcast,
  mediaStage,
].map(themeOfFile);
